import type {
  CategorizedTasks,
  JiraTask,
  StatusCategoryKey,
  WorkloadStats,
} from "./types";

export function getAuthHeader(email: string, apiToken: string): string {
  const credentials = Buffer.from(`${email}:${apiToken}`).toString("base64");
  return `Basic ${credentials}`;
}

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function parseDueDate(dueDate: string | null): Date | null {
  if (!dueDate) return null;
  // Jira duedate is YYYY-MM-DD (date-only, no timezone)
  const [y, m, day] = dueDate.split("-").map(Number);
  if (!y || !m || !day) return null;
  return new Date(y, m - 1, day);
}

export function isOverdue(dueDate: string | null, today = startOfToday()): boolean {
  const due = parseDueDate(dueDate);
  if (!due) return false;
  return due < today;
}

export function isDueToday(dueDate: string | null, today = startOfToday()): boolean {
  const due = parseDueDate(dueDate);
  if (!due) return false;
  return due.getTime() === today.getTime();
}

export function categorizeTasks(tasks: JiraTask[]): CategorizedTasks {
  const today = startOfToday();
  const overdue: JiraTask[] = [];
  const currentFocus: JiraTask[] = [];
  const upcoming: JiraTask[] = [];

  for (const task of tasks) {
    if (task.statusCategory === "done") continue;

    const overdueTask = isOverdue(task.dueDate, today);
    const dueToday = isDueToday(task.dueDate, today);
    const inProgress = task.statusCategory === "indeterminate";

    if (overdueTask) {
      overdue.push(task);
    } else if (inProgress || dueToday) {
      currentFocus.push(task);
    } else {
      upcoming.push(task);
    }
  }

  return { overdue, currentFocus, upcoming };
}

export function computeStats(tasks: CategorizedTasks): WorkloadStats {
  const active = [
    ...tasks.overdue,
    ...tasks.currentFocus,
    ...tasks.upcoming,
  ];

  return {
    totalActive: active.length,
    overdue: tasks.overdue.length,
    dueToday: active.filter((t) => isDueToday(t.dueDate)).length,
  };
}

export function mapStatusCategory(
  key: string | undefined,
): StatusCategoryKey {
  if (key === "new" || key === "indeterminate" || key === "done") {
    return key;
  }
  return "undefined";
}

interface JiraIssueRaw {
  id: string;
  key: string;
  fields: {
    summary?: string;
    status?: {
      name?: string;
      statusCategory?: { key?: string };
    };
    duedate?: string | null;
    priority?: { name?: string } | null;
  };
}

export function mapIssueToTask(
  issue: JiraIssueRaw,
  domain: string,
): JiraTask {
  return {
    id: issue.id,
    key: issue.key,
    summary: issue.fields.summary ?? "(No summary)",
    status: issue.fields.status?.name ?? "Unknown",
    statusCategory: mapStatusCategory(issue.fields.status?.statusCategory?.key),
    dueDate: issue.fields.duedate ?? null,
    priority: issue.fields.priority?.name ?? null,
    url: `https://${domain}/browse/${issue.key}`,
  };
}
