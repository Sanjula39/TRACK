"use client";

import type { CategorizedTasks, JiraTask } from "@/lib/types";
import TaskCard from "./TaskCard";

interface TaskColumnsProps {
  tasks: CategorizedTasks;
}

const columns: Array<{
  key: keyof CategorizedTasks;
  title: string;
  subtitle: string;
  variant: "overdue" | "focus" | "upcoming";
  headerClass: string;
  empty: string;
}> = [
  {
    key: "overdue",
    title: "🚨 Overdue / Blocking",
    subtitle: "Past due — needs attention",
    variant: "overdue",
    headerClass: "from-rose-50 to-white border-rose-100",
    empty: "No overdue tasks. Nice work.",
  },
  {
    key: "currentFocus",
    title: "🔥 Current Focus",
    subtitle: "In progress or due today",
    variant: "focus",
    headerClass: "from-amber-50 to-white border-amber-100",
    empty: "Nothing in focus right now.",
  },
  {
    key: "upcoming",
    title: "📋 Upcoming Tasks",
    subtitle: "Queued for later",
    variant: "upcoming",
    headerClass: "from-indigo-50 to-white border-indigo-100",
    empty: "No upcoming tasks.",
  },
];

export default function TaskColumns({ tasks }: TaskColumnsProps) {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {columns.map((col, index) => {
        const items: JiraTask[] = tasks[col.key];
        return (
          <section
            key={col.key}
            className="animate-fade-in flex flex-col rounded-2xl border border-slate-200 bg-slate-50/80 shadow-sm"
            style={{ animationDelay: `${index * 80}ms` }}
          >
            <header
              className={`rounded-t-2xl border-b bg-gradient-to-b px-4 py-4 ${col.headerClass}`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">{col.title}</h3>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold tabular-nums text-slate-700 shadow-sm ring-1 ring-slate-200">
                  {items.length}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">{col.subtitle}</p>
            </header>
            <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
              {items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-400">
                  {col.empty}
                </p>
              ) : (
                items.map((task) => (
                  <TaskCard key={task.id} task={task} variant={col.variant} />
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
