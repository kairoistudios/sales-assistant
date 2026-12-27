import {
  isTaskStatus,
  type CreateTaskInput,
  type PatchTaskInput,
  type TaskStatus,
} from "./types";

export const MAX_PAYLOAD_BYTES = 8192;
export const TITLE_MAX = 140;
export const OWNER_MAX = 60;
export const BLOCKER_MAX = 280;

export class ValidationError extends Error {
  readonly code = "BAD_REQUEST" as const;

  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function parseStatusQuery(value: string | null): TaskStatus | undefined {
  if (value === null || value === "") {
    return undefined;
  }
  if (!isTaskStatus(value)) {
    throw new ValidationError(
      `Invalid status "${value}". Expected one of: todo, in-progress, blocked, done.`,
    );
  }
  return value;
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_PAYLOAD_BYTES) {
      throw new ValidationError("Request body exceeds the 8 KiB limit.");
    }
  }

  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_PAYLOAD_BYTES) {
    throw new ValidationError("Request body exceeds the 8 KiB limit.");
  }

  if (buffer.byteLength === 0) {
    throw new ValidationError("Request body must be valid JSON.");
  }

  const text = new TextDecoder().decode(buffer);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError(`${label} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function requireTrimmedString(
  value: unknown,
  field: string,
  min: number,
  max: number,
): string {
  if (typeof value !== "string") {
    throw new ValidationError(`${field} is required and must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new ValidationError(
      `${field} must be between ${min} and ${max} characters after trimming.`,
    );
  }
  return trimmed;
}

function parseBlocker(value: unknown, { requiredPresent }: { requiredPresent: boolean }): string | null | undefined {
  if (value === undefined) {
    return requiredPresent ? null : undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new ValidationError("blocker must be a string or null.");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > BLOCKER_MAX) {
    throw new ValidationError(`blocker must be at most ${BLOCKER_MAX} characters.`);
  }
  return trimmed;
}

export function parseCreateTaskInput(value: unknown): CreateTaskInput {
  const body = asRecord(value, "Create payload");
  const title = requireTrimmedString(body.title, "title", 1, TITLE_MAX);
  const owner = requireTrimmedString(body.owner, "owner", 1, OWNER_MAX);
  const blocker = parseBlocker(body.blocker, { requiredPresent: true }) ?? null;
  return { title, owner, blocker };
}

export function parsePatchTaskInput(value: unknown): PatchTaskInput {
  const body = asRecord(value, "Patch payload");
  const input: PatchTaskInput = {};

  if ("status" in body && body.status !== undefined) {
    if (!isTaskStatus(body.status)) {
      throw new ValidationError(
        "status must be one of: todo, in-progress, blocked, done.",
      );
    }
    input.status = body.status;
  }

  if ("blocker" in body) {
    input.blocker = parseBlocker(body.blocker, { requiredPresent: true }) ?? null;
  }

  return input;
}
