import type { StatusCategoryKey } from "@/lib/types";

/** One to-do item as the Daily Developer Update sees it (from /api/todos/update). */
export interface UpdateTask {
  /** The to-do item's id */
  id: string;
  issueKey: string | null;
  url: string | null;
  /** Jira summary, or the to-do text when there's no ticket */
  details: string;
  done: boolean;
  jiraStatus: string | null;
  statusCategory: StatusCategoryKey | null;
  dueDate: string | null;
  /** Active or completed PRs that mention the ticket */
  prIds: number[];
}

export interface UpdateResponse {
  date: string;
  tasks: UpdateTask[];
  jira: "ok" | "failed" | "off";
  azure: "ok" | "failed" | "off";
}

/** What goes in the message for one task; every field can be edited before copying. */
export interface UpdateRow {
  id: string;
  ticket: string;
  details: string;
  status: string;
  progress: string;
  eta: string;
  /** Why the status was chosen, shown next to it */
  source: "pr" | "jira" | "todo";
}

/** 2026-12-04 → 04/12/2026 */
export function ddmmyyyy(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Starting values: a raised PR means Completed; otherwise the Jira status.
 * savedProgress is what the person last typed for this ticket, kept between days.
 */
export function defaultRow(task: UpdateTask, date: string, savedProgress?: string): UpdateRow {
  const doneOn = `Done – ${ddmmyyyy(date)}`;
  const due = task.dueDate ? ddmmyyyy(task.dueDate) : "";
  const base = { id: task.id, ticket: task.issueKey ?? "", details: task.details };

  if (task.prIds.length > 0) {
    return { ...base, status: "Completed", progress: "100", eta: doneOn, source: "pr" };
  }
  if (task.jiraStatus) {
    const finished = task.statusCategory === "done";
    return {
      ...base,
      status: task.jiraStatus,
      progress: finished ? "100" : task.statusCategory === "new" ? (savedProgress ?? "0") : (savedProgress ?? ""),
      eta: finished ? doneOn : due,
      source: "jira",
    };
  }
  // A plain to-do, or a ticket Jira couldn't load: go by the tick box.
  return {
    ...base,
    status: task.done ? "Completed" : "In Progress",
    progress: task.done ? "100" : (savedProgress ?? ""),
    eta: task.done ? doneOn : due,
    source: "todo",
  };
}

/** The message in the team's template, ready to paste. */
export function buildUpdateText(date: string, rows: UpdateRow[]): string {
  const blocks = rows.map((row, i) => {
    const progress = row.progress.trim();
    return [
      `Task ${i + 1}`,
      "",
      `* Ticket No: ${row.ticket.trim() || "-"}`,
      `* Task Details: ${row.details.trim()}`,
      `* Status: ${row.status.trim()}`,
      `* Progress (%): ${progress ? `${progress.replace(/%$/, "")}%` : ""}`,
      `* ETA: ${row.eta.trim()}`,
    ].join("\n");
  });
  return [`Daily Developer Update – ${ddmmyyyy(date)}`, "", blocks.join("\n\n")].join("\n");
}
