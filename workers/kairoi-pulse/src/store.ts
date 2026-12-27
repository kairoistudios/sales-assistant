import {
  isTaskStatus,
  nextStatus,
  type CreateTaskInput,
  type PatchTaskInput,
  type Task,
  type TaskStatus,
} from "./types";

export const TASKS_KV_KEY = "tasks:v1";
export const MAX_TASKS = 200;

export interface TaskStoreOptions {
  maxTasks?: number;
}

export class TaskLimitError extends Error {
  readonly code = "TOO_MANY_REQUESTS" as const;

  constructor(maxTasks: number) {
    super(`Task limit of ${maxTasks} reached.`);
    this.name = "TaskLimitError";
  }
}

export interface TaskStore {
  list(status?: TaskStatus): Promise<Task[]>;
  create(input: CreateTaskInput): Promise<Task>;
  patch(id: string, input: PatchTaskInput): Promise<Task | null>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function sortNewestFirst(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.createdAt === b.createdAt) {
      return b.id.localeCompare(a.id);
    }
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

function applyPatch(task: Task, input: PatchTaskInput): Task {
  const status = input.status ?? nextStatus(task.status);
  const blocker = input.blocker === undefined ? task.blocker : input.blocker;
  return {
    ...task,
    status,
    blocker: blocker ?? null,
    updatedAt: nowIso(),
  };
}

function isTask(value: unknown): value is Task {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const task = value as Partial<Task>;
  return (
    typeof task.id === "string" &&
    typeof task.title === "string" &&
    typeof task.owner === "string" &&
    isTaskStatus(task.status) &&
    (task.blocker === null || typeof task.blocker === "string") &&
    typeof task.createdAt === "string" &&
    typeof task.updatedAt === "string"
  );
}

function parseStoredTasks(raw: unknown): Task[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter(isTask);
}

function assertUnderTaskCap(tasks: Task[], maxTasks: number): void {
  if (tasks.length >= maxTasks) {
    throw new TaskLimitError(maxTasks);
  }
}

export class MemoryTaskStore implements TaskStore {
  private tasks: Task[] = [];
  private readonly maxTasks: number;

  constructor(options?: TaskStoreOptions) {
    this.maxTasks = options?.maxTasks ?? MAX_TASKS;
  }

  async list(status?: TaskStatus): Promise<Task[]> {
    const ordered = sortNewestFirst(this.tasks);
    return status ? ordered.filter((task) => task.status === status) : ordered;
  }

  async create(input: CreateTaskInput): Promise<Task> {
    assertUnderTaskCap(this.tasks, this.maxTasks);
    const timestamp = nowIso();
    const task: Task = {
      id: crypto.randomUUID(),
      title: input.title,
      owner: input.owner,
      status: "todo",
      blocker: input.blocker ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.tasks.push(task);
    return task;
  }

  async patch(id: string, input: PatchTaskInput): Promise<Task | null> {
    const index = this.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }
    const current = this.tasks[index];
    if (!current) {
      return null;
    }
    const updated = applyPatch(current, input);
    this.tasks[index] = updated;
    return updated;
  }
}

export class KvTaskStore implements TaskStore {
  private readonly maxTasks: number;

  constructor(
    private readonly kv: KVNamespace,
    options?: TaskStoreOptions,
  ) {
    this.maxTasks = options?.maxTasks ?? MAX_TASKS;
  }

  private async readAll(): Promise<Task[]> {
    const raw = await this.kv.get(TASKS_KV_KEY);
    if (raw === null) {
      return [];
    }
    try {
      return parseStoredTasks(JSON.parse(raw) as unknown);
    } catch {
      return [];
    }
  }

  private async writeAll(tasks: Task[]): Promise<void> {
    await this.kv.put(TASKS_KV_KEY, JSON.stringify(tasks));
  }

  async list(status?: TaskStatus): Promise<Task[]> {
    const ordered = sortNewestFirst(await this.readAll());
    return status ? ordered.filter((task) => task.status === status) : ordered;
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const timestamp = nowIso();
    const task: Task = {
      id: crypto.randomUUID(),
      title: input.title,
      owner: input.owner,
      status: "todo",
      blocker: input.blocker ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const tasks = await this.readAll();
    assertUnderTaskCap(tasks, this.maxTasks);
    tasks.push(task);
    await this.writeAll(tasks);
    return task;
  }

  async patch(id: string, input: PatchTaskInput): Promise<Task | null> {
    const tasks = await this.readAll();
    const index = tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }
    const current = tasks[index];
    if (!current) {
      return null;
    }
    const updated = applyPatch(current, input);
    tasks[index] = updated;
    await this.writeAll(tasks);
    return updated;
  }
}
