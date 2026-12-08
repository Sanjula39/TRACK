"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DayList, TodoItem } from "@/lib/todo-store";
import type { JiraTask } from "@/lib/types";
import DailyUpdate from "@/components/DailyUpdate";

const MAX_TEXT = 300;

/** YYYY-MM-DD in this browser's own time zone, so "today" is your today. */
function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

function dayTitle(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === shiftDate(today, -1)) return "Yesterday";
  if (date === shiftDate(today, 1)) return "Tomorrow";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long" });
}

function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

const Icon = ({ d, className = "h-4 w-4" }: { d: string; className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);

const ICONS = {
  check: "M5 13l4 4L19 7",
  left: "M15 19l-7-7 7-7",
  right: "M9 5l7 7-7 7",
  trash: "M19 7l-.87 12.14A2 2 0 0116.14 21H7.86a2 2 0 01-1.99-1.86L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3M4 7h16",
  plus: "M12 4v16m8-8H4",
  arrow: "M13 7l5 5m0 0l-5 5m5-5H6",
};

export default function TodayBoard() {
  const [today, setToday] = useState(() => localDate());
  const [date, setDate] = useState(today);
  const [list, setList] = useState<DayList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [tickets, setTickets] = useState<JiraTask[] | null>(null);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  /** Bumped to fetch the list again, e.g. after switching auto-add on */
  const [reloads, setReloads] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Roll over to the new day if the page stays open past midnight.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = localDate();
      if (now === today) return;
      setDate((d) => (d === today ? now : d));
      setToday(now);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [today]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/todos?date=${date}&today=${today}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as DayList & { error?: string; jiraSync?: string };
        if (cancelled) return;
        if (!res.ok) throw new Error(data.error ?? "Couldn't load your list.");
        setList(data);
        setSyncFailed(data.jiraSync === "failed");
        setError(null);
      })
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't load your list."));
    return () => {
      cancelled = true;
    };
  }, [date, today, reloads]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/todos/jira", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as { tickets: JiraTask[]; error?: string };
        if (cancelled) return;
        setTickets(data.tickets ?? []);
        setTicketsError(res.ok ? null : (data.error ?? "Couldn't load your Jira tickets."));
      })
      .catch(() => !cancelled && setTicketsError("Couldn't load your Jira tickets."));
    return () => {
      cancelled = true;
    };
  }, []);

  /** Every change returns the day's fresh list. */
  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      try {
        const res = await fetch("/api/todos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date, ...body }),
        });
        const data = (await res.json()) as DayList & { error?: string };
        if (!res.ok) throw new Error(data.error ?? "That didn't save. Try again.");
        setList(data);
        setError(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "That didn't save. Try again.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [date],
  );

  const items = list?.date === date ? list.items : [];
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done).sort((a, b) => (a.doneAt ?? "").localeCompare(b.doneAt ?? ""));
  const earlier = date === today && list?.date === date ? list.earlier : [];
  const plannedKeys = new Set(items.map((i) => i.issueKey).filter(Boolean));
  const pct = items.length ? Math.round((done.length / items.length) * 100) : 0;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    if (await send({ action: "add", text })) {
      setText("");
      inputRef.current?.focus();
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            {dayTitle(date, today)}
          </h1>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">{longDate(date)}</p>
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setDate((d) => shiftDate(d, -1))}
            className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Previous day"
          >
            <Icon d={ICONS.left} />
          </button>
          <button
            type="button"
            onClick={() => setDate(today)}
            disabled={date === today}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:text-indigo-700"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setDate((d) => shiftDate(d, 1))}
            className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Next day"
          >
            <Icon d={ICONS.right} />
          </button>
        </div>
      </section>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-slate-900">
                {items.length === 0 ? "Nothing planned yet" : `${done.length} of ${items.length} done`}
              </span>
              {items.length > 0 && <span className="text-slate-500">{pct}%</span>}
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress"
            >
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>

            <form onSubmit={add} className="mt-5 flex gap-2">
              <label htmlFor="todo-new" className="sr-only">
                New item
              </label>
              <input
                id="todo-new"
                ref={inputRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={MAX_TEXT}
                placeholder={date === today ? "What do you want to get done today?" : "Add something for this day"}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
              <button
                type="submit"
                disabled={busy || !text.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                <Icon d={ICONS.plus} />
                Add
              </button>
            </form>
            <p className="mt-2 text-xs text-slate-500">Mention a ticket key like PROJ-105 to link it.</p>

            {error && (
              <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {error}
              </p>
            )}

            {!list && !error ? (
              <p className="mt-6 text-sm text-slate-500">Loading…</p>
            ) : (
              <ul className="mt-5 divide-y divide-slate-100">
                {[...open, ...done].map((item) => (
                  <TodoRow
                    key={item.id}
                    item={item}
                    busy={busy}
                    onToggle={() => void send({ action: "update", id: item.id, done: !item.done })}
                    onRename={(t) => send({ action: "update", id: item.id, text: t })}
                    onDelete={() => void send({ action: "delete", id: item.id })}
                  />
                ))}
              </ul>
            )}
            {list && items.length === 0 && (
              <p className="mt-2 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                {date === today
                  ? "Add your first item above, or pick from your Jira tickets."
                  : "Nothing planned for this day."}
              </p>
            )}
          </div>

          {earlier.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-amber-900">Unfinished from earlier ({earlier.length})</h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send({ action: "move", ids: earlier.map((i) => i.id) })}
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-sm ring-1 ring-amber-200 transition hover:bg-amber-100 disabled:opacity-50"
                >
                  Move all to today
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {earlier.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm shadow-sm">
                    <span className="w-24 shrink-0 text-xs text-slate-500">{shortDate(item.date)}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-800">
                      {item.issueKey && <IssueChip item={item} />}
                      {item.text}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void send({ action: "move", ids: [item.id] })}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50"
                    >
                      Today <Icon d={ICONS.arrow} className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void send({ action: "delete", id: item.id })}
                      className="shrink-0 rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                      aria-label={`Delete "${item.text}"`}
                    >
                      <Icon d={ICONS.trash} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {list && (
            <DailyUpdate
              date={date}
              signature={list.items.map((i) => `${i.id}:${i.done ? 1 : 0}:${i.issueKey ?? ""}`).join(",")}
            />
          )}
        </section>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">My open Jira tickets</h2>
          <p className="mt-0.5 text-xs text-slate-500">Add one to this day&apos;s list.</p>

          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3">
            <input
              type="checkbox"
              checked={list?.autoJira ?? true}
              disabled={busy || !list}
              onChange={async (e) => {
                const on = e.target.checked;
                if ((await send({ action: "settings", autoJira: on })) && on) setReloads((n) => n + 1);
              }}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-xs leading-relaxed text-slate-600">
              <span className="block font-semibold text-slate-900">Add tickets on their due date</span>
              Open tickets due that day are added for you, and overdue ones stay on today&apos;s list until done.
              Delete one to stop it coming back.
            </span>
          </label>
          {syncFailed && (
            <p className="mt-2 text-xs text-amber-700">Couldn&apos;t check Jira due dates just now. Your list is still saved.</p>
          )}
          {ticketsError ? (
            <p className="mt-4 text-sm text-slate-500">{ticketsError}</p>
          ) : !tickets ? (
            <p className="mt-4 text-sm text-slate-500">Loading…</p>
          ) : tickets.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No open tickets assigned to you.</p>
          ) : (
            <ul className="mt-3 max-h-[32rem] space-y-1 overflow-y-auto pr-1">
              {tickets.map((t) => {
                const added = plannedKeys.has(t.key);
                return (
                  <li key={t.key} className="flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <a
                        href={t.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-indigo-700 hover:underline"
                      >
                        {t.key}
                      </a>
                      <span className="ml-2 text-[11px] text-slate-500">
                        {t.status}
                        {t.dueDate && ` · due ${shortDate(t.dueDate)}`}
                      </span>
                      <p className="line-clamp-2 text-sm text-slate-800">{t.summary}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || added}
                      onClick={() => void send({ action: "add", text: t.summary, issueKey: t.key })}
                      className="mt-0.5 shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-50 disabled:text-slate-400 disabled:ring-slate-200 disabled:hover:bg-transparent"
                      aria-label={added ? `${t.key} is on the list` : `Add ${t.key} to the list`}
                    >
                      {added ? "Added" : "Add"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </main>
  );
}

function IssueChip({ item }: { item: TodoItem }) {
  if (!item.issueKey) return null;
  return item.issueUrl ? (
    <a
      href={item.issueUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="mr-2 rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-semibold text-indigo-700 hover:underline"
    >
      {item.issueKey}
    </a>
  ) : (
    <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">{item.issueKey}</span>
  );
}

/** Shown on items TRACK added because the Jira ticket is due. */
function DueBadge({ item }: { item: TodoItem }) {
  if (!item.auto || item.done) return null;
  const overdue = item.auto.dueDate < item.date;
  return (
    <span
      className={`ml-2 inline-block rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold ${
        overdue ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"
      }`}
      title="Added from Jira because the ticket is due"
    >
      {overdue ? `Overdue · was due ${shortDate(item.auto.dueDate)}` : "Due"}
    </span>
  );
}

function TodoRow({
  item,
  busy,
  onToggle,
  onRename,
  onDelete,
}: {
  item: TodoItem;
  busy: boolean;
  onToggle: () => void;
  onRename: (text: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);

  async function save() {
    const next = draft.trim();
    if (!next || next === item.text) {
      setEditing(false);
      setDraft(item.text);
      return;
    }
    if (await onRename(next)) setEditing(false);
  }

  return (
    <li className="group flex items-center gap-3 py-2.5">
      <button
        type="button"
        onClick={onToggle}
        disabled={busy}
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.done ? `Mark "${item.text}" as not done` : `Mark "${item.text}" as done`}
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
          item.done
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-slate-300 text-transparent hover:border-emerald-500 hover:text-emerald-500"
        }`}
      >
        <Icon d={ICONS.check} className="h-3 w-3" />
      </button>

      {editing ? (
        <input
          autoFocus
          value={draft}
          maxLength={MAX_TEXT}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") {
              setDraft(item.text);
              setEditing(false);
            }
          }}
          aria-label="Edit item"
          className="min-w-0 flex-1 rounded-md border border-indigo-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200"
        />
      ) : (
        <p
          className={`min-w-0 flex-1 cursor-text text-sm ${item.done ? "text-slate-400 line-through" : "text-slate-800"}`}
          onDoubleClick={() => {
            setDraft(item.text);
            setEditing(true);
          }}
          title="Double-click to edit"
        >
          <IssueChip item={item} />
          {item.text}
          <DueBadge item={item} />
        </p>
      )}

      <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(item.text);
              setEditing(true);
            }}
            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            Edit
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          disabled={busy}
          className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
          aria-label={`Delete "${item.text}"`}
        >
          <Icon d={ICONS.trash} />
        </button>
      </div>
    </li>
  );
}
