export const TASK_STATUSES = ["todo", "in-progress", "blocked", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  id: string;
  title: string;
  owner: string;
  status: TaskStatus;
  blocker: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaskInput {
  title: string;
  owner: string;
  blocker?: string | null;
}

export interface PatchTaskInput {
  status?: TaskStatus;
  blocker?: string | null;
}

export interface HealthResponse {
  ok: true;
  service: "kairoi-pulse";
  storage: "kv" | "memory";
  timestamp: string;
}

export interface ErrorResponse {
  error: {
    code:
      | "BAD_REQUEST"
      | "NOT_FOUND"
      | "METHOD_NOT_ALLOWED"
      | "INTERNAL_ERROR"
      | "TOO_MANY_REQUESTS"
      | "UNSUPPORTED_MEDIA_TYPE";
    message: string;
  };
}

export interface Env {
  PULSE_KV?: KVNamespace;
  WRITE_LIMITER?: RateLimit;
}

/** One-click status cycle: todo -> in-progress -> blocked -> done -> todo. */
export const STATUS_CYCLE: Record<TaskStatus, TaskStatus> = {
  todo: "in-progress",
  "in-progress": "blocked",
  blocked: "done",
  done: "todo",
};

export function nextStatus(status: TaskStatus): TaskStatus {
  return STATUS_CYCLE[status];
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && (TASK_STATUSES as readonly string[]).includes(value);
}
