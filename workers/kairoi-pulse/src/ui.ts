import { TASK_STATUSES, type Task, type TaskStatus } from "./types";
import { escapeHtml } from "./validation";

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "Todo",
  "in-progress": "In progress",
  blocked: "Blocked",
  done: "Done",
};

function renderTask(task: Task): string {
  const blocker = task.blocker
    ? `<p class="blocker"><span>Blocker</span> ${escapeHtml(task.blocker)}</p>`
    : "";

  return `<article class="task" data-id="${escapeHtml(task.id)}" data-status="${escapeHtml(task.status)}">
  <div class="task-main">
    <h2>${escapeHtml(task.title)}</h2>
    <p class="meta">Owner <strong>${escapeHtml(task.owner)}</strong></p>
    ${blocker}
  </div>
  <div class="task-side">
    <span class="pill pill-${escapeHtml(task.status)}">${escapeHtml(STATUS_LABELS[task.status])}</span>
    <button type="button" class="toggle" data-id="${escapeHtml(task.id)}">Advance status</button>
  </div>
</article>`;
}

function renderTabs(active: TaskStatus | undefined): string {
  const tabs: Array<{ href: string; label: string; current: boolean }> = [
    { href: "/", label: "All", current: active === undefined },
    ...TASK_STATUSES.map((status) => ({
      href: `/?status=${status}`,
      label: STATUS_LABELS[status],
      current: active === status,
    })),
  ];

  return tabs
    .map((tab) => {
      const current = tab.current ? ' aria-current="page"' : "";
      return `<a class="tab${tab.current ? " is-active" : ""}" href="${escapeHtml(tab.href)}"${current}>${escapeHtml(tab.label)}</a>`;
    })
    .join("");
}

export function renderHomePage(tasks: Task[], filter?: TaskStatus): string {
  const list =
    tasks.length === 0
      ? `<p class="empty">No tasks${filter ? ` in ${escapeHtml(STATUS_LABELS[filter])}` : ""} yet.</p>`
      : tasks.map(renderTask).join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kairoi Pulse</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f1ea;
      --ink: #1d2433;
      --muted: #5c6578;
      --card: #fffdf8;
      --line: #d9d1c3;
      --accent: #0f6e6b;
      --accent-ink: #ffffff;
      --todo: #3d5a80;
      --progress: #b86e00;
      --blocked: #9b2226;
      --done: #2d6a4f;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", "Helvetica Neue", sans-serif;
      background: var(--bg);
      color: var(--ink);
    }
    main {
      max-width: 880px;
      margin: 0 auto;
      padding: 32px 20px 64px;
    }
    h1 { margin: 0 0 8px; font-size: 2rem; }
    .lede { margin: 0 0 24px; color: var(--muted); }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
    .tab {
      text-decoration: none;
      color: var(--ink);
      border: 1px solid var(--line);
      background: var(--card);
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 0.92rem;
    }
    .tab.is-active {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-ink);
    }
    form, .task, .empty {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
    }
    form {
      display: grid;
      gap: 12px;
      padding: 16px;
      margin-bottom: 20px;
    }
    label { display: grid; gap: 6px; font-size: 0.9rem; color: var(--muted); }
    input, textarea {
      font: inherit;
      color: var(--ink);
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 10px 12px;
      background: #fff;
    }
    button {
      font: inherit;
      border: 0;
      border-radius: 10px;
      padding: 10px 14px;
      background: var(--accent);
      color: var(--accent-ink);
      cursor: pointer;
    }
    .form-error { color: var(--blocked); min-height: 1.2em; margin: 0; }
    .list { display: grid; gap: 12px; }
    .task {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 16px;
    }
    .task h2 { margin: 0 0 6px; font-size: 1.1rem; }
    .meta, .blocker, .empty { margin: 0; color: var(--muted); }
    .blocker { margin-top: 8px; }
    .blocker span { font-weight: 600; color: var(--ink); }
    .task-side { display: grid; gap: 8px; justify-items: end; align-content: start; }
    .pill {
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.8rem;
      color: #fff;
    }
    .pill-todo { background: var(--todo); }
    .pill-in-progress { background: var(--progress); }
    .pill-blocked { background: var(--blocked); }
    .pill-done { background: var(--done); }
    .empty { padding: 20px; }
    @media (max-width: 640px) {
      .task { flex-direction: column; }
      .task-side { justify-items: start; }
    }
  </style>
</head>
<body>
  <main>
    <h1>Kairoi Pulse</h1>
    <p class="lede">Track studio tasks, owners, and blockers. Synthetic dry-run data only.</p>
    <nav class="tabs" aria-label="Filter tasks by status">${renderTabs(filter)}</nav>
    <form id="add-task">
      <label>Title <input name="title" maxlength="140" required></label>
      <label>Owner <input name="owner" maxlength="60" required></label>
      <label>Blocker (optional) <textarea name="blocker" maxlength="280" rows="2"></textarea></label>
      <button type="submit">Add task</button>
      <p class="form-error" id="form-error" role="status"></p>
    </form>
    <section class="list" id="task-list">${list}</section>
  </main>
  <script>
    const STATUS_LABELS = {
      "todo": "Todo",
      "in-progress": "In progress",
      "blocked": "Blocked",
      "done": "Done"
    };

    function currentFilter() {
      const params = new URLSearchParams(window.location.search);
      return params.get("status");
    }

    function setText(node, value) {
      node.textContent = value;
    }

    function renderTasks(tasks) {
      const list = document.getElementById("task-list");
      if (!list) return;
      list.replaceChildren();
      if (tasks.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty";
        const filter = currentFilter();
        setText(empty, filter ? "No tasks in " + (STATUS_LABELS[filter] || filter) + " yet." : "No tasks yet.");
        list.appendChild(empty);
        return;
      }
      for (const task of tasks) {
        const article = document.createElement("article");
        article.className = "task";
        article.dataset.id = task.id;
        article.dataset.status = task.status;

        const main = document.createElement("div");
        main.className = "task-main";
        const title = document.createElement("h2");
        setText(title, task.title);
        const meta = document.createElement("p");
        meta.className = "meta";
        setText(meta, "Owner ");
        const owner = document.createElement("strong");
        setText(owner, task.owner);
        meta.appendChild(owner);
        main.appendChild(title);
        main.appendChild(meta);
        if (task.blocker) {
          const blocker = document.createElement("p");
          blocker.className = "blocker";
          const label = document.createElement("span");
          setText(label, "Blocker");
          blocker.appendChild(label);
          blocker.appendChild(document.createTextNode(" " + task.blocker));
          main.appendChild(blocker);
        }

        const side = document.createElement("div");
        side.className = "task-side";
        const pill = document.createElement("span");
        pill.className = "pill pill-" + task.status;
        setText(pill, STATUS_LABELS[task.status] || task.status);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "toggle";
        button.dataset.id = task.id;
        setText(button, "Advance status");
        side.appendChild(pill);
        side.appendChild(button);

        article.appendChild(main);
        article.appendChild(side);
        list.appendChild(article);
      }
    }

    async function loadTasks() {
      const filter = currentFilter();
      const url = filter ? "/api/tasks?status=" + encodeURIComponent(filter) : "/api/tasks";
      const response = await fetch(url);
      if (!response.ok) return;
      const payload = await response.json();
      renderTasks(payload.tasks || []);
    }

    document.getElementById("add-task")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const errorNode = document.getElementById("form-error");
      const data = new FormData(form);
      const body = {
        title: String(data.get("title") || ""),
        owner: String(data.get("owner") || ""),
        blocker: String(data.get("blocker") || "")
      };
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        if (errorNode) setText(errorNode, payload?.error?.message || "Could not add task.");
        return;
      }
      form.reset();
      if (errorNode) setText(errorNode, "");
      await loadTasks();
    });

    document.getElementById("task-list")?.addEventListener("click", async (event) => {
      const target = event.target;
      if (!(target instanceof HTMLButtonElement) || !target.classList.contains("toggle")) return;
      const id = target.dataset.id;
      if (!id) return;
      target.disabled = true;
      const response = await fetch("/api/tasks/" + encodeURIComponent(id), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({})
      });
      target.disabled = false;
      if (response.ok) await loadTasks();
    });
  </script>
</body>
</html>`;
}

export function renderErrorPage(message: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kairoi Pulse</title>
  <style>
    body { font-family: "Segoe UI", sans-serif; background: #f4f1ea; color: #1d2433; margin: 0; }
    main { max-width: 640px; margin: 48px auto; padding: 0 20px; }
    a { color: #0f6e6b; }
  </style>
</head>
<body>
  <main>
    <h1>Kairoi Pulse</h1>
    <p>${escapeHtml(message)}</p>
    <p><a href="/">Back to tasks</a></p>
  </main>
</body>
</html>`;
}
