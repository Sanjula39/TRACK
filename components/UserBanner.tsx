"use client";

import type { JiraUser, WorkloadStats } from "@/lib/types";

interface UserBannerProps {
  user: JiraUser;
  stats: WorkloadStats;
}

export default function UserBanner({ user, stats }: UserBannerProps) {
  const initials = user.displayName
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <section className="animate-fade-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-indigo-800 px-6 py-6 sm:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            {user.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatarUrl}
                alt={user.displayName}
                className="h-16 w-16 rounded-full border-2 border-white/30 object-cover shadow-lg"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/30 bg-indigo-500 text-lg font-bold text-white shadow-lg">
                {initials}
              </div>
            )}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">
                Team Member
              </p>
              <h2 className="text-2xl font-bold tracking-tight text-white">
                {user.displayName}
              </h2>
              {user.emailAddress && (
                <p className="mt-0.5 text-sm text-slate-300">{user.emailAddress}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <StatChip label="Total Active" value={stats.totalActive} tone="neutral" />
            <StatChip label="Overdue" value={stats.overdue} tone="danger" />
            <StatChip label="Due Today" value={stats.dueToday} tone="warn" />
          </div>
        </div>
      </div>
      <div className="border-t border-slate-100 bg-slate-50 px-6 py-3 sm:px-8">
        <p className="text-sm text-slate-500">
          Workload Overview · Active issues assigned in Jira
        </p>
      </div>
    </section>
  );
}

function StatChip({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "neutral" | "danger" | "warn";
}) {
  const valueColor =
    tone === "danger"
      ? "text-rose-300"
      : tone === "warn"
        ? "text-amber-300"
        : "text-white";

  return (
    <div className="min-w-[5.5rem] rounded-xl border border-white/10 bg-white/10 px-3 py-2.5 text-center backdrop-blur-sm">
      <p className={`text-2xl font-bold tabular-nums ${valueColor}`}>{value}</p>
      <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-300">
        {label}
      </p>
    </div>
  );
}
