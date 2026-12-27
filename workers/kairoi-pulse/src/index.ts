import { KvTaskStore, MemoryTaskStore, type TaskStore } from "./store";
import type { Env, ErrorResponse, HealthResponse, TaskStatus } from "./types";
import { renderErrorPage, renderHomePage } from "./ui";
import {
  parseCreateTaskInput,
  parsePatchTaskInput,
  parseStatusQuery,
  readJsonBody,
  ValidationError,
} from "./validation";

const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

const fallbackMemoryStore = new MemoryTaskStore();

export interface PulseApp {
  fetch(request: Request, env?: Env): Promise<Response>;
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
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

async function handleRequest(
  request: Request,
  env: Env | undefined,
  injectedStore?: TaskStore,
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

export function createApp(store?: TaskStore): PulseApp {
  return {
    fetch(request: Request, env?: Env): Promise<Response> {
      return handleRequest(request, env, store);
    },
  };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
