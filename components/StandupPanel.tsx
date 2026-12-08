"use client";

import type { StandupSuccessResponse } from "@/lib/standup-types";

interface StandupPanelProps {
  result: StandupSuccessResponse;
  onCopy: () => void;
  copied: boolean;
}

export default function StandupPanel({
  result,
  onCopy,
  copied,
}: StandupPanelProps) {
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900">
            Daily Developer Update
          </h3>
          <p className="text-sm text-slate-500">
            Manager format · tasks · progress · ETA · blockers
          </p>
        </div>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          {copied ? "Copied!" : "Copy daily update"}
        </button>
      </div>

      <div className="animate-fade-in rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-white p-5 shadow-sm sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Meeting summary
        </p>
        <p className="mt-2 text-base leading-relaxed text-slate-800">
          {result.aiSummary}
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <StandupCard title="Yesterday" accent="amber" items={result.yesterday} />
        <StandupCard title="Today" accent="indigo" items={result.today} />
        <BlockersCard blockers={result.blockers} />
      </div>

      {result.ticketSummaries?.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Ticket summaries
              </h4>
              <p className="text-xs text-slate-500">
                Short blurb for each ticket in this standup
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
              {result.ticketSummaries.length}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {result.ticketSummaries.map((t) => (
              <a
                key={t.key}
                href={t.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-indigo-600 group-hover:text-indigo-500">
                    {t.key}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {t.status}
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  {t.summary}
                </p>
                <p className="mt-1.5 text-sm leading-snug text-slate-600">
                  {t.blurb}
                </p>
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="animate-fade-in rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Daily update preview
          </p>
          <button
            type="button"
            onClick={onCopy}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700"
          >
            {copied ? "Copied!" : "Copy daily update"}
          </button>
        </div>
        <pre className="whitespace-pre-wrap rounded-xl bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
          {result.slackText}
        </pre>
      </div>
    </section>
  );
}

function StandupCard({
  title,
  accent,
  items,
}: {
  title: string;
  accent: "amber" | "indigo";
  items: string[];
}) {
  const header =
    accent === "amber"
      ? "from-amber-50 to-white border-amber-100 text-amber-900"
      : "from-indigo-50 to-white border-indigo-100 text-indigo-900";

  return (
    <section className="animate-fade-in flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header
        className={`rounded-t-2xl border-b bg-gradient-to-b px-4 py-3 ${header}`}
      >
        <h3 className="text-sm font-bold">{title}</h3>
      </header>
      <ul className="flex flex-1 flex-col gap-2.5 p-4">
        {items.length === 0 ? (
          <li className="text-sm text-slate-400">No items</li>
        ) : (
          items.map((item, i) => (
            <li
              key={`${title}-${i}`}
              className="flex gap-2 text-sm leading-snug text-slate-700"
            >
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
              <span>{item}</span>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}

function BlockersCard({ blockers }: { blockers: string }) {
  const none = /^none$/i.test(blockers.trim());
  return (
    <section className="animate-fade-in flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="rounded-t-2xl border-b border-rose-100 bg-gradient-to-b from-rose-50 to-white px-4 py-3">
        <h3 className="text-sm font-bold text-rose-900">Blockers</h3>
      </header>
      <div className="flex flex-1 p-4">
        <p
          className={`text-sm leading-snug ${
            none ? "font-medium text-emerald-700" : "text-rose-800"
          }`}
        >
          {blockers}
        </p>
      </div>
    </section>
  );
}
