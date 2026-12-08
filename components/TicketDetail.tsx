"use client";

import type { IssueDetail } from "@/lib/issue-types";
import AzureDevCard from "@/components/AzureDevCard";

interface TicketDetailProps {
  issue: IssueDetail;
  onViewAssigneeWorkload?: (name: string) => void;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function TicketDetail({
  issue,
  onViewAssigneeWorkload,
}: TicketDetailProps) {
  const initials = issue.assignee.displayName
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="animate-fade-in space-y-5">
      {/* Hero card */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-indigo-800 px-5 py-6 sm:px-7">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={issue.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-sm font-bold text-indigo-200 transition hover:text-white"
            >
              {issue.key}
            </a>
            <StatusPill status={issue.status} />
            {issue.issueType && <MetaChip label={issue.issueType} />}
            {issue.priority && <MetaChip label={issue.priority} />}
          </div>
          <h2 className="mt-3 text-xl font-bold leading-snug tracking-tight text-white sm:text-2xl">
            {issue.summary}
          </h2>
        </div>

        <div className="grid gap-4 border-t border-slate-100 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
          <PersonCell
            label="Assignee"
            name={issue.assignee.displayName}
            avatarUrl={issue.assignee.avatarUrl}
            initials={initials}
            sub={issue.assignee.emailAddress}
          />
          <PersonCell
            label="Reporter"
            name={issue.reporter?.displayName ?? "—"}
            avatarUrl={issue.reporter?.avatarUrl ?? null}
            initials={
              issue.reporter?.displayName
                ?.split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")
                .toUpperCase() ?? "?"
            }
          />
          <InfoCell label="Due date" value={issue.dueDate ?? "Not set"} />
          <InfoCell label="Status category" value={issue.statusCategory} />
          <InfoCell label="Created" value={formatWhen(issue.created)} />
          <InfoCell label="Updated" value={formatWhen(issue.updated)} />
          <InfoCell
            label="Labels"
            value={
              issue.labels.length > 0 ? issue.labels.join(", ") : "None"
            }
          />
          <div className="flex items-end">
            <a
              href={issue.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-indigo-700 transition hover:border-indigo-200 hover:bg-indigo-50"
            >
              Open in Jira
            </a>
          </div>
        </div>

        {issue.assignee.displayName !== "Unassigned" &&
          onViewAssigneeWorkload && (
            <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 sm:px-6">
              <button
                type="button"
                onClick={() =>
                  onViewAssigneeWorkload(issue.assignee.displayName)
                }
                className="text-sm font-semibold text-indigo-700 transition hover:text-indigo-500"
              >
                View {issue.assignee.displayName}&apos;s full standup &amp;
                workload →
              </button>
            </div>
          )}
      </section>

      <AzureDevCard issueKey={issue.key} />

      {/* Description */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-sm font-bold text-slate-900">Description</h3>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
          {issue.description}
        </p>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Status history */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h3 className="text-sm font-bold text-slate-900">
            Recent status changes
          </h3>
          {issue.recentStatusChanges.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">No status history.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {issue.recentStatusChanges.map((c, i) => (
                <li
                  key={`${c.when}-${i}`}
                  className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-sm"
                >
                  <p className="font-medium text-slate-800">
                    {c.from} → {c.to}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {c.author} · {formatWhen(c.when)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Comments */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h3 className="text-sm font-bold text-slate-900">Latest comments</h3>
          {issue.comments.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">No comments.</p>
          ) : (
            <ul className="mt-3 max-h-80 space-y-3 overflow-y-auto pr-1">
              {issue.comments.map((c, i) => (
                <li
                  key={`${c.created}-${i}`}
                  className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                >
                  <p className="text-xs font-semibold text-slate-600">
                    {c.author} · {formatWhen(c.created)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-snug text-slate-800">
                    {c.body}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const tone = /done|closed|resolved|live|deployed/i.test(status)
    ? "bg-emerald-400/20 text-emerald-100 ring-emerald-400/30"
    : /progress|review|qa/i.test(status)
      ? "bg-amber-400/20 text-amber-100 ring-amber-400/30"
      : "bg-sky-400/20 text-sky-100 ring-sky-400/30";

  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${tone}`}
    >
      {status}
    </span>
  );
}

function MetaChip({ label }: { label: string }) {
  return (
    <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium text-slate-200">
      {label}
    </span>
  );
}

function InfoCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-sm font-medium text-slate-800">{value}</p>
    </div>
  );
}

function PersonCell({
  label,
  name,
  avatarUrl,
  initials,
  sub,
}: {
  label: string;
  name: string;
  avatarUrl: string | null;
  initials: string;
  sub?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt={name}
          className="h-10 w-10 rounded-full border border-slate-200 object-cover"
        />
      ) : (
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
          {initials || "?"}
        </div>
      )}
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {label}
        </p>
        <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
        {sub && <p className="truncate text-xs text-slate-500">{sub}</p>}
      </div>
    </div>
  );
}
