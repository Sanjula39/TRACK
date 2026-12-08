"use client";

import { KeyboardEvent, useEffect, useId, useState } from "react";
import type { JiraTask } from "@/lib/types";

/** Shared across pages for a couple of minutes so switching between Tickets and Post PR doesn't refetch. */
let cache: { at: number; tickets: JiraTask[] } | null = null;
let inflight: Promise<JiraTask[]> | null = null;
const CACHE_MS = 2 * 60 * 1000;
const SHOW = 8;

function loadMine(): Promise<JiraTask[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache.tickets);
  inflight ??= fetch("/api/jira/mine", { cache: "no-store" })
    .then(async (res) => {
      const data = (await res.json()) as { tickets?: JiraTask[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load your tickets.");
      cache = { at: Date.now(), tickets: data.tickets ?? [] };
      return cache.tickets;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

const STATUS_TONE: Record<JiraTask["statusCategory"], string> = {
  new: "bg-slate-100 text-slate-600",
  indeterminate: "bg-sky-100 text-sky-800",
  done: "bg-emerald-100 text-emerald-800",
  undefined: "bg-slate-100 text-slate-600",
};

function dueLabel(due: string | null): { text: string; late: boolean } | null {
  if (!due) return null;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const when = new Date(`${due}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  if (due < todayStr) return { text: `Overdue · ${when}`, late: true };
  if (due === todayStr) return { text: "Due today", late: true };
  return { text: `Due ${when}`, late: false };
}

/**
 * The ticket number box, with a dropdown of the signed-in person's open tickets.
 * Typing filters by ticket number or summary; picking one calls onPick with its key.
 * The dropdown is positioned against the nearest `relative` ancestor (the search form).
 */
export default function TicketKeyInput({
  value,
  onChange,
  onPick,
}: {
  value: string;
  onChange: (value: string) => void;
  onPick: (key: string) => void;
}) {
  const listId = useId();
  const [tickets, setTickets] = useState<JiraTask[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    let cancelled = false;
    loadMine()
      .then((list) => !cancelled && setTickets(list))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't load your tickets."));
    return () => {
      cancelled = true;
    };
  }, []);

  const query = value.trim().toLowerCase();
  const matches = (tickets ?? []).filter(
    (t) => !query || t.key.toLowerCase().includes(query) || t.summary.toLowerCase().includes(query),
  );
  // Once the box holds exactly one of your tickets, there's nothing left to suggest.
  const exact = matches.length === 1 && matches[0].key.toLowerCase() === query;
  const shown = exact ? [] : matches.slice(0, SHOW);
  const showPanel = open && (tickets === null ? !error : shown.length > 0 || (!query && tickets.length === 0));

  function pick(key: string) {
    onChange(key);
    setOpen(false);
    setActive(-1);
    onPick(key);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!shown.length) return;
      e.preventDefault();
      setOpen(true);
      // Cycle through -1 (the typed text) and each suggestion.
      const step = e.key === "ArrowDown" ? 1 : -1;
      const slots = shown.length + 1;
      setActive((i) => ((i + 1 + step + slots) % slots) - 1);
      return;
    }
    if (e.key === "Enter" && open && active >= 0 && shown[active]) {
      e.preventDefault();
      pick(shown[active].key);
    }
  }

  return (
    <>
      <input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="PROJ-1310, or pick one of yours"
        aria-label="Jira ticket number"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-base uppercase text-slate-900 outline-none placeholder:font-sans placeholder:normal-case placeholder:text-slate-400"
        suppressHydrationWarning
      />

      {showPanel && (
        <div className="animate-fade-in absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-xl shadow-slate-300/40">
          <p className="border-b border-slate-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {query ? "Your matching tickets" : "Assigned to you"}
            {tickets && matches.length > SHOW && !exact && (
              <span className="ml-1 font-normal normal-case tracking-normal text-slate-400">
                · {SHOW} of {matches.length}, type to narrow
              </span>
            )}
          </p>
          {tickets === null ? (
            <p className="px-4 py-3 text-sm text-slate-500">Loading your tickets…</p>
          ) : tickets.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-500">No open tickets are assigned to you.</p>
          ) : (
            <ul id={listId} role="listbox" className="max-h-80 overflow-y-auto py-1">
              {shown.map((t, i) => {
                const due = dueLabel(t.dueDate);
                return (
                  <li
                    key={t.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    // mousedown, not click: the input's blur would close the list first
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(t.key);
                    }}
                    onMouseEnter={() => setActive(i)}
                    className={`flex cursor-pointer items-start gap-3 px-4 py-2.5 ${i === active ? "bg-indigo-50" : ""}`}
                  >
                    <span className="w-24 shrink-0 pt-px font-mono text-sm font-bold text-indigo-700">{t.key}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-800">{t.summary}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={`rounded-full px-1.5 py-px font-semibold ${STATUS_TONE[t.statusCategory]}`}>
                          {t.status}
                        </span>
                        {due && <span className={due.late ? "font-medium text-rose-700" : "text-slate-500"}>{due.text}</span>}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
