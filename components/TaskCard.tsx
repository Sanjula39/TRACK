"use client";

import type { JiraTask } from "@/lib/types";

interface TaskCardProps {
  task: JiraTask;
  variant: "overdue" | "focus" | "upcoming";
}

const priorityStyles: Record<string, string> = {
  Highest: "bg-rose-100 text-rose-700",
  High: "bg-orange-100 text-orange-700",
  Medium: "bg-amber-100 text-amber-700",
  Low: "bg-sky-100 text-sky-700",
  Lowest: "bg-slate-100 text-slate-600",
};

export default function TaskCard({ task, variant }: TaskCardProps) {
  const accent =
    variant === "overdue"
      ? "border-l-rose-500"
      : variant === "focus"
        ? "border-l-amber-500"
        : "border-l-indigo-400";

  const dueLabel = formatDue(task.dueDate, variant);

  return (
    <a
      href={task.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`group block rounded-xl border border-slate-200 border-l-4 ${accent} bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-indigo-600 transition group-hover:text-indigo-500">
          {task.key}
        </span>
        {task.priority && (
          <span
            className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              priorityStyles[task.priority] ?? "bg-slate-100 text-slate-600"
            }`}
          >
            {task.priority}
          </span>
        )}
      </div>
      <p className="mt-2 text-sm font-medium leading-snug text-slate-800">
        {task.summary}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          {task.status}
        </span>
        {dueLabel && (
          <span
            className={`text-[11px] font-medium ${
              variant === "overdue"
                ? "text-rose-600"
                : variant === "focus"
                  ? "text-amber-700"
                  : "text-slate-500"
            }`}
          >
            {dueLabel}
          </span>
        )}
      </div>
    </a>
  );
}

function formatDue(
  dueDate: string | null,
  variant: TaskCardProps["variant"],
): string | null {
  if (!dueDate) return null;
  const [y, m, d] = dueDate.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const formatted = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  if (variant === "overdue") return `Overdue · ${formatted}`;
  return `Due ${formatted}`;
}
