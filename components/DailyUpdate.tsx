"use client";

import { useEffect, useState } from "react";
import {
  buildUpdateText,
  defaultRow,
  ddmmyyyy,
  type UpdateResponse,
  type UpdateRow,
} from "@/lib/daily-update";

const PROGRESS_KEY = "track.update.progress";
const STATUSES = ["Completed", "In Progress", "To Do", "On Hold", "In Review"];

/** Last progress typed per ticket, so an ongoing task starts where it was yesterday. */
function readProgress(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "{}") as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

function saveProgress(ticket: string, value: string) {
  if (!ticket) return;
  try {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ ...readProgress(), [ticket]: value }),
    );
  } catch {
    // Private window or blocked storage: it just won't be remembered.
  }
}

const HIDDEN_KEY = "track.update.hidden";

/** To-do items left out of each day's update, by day (last 60 days kept). */
function readHidden(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "{}") as Record<
      string,
      string[]
    >;
  } catch {
    return {};
  }
}

function saveHidden(date: string, ids: string[]) {
  try {
    const all = { ...readHidden(), [date]: ids };
    if (ids.length === 0) delete all[date];
    const kept = Object.fromEntries(
      Object.entries(all)
        .sort(([a], [b]) => b.localeCompare(a))
        .slice(0, 60),
    );
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(kept));
  } catch {
    // Blocked storage: it stays removed until the page reloads.
  }
}

const SOURCE: Record<UpdateRow["source"], { text: string; tone: string }> = {
  pr: { text: "PR raised", tone: "bg-emerald-100 text-emerald-800" },
  jira: { text: "From Jira", tone: "bg-slate-100 text-slate-600" },
  todo: { text: "From your list", tone: "bg-slate-100 text-slate-600" },
};

/**
 * The "Daily Developer Update" for one day's list, in the team's template.
 * `signature` changes whenever the list does, so the update follows it.
 */
export default function DailyUpdate({
  date,
  signature,
}: {
  date: string;
  signature: string;
}) {
  const [data, setData] = useState<UpdateResponse | null>(null);
  const [rows, setRows] = useState<UpdateRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** To-do items removed from this update */
  const [hidden, setHidden] = useState<string[]>([]);
  const [reloads, setReloads] = useState(0);
  /** Which request the shown rows belong to; anything else means a check is in flight. */
  const requestKey = `${date}|${signature}|${reloads}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/todos/update?date=${date}`, { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json()) as UpdateResponse & { error?: string };
        if (cancelled) return;
        if (!res.ok)
          throw new Error(body.error ?? "Couldn't build the update.");
        const saved = readProgress();
        setData(body);
        setHidden(readHidden()[date] ?? []);
        setRows(
          body.tasks.map((t) =>
            defaultRow(t, date, t.issueKey ? saved[t.issueKey] : undefined),
          ),
        );
        setError(null);
      })
      .catch(
        (err: unknown) =>
          !cancelled &&
          setError(
            err instanceof Error ? err.message : "Couldn't build the update.",
          ),
      )
      .finally(() => !cancelled && setLoadedKey(requestKey));
    return () => {
      cancelled = true;
    };
  }, [date, requestKey]);

  function edit(id: string, field: keyof UpdateRow, value: string) {
    setRows((list) =>
      list.map((r) => (r.id === id ? { ...r, [field]: value } : r)),
    );
    if (field === "progress") {
      const row = rows.find((r) => r.id === id);
      if (row) saveProgress(row.ticket, value);
    }
  }

  function setRemoved(id: string, removed: boolean) {
    const next = removed
      ? [...new Set([...hidden, id])]
      : hidden.filter((h) => h !== id);
    setHidden(next);
    saveHidden(date, next);
  }

  const shown = rows.filter((r) => !hidden.includes(r.id));
  const removed = rows.filter((r) => hidden.includes(r.id));
  const text = buildUpdateText(date, shown);
  const missing = shown.filter(
    (r) => !r.progress.trim() || !r.eta.trim(),
  ).length;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the text below and copy it yourself.");
    }
  }

  const input =
    "w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-900 outline-none transition focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Daily update for your manager
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Built from this day&apos;s list. A ticket with a PR raised is
            Completed; the rest take their Jira status. Change anything before
            copying.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setReloads((n) => n + 1)}
            disabled={loading}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? "Checking…" : "Refresh"}
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            disabled={shown.length === 0}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {copied ? "Copied ✓" : "Copy update"}
          </button>
        </div>
      </div>

      {data && (data.jira !== "ok" || data.azure !== "ok") && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {data.jira === "failed" &&
            "Couldn't read Jira statuses, so tickets go by your tick boxes. "}
          {data.azure === "off" &&
            "Azure DevOps isn't connected, so raised PRs can't be checked. "}
          {data.azure === "failed" && "Couldn't check Azure DevOps for PRs. "}
        </p>
      )}
      {error && (
        <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </p>
      )}

      {!loading && rows.length === 0 && !error && (
        <p className="mt-4 text-sm text-slate-500">
          Add items to this day&apos;s list and they&apos;ll appear here.
        </p>
      )}

      {rows.length > 0 && (
        <>
          <ol className="mt-4 space-y-3">
            {shown.map((row, i) => {
              const task = data?.tasks.find((t) => t.id === row.id);
              return (
                <li
                  key={row.id}
                  className="rounded-xl border border-slate-200 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-500">
                      Task {i + 1}
                    </span>
                    {task?.url && row.ticket ? (
                      <a
                        href={task.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono font-bold text-indigo-700 hover:underline"
                      >
                        {row.ticket}
                      </a>
                    ) : (
                      <span className="font-mono text-slate-400">
                        {row.ticket || "No ticket"}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${SOURCE[row.source].tone}`}
                    >
                      {SOURCE[row.source].text}
                      {row.source === "pr" && task
                        ? ` · ${task.prIds.map((id) => `!${id}`).join(", ")}`
                        : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRemoved(row.id, true)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-700"
                      aria-label={`Remove ${row.ticket || row.details} from the update`}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="h-3.5 w-3.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        aria-hidden
                      >
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                      Remove
                    </button>
                  </div>
                  <label className="mt-2 block text-[11px] font-medium text-slate-500">
                    Task details
                    <input
                      className={`${input} mt-0.5`}
                      value={row.details}
                      onChange={(e) => edit(row.id, "details", e.target.value)}
                    />
                  </label>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_7rem_1fr]">
                    <label className="block text-[11px] font-medium text-slate-500">
                      Status
                      <input
                        className={`${input} mt-0.5`}
                        list="daily-update-statuses"
                        value={row.status}
                        onChange={(e) => edit(row.id, "status", e.target.value)}
                      />
                    </label>
                    <label className="block text-[11px] font-medium text-slate-500">
                      Progress (%)
                      <input
                        className={`${input} mt-0.5 ${row.progress.trim() ? "" : "border-amber-300 bg-amber-50"}`}
                        inputMode="numeric"
                        placeholder="Fill in"
                        value={row.progress}
                        onChange={(e) =>
                          edit(
                            row.id,
                            "progress",
                            e.target.value.replace(/[^\d]/g, "").slice(0, 3),
                          )
                        }
                      />
                    </label>
                    <label className="block text-[11px] font-medium text-slate-500">
                      ETA
                      <input
                        className={`${input} mt-0.5 ${row.eta.trim() ? "" : "border-amber-300 bg-amber-50"}`}
                        placeholder={`e.g. ${ddmmyyyy(date)}`}
                        value={row.eta}
                        onChange={(e) => edit(row.id, "eta", e.target.value)}
                      />
                    </label>
                  </div>
                </li>
              );
            })}
          </ol>
          <datalist id="daily-update-statuses">
            {STATUSES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>

          {shown.length === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
              Every task is removed from this update.
            </p>
          )}

          {removed.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Not in the update:</span>
              {removed.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => setRemoved(row.id, false)}
                  title="Put it back in the update"
                  className="inline-flex max-w-[16rem] items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600 transition hover:bg-indigo-50 hover:text-indigo-700"
                >
                  <span className="truncate">{row.ticket || row.details}</span>
                  <span aria-hidden>↺</span>
                  <span className="sr-only">put back</span>
                </button>
              ))}
            </div>
          )}

          {missing > 0 && (
            <p className="mt-3 text-xs text-amber-800">
              {missing === 1 ? "1 task is" : `${missing} tasks are`} missing a
              progress or ETA (highlighted).
            </p>
          )}

          {shown.length > 0 && (
            <>
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Preview
              </p>
              <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-sans text-sm text-slate-800 ring-1 ring-slate-200">
                {text}
              </pre>
            </>
          )}
        </>
      )}
    </section>
  );
}
