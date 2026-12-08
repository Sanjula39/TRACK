"use client";

import { useState } from "react";
import TaskColumns from "@/components/TaskColumns";
import StandupPanel from "@/components/StandupPanel";
import type { TasksApiSuccess } from "@/lib/types";
import type { StandupSuccessResponse } from "@/lib/standup-types";

type TabId = "standup" | "workload";

interface ResultsTabsProps {
  workload: TasksApiSuccess;
  standup: StandupSuccessResponse | null;
  loadingStandup: boolean;
  standupError: string | null;
  onCopy: () => void;
  copied: boolean;
}

export default function ResultsTabs({
  workload,
  standup,
  loadingStandup,
  standupError,
  onCopy,
  copied,
}: ResultsTabsProps) {
  const [tab, setTab] = useState<TabId>("standup");

  const tabs: Array<{ id: TabId; label: string; hint: string }> = [
    {
      id: "standup",
      label: "Daily Standup",
      hint: "Yesterday · Today · Tickets",
    },
    {
      id: "workload",
      label: "Workload Board",
      hint: "Overdue · Focus · Upcoming",
    },
  ];

  return (
    <div className="animate-fade-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div
        role="tablist"
        aria-label="Standup and workload"
        className="flex border-b border-slate-200 bg-slate-50/80"
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          const showDot =
            t.id === "standup" && (loadingStandup || Boolean(standup));

          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              id={`tab-${t.id}`}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`relative flex flex-1 flex-col items-center gap-0.5 px-4 py-3.5 text-center transition sm:items-start sm:px-6 ${
                active
                  ? "bg-white text-indigo-700"
                  : "text-slate-500 hover:bg-white/60 hover:text-slate-800"
              }`}
            >
              <span className="flex items-center gap-2 text-sm font-bold">
                {t.label}
                {t.id === "standup" && loadingStandup && (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
                )}
                {showDot && !loadingStandup && standup && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                )}
              </span>
              <span className="hidden text-[11px] font-medium sm:block">
                {t.hint}
              </span>
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-indigo-600" />
              )}
            </button>
          );
        })}
      </div>

      <div className="p-5 sm:p-6">
        <div
          role="tabpanel"
          id="panel-standup"
          aria-labelledby="tab-standup"
          hidden={tab !== "standup"}
          className={tab === "standup" ? "block" : "hidden"}
        >
          {loadingStandup && (
            <div className="flex flex-col items-center gap-3 py-14">
              <span className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
              <p className="text-sm font-medium text-slate-600">
                Generating standup for{" "}
                <span className="font-semibold text-slate-900">
                  {workload.user.displayName}
                </span>
                …
              </p>
            </div>
          )}

          {!loadingStandup && standupError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <p className="font-semibold">Standup unavailable</p>
              <p className="mt-1 text-amber-800">{standupError}</p>
              <p className="mt-1 text-amber-700/80">
                Switch to the Workload Board tab — tasks still loaded.
              </p>
            </div>
          )}

          {!loadingStandup && standup && (
            <StandupPanel result={standup} onCopy={onCopy} copied={copied} />
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-workload"
          aria-labelledby="tab-workload"
          hidden={tab !== "workload"}
          className={tab === "workload" ? "block" : "hidden"}
        >
          <div className="mb-5">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Workload board
            </h3>
            <p className="text-sm text-slate-500">
              Overdue · current focus · upcoming for{" "}
              {workload.user.displayName}
            </p>
          </div>
          <TaskColumns tasks={workload.tasks} />
        </div>
      </div>
    </div>
  );
}
