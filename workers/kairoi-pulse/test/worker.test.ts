import { beforeEach, describe, expect, it } from "vitest";
import worker, {
  createApp,
  fallbackWriteWindowKeyCount,
  MAX_RATE_LIMIT_KEYS,
  resetFallbackWriteLimiter,
} from "../src/index";
import { KvTaskStore, MemoryTaskStore, TASKS_KV_KEY } from "../src/store";
import type { Env, ErrorResponse, HealthResponse, Task } from "../src/types";
import { escapeHtml } from "../src/validation";

const SECURITY_HEADERS = {
  "content-security-policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
} as const;

class MemoryKv {
  readonly data = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.data.has(key) ? (this.data.get(key) ?? null) : null;
  }

  async put(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }
}

function asKv(mock: MemoryKv): KVNamespace {
  return mock as unknown as KVNamespace;
}

function jsonRequest(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Request {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  return new Request(`https://pulse.test${path}`, { ...init, headers, body });
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function expectSecurityHeaders(response: Response, api = false): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(response.headers.get(name)).toBe(value);
  }
  if (api) {
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
}

async function createTask(
  app: ReturnType<typeof createApp>,
  input: { title: string; owner: string; blocker?: string | null },
): Promise<Task> {
  const response = await app.fetch(jsonRequest("/api/tasks", { method: "POST", json: input }));
  expect(response.status).toBe(201);
  const body = await readJson<{ task: Task }>(response);
  return body.task;
}

beforeEach(() => {
  resetFallbackWriteLimiter();
});

describe("GET /api/health", () => {
  it("reports memory storage when PULSE_KV is absent", async () => {
    const app = createApp(new MemoryTaskStore());
    const response = await app.fetch(jsonRequest("/api/health"));
    expect(response.status).toBe(200);
    expectSecurityHeaders(response, true);
    const body = await readJson<HealthResponse>(response);
    expect(body.ok).toBe(true);
    expect(body.service).toBe("kairoi-pulse");
    expect(body.storage).toBe("memory");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it("reports kv storage and reads/writes tasks:v1 on the default worker handler", async () => {
    const kv = new MemoryKv();
    const env: Env = { PULSE_KV: asKv(kv) };

    const health = await worker.fetch(jsonRequest("/api/health"), env);
    expect(health.status).toBe(200);
    expect((await readJson<HealthResponse>(health)).storage).toBe("kv");

    const created = await worker.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        json: { title: "Ship pulse", owner: "alex" },
      }),
      env,
    );
    expect(created.status).toBe(201);
    const stored = kv.data.get(TASKS_KV_KEY);
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored ?? "[]") as Task[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.title).toBe("Ship pulse");

    const listed = await worker.fetch(jsonRequest("/api/tasks"), env);
    const listBody = await readJson<{ tasks: Task[] }>(listed);
    expect(listBody.tasks).toHaveLength(1);
    expect(listBody.tasks[0]?.owner).toBe("alex");
  });
});

describe("GET /api/tasks", () => {
  it("returns tasks newest first and filters by status", async () => {
    const app = createApp(new MemoryTaskStore());
    const first = await createTask(app, { title: "First", owner: "sam" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await createTask(app, { title: "Second", owner: "sam" });

    const listed = await app.fetch(jsonRequest("/api/tasks"));
    expect(listed.status).toBe(200);
    expectSecurityHeaders(listed, true);
    const body = await readJson<{ tasks: Task[] }>(listed);
    expect(body.tasks.map((task) => task.id)).toEqual([second.id, first.id]);

    await app.fetch(
      jsonRequest(`/api/tasks/${second.id}`, {
        method: "PATCH",
        json: { status: "blocked" },
      }),
    );

    const filtered = await app.fetch(jsonRequest("/api/tasks?status=blocked"));
    const filteredBody = await readJson<{ tasks: Task[] }>(filtered);
    expect(filteredBody.tasks).toHaveLength(1);
    expect(filteredBody.tasks[0]?.id).toBe(second.id);

    const todo = await app.fetch(jsonRequest("/api/tasks?status=todo"));
    const todoBody = await readJson<{ tasks: Task[] }>(todo);
    expect(todoBody.tasks.map((task) => task.id)).toEqual([first.id]);
  });

  it("returns 400 for an invalid status query", async () => {
    const app = createApp(new MemoryTaskStore());
    const response = await app.fetch(jsonRequest("/api/tasks?status=nope"));
    expect(response.status).toBe(400);
    const body = await readJson<ErrorResponse>(response);
    expect(body.error.code).toBe("BAD_REQUEST");
  });
});

describe("POST /api/tasks", () => {
  it("creates a valid task with 201", async () => {
    const app = createApp(new MemoryTaskStore());
    const response = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        json: { title: "  Write brief  ", owner: "  riley ", blocker: "  waiting on copy " },
      }),
    );
    expect(response.status).toBe(201);
    const body = await readJson<{ task: Task }>(response);
    expect(body.task.title).toBe("Write brief");
    expect(body.task.owner).toBe("riley");
    expect(body.task.blocker).toBe("waiting on copy");
    expect(body.task.status).toBe("todo");
    expect(body.task.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it("rejects missing, empty, and overlong fields", async () => {
    const app = createApp(new MemoryTaskStore());
    const cases = [
      { owner: "sam" },
      { title: "Task" },
      { title: "   ", owner: "sam" },
      { title: "Task", owner: "" },
      { title: "x".repeat(141), owner: "sam" },
      { title: "Task", owner: "y".repeat(61) },
      { title: "Task", owner: "sam", blocker: "z".repeat(281) },
    ];

    for (const json of cases) {
      const response = await app.fetch(jsonRequest("/api/tasks", { method: "POST", json }));
      expect(response.status).toBe(400);
      const body = await readJson<ErrorResponse>(response);
      expect(body.error.code).toBe("BAD_REQUEST");
    }
  });

  it("rejects oversized payloads and invalid JSON", async () => {
    const app = createApp(new MemoryTaskStore());
    const oversized = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: `{"title":"${"a".repeat(8200)}","owner":"sam"}`,
      }),
    );
    expect(oversized.status).toBe(400);
    expect((await readJson<ErrorResponse>(oversized)).error.code).toBe("BAD_REQUEST");

    const invalid = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      }),
    );
    expect(invalid.status).toBe(400);
    expect((await readJson<ErrorResponse>(invalid)).error.code).toBe("BAD_REQUEST");
  });
});

describe("PATCH /api/tasks/:id", () => {
  it("updates status explicitly and cycles when status is omitted", async () => {
    const app = createApp(new MemoryTaskStore());
    const task = await createTask(app, { title: "Cycle", owner: "morgan" });

    const explicit = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        json: { status: "blocked" },
      }),
    );
    expect(explicit.status).toBe(200);
    expect((await readJson<{ task: Task }>(explicit)).task.status).toBe("blocked");

    const cycleApp = createApp(new MemoryTaskStore());
    const cycling = await createTask(cycleApp, { title: "Toggle", owner: "morgan" });
    const expected = ["in-progress", "blocked", "done", "todo"] as const;
    for (const status of expected) {
      const response = await cycleApp.fetch(
        jsonRequest(`/api/tasks/${cycling.id}`, { method: "PATCH", json: {} }),
      );
      expect(response.status).toBe(200);
      expect((await readJson<{ task: Task }>(response)).task.status).toBe(status);
    }
  });

  it("updates and clears blocker notes", async () => {
    const app = createApp(new MemoryTaskStore());
    const task = await createTask(app, { title: "Need copy", owner: "morgan" });

    const updated = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        json: { status: "todo", blocker: "waiting on legal" },
      }),
    );
    expect((await readJson<{ task: Task }>(updated)).task.blocker).toBe("waiting on legal");

    const cleared = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        json: { status: "todo", blocker: null },
      }),
    );
    const clearedTask = (await readJson<{ task: Task }>(cleared)).task;
    expect(clearedTask.blocker).toBeNull();
    expect(clearedTask.status).toBe("todo");
  });

  it("returns 404 for unknown ids and 400 for invalid status", async () => {
    const app = createApp(new MemoryTaskStore());
    const missing = await app.fetch(
      jsonRequest("/api/tasks/does-not-exist", { method: "PATCH", json: {} }),
    );
    expect(missing.status).toBe(404);
    expect((await readJson<ErrorResponse>(missing)).error.code).toBe("NOT_FOUND");

    const task = await createTask(app, { title: "Valid", owner: "morgan" });
    const invalid = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        json: { status: "later" },
      }),
    );
    expect(invalid.status).toBe(400);
    expect((await readJson<ErrorResponse>(invalid)).error.code).toBe("BAD_REQUEST");
  });
});

describe("routing errors", () => {
  it("returns 404 for unknown routes and 405 for unsupported methods", async () => {
    const app = createApp(new MemoryTaskStore());

    const missing = await app.fetch(jsonRequest("/api/unknown"));
    expect(missing.status).toBe(404);
    expectSecurityHeaders(missing, true);
    expect((await readJson<ErrorResponse>(missing)).error.code).toBe("NOT_FOUND");

    const healthPost = await app.fetch(jsonRequest("/api/health", { method: "POST", json: {} }));
    expect(healthPost.status).toBe(405);
    expect((await readJson<ErrorResponse>(healthPost)).error.code).toBe("METHOD_NOT_ALLOWED");

    const tasksDelete = await app.fetch(jsonRequest("/api/tasks", { method: "DELETE" }));
    expect(tasksDelete.status).toBe(405);

    const homePost = await app.fetch(jsonRequest("/", { method: "POST", json: {} }));
    expect(homePost.status).toBe(405);
  });
});

describe("GET /", () => {
  it("renders HTML with security headers, status filtering, and XSS escaping", async () => {
    const store = new MemoryTaskStore();
    const app = createApp(store);
    await store.create({
      title: `<script>alert("xss")</script> & 'quote'`,
      owner: `Ann & "Bob" <admin>`,
      blocker: `Need <b>review</b> & O'Reilly`,
    });
    await store.create({ title: "Safe task", owner: "casey", blocker: null });
    const blocked = (await store.list()).find((task) => task.title === "Safe task");
    if (!blocked) {
      throw new Error("expected seeded task");
    }
    await store.patch(blocked.id, { status: "blocked" });

    const home = await app.fetch(jsonRequest("/"));
    expect(home.status).toBe(200);
    expect(home.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expectSecurityHeaders(home, false);
    const html = await home.text();
    expect(html).toContain("Kairoi Pulse");
    expect(html).toContain("Add task");
    expect(html).toContain('href="/?status=todo"');
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(escapeHtml(`<script>alert("xss")</script> & 'quote'`));
    expect(html).toContain(escapeHtml(`Ann & "Bob" <admin>`));
    expect(html).toContain(escapeHtml(`Need <b>review</b> & O'Reilly`));
    expect(html).not.toContain("innerHTML");

    const filtered = await app.fetch(jsonRequest("/?status=blocked"));
    expect(filtered.status).toBe(200);
    const filteredHtml = await filtered.text();
    expect(filteredHtml).toContain("Safe task");
    expect(filteredHtml).not.toContain(escapeHtml(`<script>alert("xss")</script> & 'quote'`));

    const invalid = await app.fetch(jsonRequest("/?status=nope"));
    expect(invalid.status).toBe(400);
  });
});

describe("KvTaskStore", () => {
  it("persists the task list under tasks:v1", async () => {
    const kv = new MemoryKv();
    const store = new KvTaskStore(asKv(kv));
    const created = await store.create({ title: "KV task", owner: "drew", blocker: null });
    expect(kv.data.get(TASKS_KV_KEY)).toContain(created.id);
    const listed = await store.list();
    expect(listed[0]?.id).toBe(created.id);
  });
});

describe("KP-01 task cap and write rate limiting", () => {
  it("returns 429 TOO_MANY_REQUESTS when the task cap is reached and does not grow the store", async () => {
    const store = new MemoryTaskStore({ maxTasks: 2 });
    const app = createApp(store, { fallbackWriteLimit: false });

    await createTask(app, { title: "One", owner: "sam" });
    await createTask(app, { title: "Two", owner: "sam" });

    const capped = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        json: { title: "Three", owner: "sam" },
      }),
    );
    expect(capped.status).toBe(429);
    expectSecurityHeaders(capped, true);
    expect((await readJson<ErrorResponse>(capped)).error.code).toBe("TOO_MANY_REQUESTS");
    expect(await store.list()).toHaveLength(2);
  });

  it("returns 429 when WRITE_LIMITER rejects POST and PATCH writes", async () => {
    const keys: string[] = [];
    const env: Env = {
      WRITE_LIMITER: {
        async limit({ key }) {
          keys.push(key);
          return { success: false };
        },
      },
    };
    const store = new MemoryTaskStore();
    const app = createApp(store, { fallbackWriteLimit: false });
    const seeded = await store.create({ title: "Seed", owner: "sam", blocker: null });

    const created = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.10" },
        json: { title: "Blocked", owner: "sam" },
      }),
      env,
    );
    expect(created.status).toBe(429);
    expect(created.headers.get("retry-after")).toBe("60");
    expectSecurityHeaders(created, true);
    expect((await readJson<ErrorResponse>(created)).error.code).toBe("TOO_MANY_REQUESTS");
    expect(await store.list()).toHaveLength(1);

    const patched = await app.fetch(
      jsonRequest(`/api/tasks/${seeded.id}`, {
        method: "PATCH",
        headers: { "cf-connecting-ip": "198.51.100.20" },
        json: { status: "done" },
      }),
      env,
    );
    expect(patched.status).toBe(429);
    expect(patched.headers.get("retry-after")).toBe("60");
    expectSecurityHeaders(patched, true);
    expect((await readJson<ErrorResponse>(patched)).error.code).toBe("TOO_MANY_REQUESTS");
    expect((await store.list())[0]?.status).toBe("todo");
    expect(keys).toEqual(["203.0.113.10", "198.51.100.20"]);
  });

  it("enforces the in-memory fallback limiter when WRITE_LIMITER is unbound", async () => {
    const app = createApp(new MemoryTaskStore(), {
      fallbackWriteLimit: { limit: 2, windowMs: 60_000 },
    });
    const headers = { "cf-connecting-ip": "203.0.113.55" };

    const first = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers,
        json: { title: "First", owner: "sam" },
      }),
    );
    expect(first.status).toBe(201);
    const task = (await readJson<{ task: Task }>(first)).task;

    const second = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers,
        json: { status: "in-progress" },
      }),
    );
    expect(second.status).toBe(200);

    const third = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers,
        json: { title: "Third", owner: "sam" },
      }),
    );
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBe("60");
    expectSecurityHeaders(third, true);
    expect((await readJson<ErrorResponse>(third)).error.code).toBe("TOO_MANY_REQUESTS");
  });

  it("enforces the local sliding-window limiter even when WRITE_LIMITER always allows", async () => {
    const env: Env = {
      WRITE_LIMITER: {
        async limit() {
          return { success: true };
        },
      },
    };
    const app = createApp(new MemoryTaskStore(), {
      fallbackWriteLimit: { limit: 2, windowMs: 60_000 },
    });
    const headers = { "cf-connecting-ip": "203.0.113.77" };

    const first = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers,
        json: { title: "First", owner: "sam" },
      }),
      env,
    );
    expect(first.status).toBe(201);
    const task = (await readJson<{ task: Task }>(first)).task;

    const second = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers,
        json: { status: "in-progress" },
      }),
      env,
    );
    expect(second.status).toBe(200);

    const third = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers,
        json: { title: "Third", owner: "sam" },
      }),
      env,
    );
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBe("60");
    expectSecurityHeaders(third, true);
    expect((await readJson<ErrorResponse>(third)).error.code).toBe("TOO_MANY_REQUESTS");
  });

  it("ignores X-Forwarded-For and shares the anonymous bucket without CF-Connecting-IP", async () => {
    const app = createApp(new MemoryTaskStore(), {
      fallbackWriteLimit: { limit: 2, windowMs: 60_000 },
    });

    const first = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.1" },
        json: { title: "First", owner: "sam" },
      }),
    );
    expect(first.status).toBe(201);
    const task = (await readJson<{ task: Task }>(first)).task;

    const second = await app.fetch(
      jsonRequest(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "x-forwarded-for": "203.0.113.9, 192.0.2.1" },
        json: { status: "in-progress" },
      }),
    );
    expect(second.status).toBe(200);

    const third = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "x-forwarded-for": "192.0.2.88" },
        json: { title: "Third", owner: "sam" },
      }),
    );
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBe("60");
    expectSecurityHeaders(third, true);
    expect((await readJson<ErrorResponse>(third)).error.code).toBe("TOO_MANY_REQUESTS");
  });

  it("prunes expired keys and never exceeds the configured rate-limit key cap", async () => {
    const pruneApp = createApp(new MemoryTaskStore(), {
      fallbackWriteLimit: { limit: 5, windowMs: 25 },
    });

    const first = await pruneApp.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.1" },
        json: { title: "Expiring", owner: "sam" },
      }),
    );
    expect(first.status).toBe(201);
    expect(fallbackWriteWindowKeyCount()).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 40));

    const afterExpiry = await pruneApp.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.2" },
        json: { title: "Fresh", owner: "sam" },
      }),
    );
    expect(afterExpiry.status).toBe(201);
    expect(fallbackWriteWindowKeyCount()).toBe(1);

    resetFallbackWriteLimiter();

    const store = new MemoryTaskStore();
    const seeded = await store.create({ title: "Cap seed", owner: "sam", blocker: null });
    const capApp = createApp(store, {
      fallbackWriteLimit: { limit: 1, windowMs: 60_000 },
    });

    for (let i = 0; i < MAX_RATE_LIMIT_KEYS; i += 1) {
      const ip = `198.51.${Math.floor(i / 256)}.${i % 256}`;
      const response = await capApp.fetch(
        jsonRequest(`/api/tasks/${seeded.id}`, {
          method: "PATCH",
          headers: { "cf-connecting-ip": ip },
          json: { status: "todo" },
        }),
      );
      expect(response.status).toBe(200);
      expect(fallbackWriteWindowKeyCount()).toBeLessThanOrEqual(MAX_RATE_LIMIT_KEYS);
    }
    expect(fallbackWriteWindowKeyCount()).toBe(MAX_RATE_LIMIT_KEYS);

    const overflow = await capApp.fetch(
      jsonRequest(`/api/tasks/${seeded.id}`, {
        method: "PATCH",
        headers: { "cf-connecting-ip": "203.0.113.250" },
        json: { status: "in-progress" },
      }),
    );
    expect(overflow.status).toBe(200);
    expect(fallbackWriteWindowKeyCount()).toBe(MAX_RATE_LIMIT_KEYS);

    const oldestAgain = await capApp.fetch(
      jsonRequest(`/api/tasks/${seeded.id}`, {
        method: "PATCH",
        headers: { "cf-connecting-ip": "198.51.0.0" },
        json: { status: "blocked" },
      }),
    );
    expect(oldestAgain.status).toBe(200);
    expect(fallbackWriteWindowKeyCount()).toBe(MAX_RATE_LIMIT_KEYS);
  });
});

describe("KP-02 Content-Type enforcement", () => {
  it("returns 415 when Content-Type is missing or not JSON", async () => {
    const app = createApp(new MemoryTaskStore(), { fallbackWriteLimit: false });

    const missing = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ title: "No type", owner: "sam" }),
      }),
    );
    expect(missing.status).toBe(415);
    expectSecurityHeaders(missing, true);
    expect((await readJson<ErrorResponse>(missing)).error.code).toBe("UNSUPPORTED_MEDIA_TYPE");

    const plain = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ title: "Plain", owner: "sam" }),
      }),
    );
    expect(plain.status).toBe(415);
    expect((await readJson<ErrorResponse>(plain)).error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("accepts application/json with a charset parameter", async () => {
    const app = createApp(new MemoryTaskStore(), { fallbackWriteLimit: false });
    const response = await app.fetch(
      jsonRequest("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ title: "Charset", owner: "sam" }),
      }),
    );
    expect(response.status).toBe(201);
    expect((await readJson<{ task: Task }>(response)).task.title).toBe("Charset");
  });

  it("sends Content-Type application/json from the UI client", async () => {
    const app = createApp(new MemoryTaskStore(), { fallbackWriteLimit: false });
    const home = await app.fetch(jsonRequest("/"));
    const html = await home.text();
    expect(html).toContain('headers: { "content-type": "application/json" }');
  });
});

describe("KP-03 streaming payload limit", () => {
  it("aborts a streamed body over 8,192 bytes without consuming later chunks", async () => {
    const app = createApp(new MemoryTaskStore(), { fallbackWriteLimit: false });
    let subsequentPulls = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          controller.enqueue(new Uint8Array(8193));
        },
        pull() {
          subsequentPulls += 1;
          return new Promise(() => {
            // Hang if the reader tries to consume bytes after the 8 KiB cap.
          });
        },
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );

    const response = await app.fetch(
      new Request("https://pulse.test/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: stream,
        duplex: "half",
      } as RequestInit),
    );

    expect(response.status).toBe(400);
    expect((await readJson<ErrorResponse>(response)).error.code).toBe("BAD_REQUEST");
    expect(cancelled).toBe(true);
    expect(subsequentPulls).toBe(0);
  });
});

describe("KP-04 malformed task ids", () => {
  it("returns 400 BAD_REQUEST for a malformed percent-encoded task id", async () => {
    const app = createApp(new MemoryTaskStore(), { fallbackWriteLimit: false });
    const response = await app.fetch(
      jsonRequest("/api/tasks/%E0%A4%A", { method: "PATCH", json: {} }),
    );
    expect(response.status).toBe(400);
    expectSecurityHeaders(response, true);
    expect((await readJson<ErrorResponse>(response)).error.code).toBe("BAD_REQUEST");
  });
});

describe("KP-05 invalid stored task status", () => {
  it("ignores corrupt KV records with unrecognized status and still renders GET /", async () => {
    const kv = new MemoryKv();
    const valid: Task = {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Healthy task",
      owner: "drew",
      status: "todo",
      blocker: null,
      createdAt: "2026-12-27T00:00:00.000Z",
      updatedAt: "2026-12-27T00:00:00.000Z",
    };
    kv.data.set(
      TASKS_KV_KEY,
      JSON.stringify([
        valid,
        { ...valid, id: "22222222-2222-4222-8222-222222222222", title: "Corrupt", status: "unknown" },
      ]),
    );

    const store = new KvTaskStore(asKv(kv));
    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(valid.id);

    const env: Env = { PULSE_KV: asKv(kv) };
    const home = await worker.fetch(jsonRequest("/"), env);
    expect(home.status).toBe(200);
    const html = await home.text();
    expect(html).toContain("Healthy task");
    expect(html).not.toContain("Corrupt");
  });
});
