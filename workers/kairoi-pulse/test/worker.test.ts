import { describe, expect, it } from "vitest";
import worker, { createApp } from "../src/index";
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
