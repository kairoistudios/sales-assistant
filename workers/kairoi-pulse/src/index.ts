import { KvTaskStore, MemoryTaskStore, TaskLimitError, type TaskStore } from "./store";
import type { Env, ErrorResponse, HealthResponse, TaskStatus } from "./types";
import { renderErrorPage, renderHomePage } from "./ui";
import {
  parseCreateTaskInput,
  parsePatchTaskInput,
  parseStatusQuery,
  readJsonBody,
  UnsupportedMediaTypeError,
  ValidationError,
} from "./validation";

const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;
export const MAX_RATE_LIMIT_KEYS = 2048;
const fallbackMemoryStore = new MemoryTaskStore();
const fallbackWriteWindows = new Map<string, number[]>();

export interface FallbackWriteLimit {
  limit: number;
  windowMs: number;
}

export interface PulseAppOptions {
  fallbackWriteLimit?: false | FallbackWriteLimit;
}

export interface PulseApp {
  fetch(request: Request, env?: Env): Promise<Response>;
}

export function resetFallbackWriteLimiter(): void {
  fallbackWriteWindows.clear();
}

export function fallbackWriteWindowKeyCount(): number {
  return fallbackWriteWindows.size;
}

function securityHeaders(pathname: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("Content-Security-Policy", CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  if (pathname.startsWith("/api/")) {
    headers.set("Cache-Control", "no-store");
  }
  return headers;
}

function jsonResponse(
  pathname: string,
  body: unknown,
  status: number,
  extra?: HeadersInit,
): Response {
  const headers = securityHeaders(pathname, extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function htmlResponse(pathname: string, html: string, status = 200): Response {
  const headers = securityHeaders(pathname);
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(html, { status, headers });
}

function errorBody(
  code: ErrorResponse["error"]["code"],
  message: string,
): ErrorResponse {
  return { error: { code, message } };
}

function methodNotAllowed(pathname: string, allow: string): Response {
  return jsonResponse(
    pathname,
    errorBody("METHOD_NOT_ALLOWED", `Method not allowed. Use ${allow}.`),
    405,
    { Allow: allow },
  );
}

function tooManyRequests(pathname: string, message: string): Response {
  return jsonResponse(pathname, errorBody("TOO_MANY_REQUESTS", message), 429, {
    "Retry-After": "60",
  });
}

function resolveStore(env: Env | undefined, injected?: TaskStore): {
  store: TaskStore;
  storage: HealthResponse["storage"];
} {
  if (injected) {
    return {
      store: injected,
      storage: env?.PULSE_KV ? "kv" : "memory",
    };
  }
  if (env?.PULSE_KV) {
    return { store: new KvTaskStore(env.PULSE_KV), storage: "kv" };
  }
  return { store: fallbackMemoryStore, storage: "memory" };
}

function matchTaskId(pathname: string): string | null {
  const match = /^\/api\/tasks\/([^/]+)$/.exec(pathname);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch (error) {
    if (error instanceof URIError) {
      throw new ValidationError("Malformed task id.");
    }
    throw error;
  }
}

function clientRateLimitKey(request: Request): string {
  return request.headers.get("CF-Connecting-IP")?.trim() || "anonymous";
}

function resolveFallbackLimit(
  options?: PulseAppOptions,
): false | FallbackWriteLimit {
  const configured = options?.fallbackWriteLimit;
  if (configured === false) {
    return false;
  }
  if (configured) {
    return configured;
  }
  return { limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS };
}

function pruneExpiredWriteWindows(cutoff: number): void {
  for (const [existingKey, timestamps] of fallbackWriteWindows) {
    const recent = timestamps.filter((timestamp) => timestamp > cutoff);
    if (recent.length === 0) {
      fallbackWriteWindows.delete(existingKey);
    } else if (recent.length !== timestamps.length) {
      fallbackWriteWindows.set(existingKey, recent);
    }
  }
}

function evictOldestWriteWindow(): void {
  const oldest = fallbackWriteWindows.keys().next().value;
  if (oldest !== undefined) {
    fallbackWriteWindows.delete(oldest);
  }
}

function allowFallbackWrite(key: string, limit: FallbackWriteLimit): boolean {
  const now = Date.now();
  const cutoff = now - limit.windowMs;
  pruneExpiredWriteWindows(cutoff);

  const recent = (fallbackWriteWindows.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
  if (recent.length >= limit.limit) {
    if (recent.length > 0) {
      fallbackWriteWindows.set(key, recent);
    }
    return false;
  }

  if (!fallbackWriteWindows.has(key) && fallbackWriteWindows.size >= MAX_RATE_LIMIT_KEYS) {
    pruneExpiredWriteWindows(cutoff);
    if (!fallbackWriteWindows.has(key) && fallbackWriteWindows.size >= MAX_RATE_LIMIT_KEYS) {
      evictOldestWriteWindow();
    }
  }

  recent.push(now);
  fallbackWriteWindows.set(key, recent);
  return true;
}

async function enforceWriteRateLimit(
  request: Request,
  env: Env | undefined,
  pathname: string,
  options?: PulseAppOptions,
): Promise<Response | null> {
  const key = clientRateLimitKey(request);
  if (env?.WRITE_LIMITER) {
    const outcome = await env.WRITE_LIMITER.limit({ key });
    if (!outcome.success) {
      return tooManyRequests(pathname, "Too many requests. Try again later.");
    }
  }

  const fallback = resolveFallbackLimit(options);
  if (fallback === false) {
    return null;
  }
  if (!allowFallbackWrite(key, fallback)) {
    return tooManyRequests(pathname, "Too many requests. Try again later.");
  }
  return null;
}

async function handleRequest(
  request: Request,
  env: Env | undefined,
  injectedStore?: TaskStore,
  options?: PulseAppOptions,
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const { store, storage } = resolveStore(env, injectedStore);

  try {
    if (pathname === "/") {
      if (request.method !== "GET") {
        return methodNotAllowed(pathname, "GET");
      }
      let filter: TaskStatus | undefined;
      try {
        filter = parseStatusQuery(url.searchParams.get("status"));
      } catch (error) {
        const message =
          error instanceof ValidationError ? error.message : "Invalid status filter.";
        return htmlResponse(pathname, renderErrorPage(message), 400);
      }
      const tasks = await store.list(filter);
      return htmlResponse(pathname, renderHomePage(tasks, filter));
    }

    if (pathname === "/api/health") {
      if (request.method !== "GET") {
        return methodNotAllowed(pathname, "GET");
      }
      const body: HealthResponse = {
        ok: true,
        service: "kairoi-pulse",
        storage,
        timestamp: new Date().toISOString(),
      };
      return jsonResponse(pathname, body, 200);
    }

    if (pathname === "/api/tasks") {
      if (request.method === "GET") {
        const filter = parseStatusQuery(url.searchParams.get("status"));
        const tasks = await store.list(filter);
        return jsonResponse(pathname, { tasks }, 200);
      }
      if (request.method === "POST") {
        const limited = await enforceWriteRateLimit(request, env, pathname, options);
        if (limited) {
          return limited;
        }
        const payload = await readJsonBody(request);
        const input = parseCreateTaskInput(payload);
        const task = await store.create(input);
        return jsonResponse(pathname, { task }, 201);
      }
      return methodNotAllowed(pathname, "GET, POST");
    }

    const taskId = matchTaskId(pathname);
    if (taskId !== null) {
      if (request.method !== "PATCH") {
        return methodNotAllowed(pathname, "PATCH");
      }
      const limited = await enforceWriteRateLimit(request, env, pathname, options);
      if (limited) {
        return limited;
      }
      const payload = await readJsonBody(request);
      const input = parsePatchTaskInput(payload);
      const task = await store.patch(taskId, input);
      if (!task) {
        return jsonResponse(
          pathname,
          errorBody("NOT_FOUND", `Task "${taskId}" was not found.`),
          404,
        );
      }
      return jsonResponse(pathname, { task }, 200);
    }

    return jsonResponse(
      pathname,
      errorBody("NOT_FOUND", `No route for ${request.method} ${pathname}.`),
      404,
    );
  } catch (error) {
    if (error instanceof UnsupportedMediaTypeError) {
      return jsonResponse(
        pathname,
        errorBody("UNSUPPORTED_MEDIA_TYPE", error.message),
        415,
      );
    }
    if (error instanceof TaskLimitError) {
      return tooManyRequests(pathname, error.message);
    }
    if (error instanceof ValidationError) {
      if (pathname === "/") {
        return htmlResponse(pathname, renderErrorPage(error.message), 400);
      }
      return jsonResponse(pathname, errorBody("BAD_REQUEST", error.message), 400);
    }
    const message = error instanceof Error ? error.message : "Unexpected error";
    console.error(JSON.stringify({ message: "unhandled error", error: message, path: pathname }));
    return jsonResponse(
      pathname,
      errorBody("INTERNAL_ERROR", "Internal server error."),
      500,
    );
  }
}

export function createApp(store?: TaskStore, options?: PulseAppOptions): PulseApp {
  return {
    fetch(request: Request, env?: Env): Promise<Response> {
      return handleRequest(request, env, store, options);
    },
  };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
