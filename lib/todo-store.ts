import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Each person's daily to-do list, one file per person in data/todos/ (git-ignored).
 * In sign-in mode the owner is the Atlassian account; in single-user mode everyone
 * on this TRACK shares one list, like the rest of that mode.
 */

const TODO_DIR = path.join(process.env.TRACK_DATA_DIR?.trim() || path.join(process.cwd(), "data"), "todos");

export const MAX_TEXT = 300;
const MAX_ITEMS = 1000;
const MAX_DISMISSED = 500;
/** Finished items older than this are dropped to keep the file small. */
const KEEP_DONE_DAYS = 90;
/** How far back unfinished items are offered for carrying over. */
export const EARLIER_DAYS = 30;

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  /** The day it's planned for, YYYY-MM-DD in the person's own time zone */
  date: string;
  /** Linked Jira ticket */
  issueKey: string | null;
  issueUrl: string | null;
  /** Set when TRACK added it because the Jira ticket is due */
  auto?: { dueDate: string } | null;
  createdAt: string;
  doneAt: string | null;
}

interface TodoDoc {
  items: TodoItem[];
  /** "KEY@due-date" of auto-added items the person deleted, so they don't come back */
  dismissed: string[];
  /** Add Jira tickets on their due date (on unless switched off) */
  autoJira: boolean;
}

export interface DueTicket {
  key: string;
  summary: string;
  url: string;
  dueDate: string;
}

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const dueId = (key: string, dueDate: string) => `${key}@${dueDate}`;

function fileFor(owner: string): string {
  const name = createHash("sha256").update(owner).digest("hex").slice(0, 32);
  return path.join(TODO_DIR, `${name}.json`);
}

function read(owner: string): TodoDoc {
  try {
    const data = JSON.parse(readFileSync(fileFor(owner), "utf8")) as Partial<TodoDoc>;
    return {
      items: Array.isArray(data.items) ? data.items : [],
      dismissed: Array.isArray(data.dismissed) ? data.dismissed : [],
      autoJira: data.autoJira !== false,
    };
  } catch {
    return { items: [], dismissed: [], autoJira: true };
  }
}

function write(owner: string, doc: TodoDoc) {
  mkdirSync(TODO_DIR, { recursive: true });
  const cutoff = addDays(new Date().toISOString().slice(0, 10), -KEEP_DONE_DAYS);
  const kept: TodoDoc = {
    items: doc.items.filter((i) => !i.done || i.date >= cutoff).slice(-MAX_ITEMS),
    dismissed: doc.dismissed.slice(-MAX_DISMISSED),
    autoJira: doc.autoJira,
  };
  const file = fileFor(owner);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(kept, null, 2), { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, file);
}

/** Change the list with a pure function; reads and writes are synchronous, so changes can't interleave. */
function change(owner: string, fn: (doc: TodoDoc) => TodoDoc) {
  const before = read(owner);
  const after = fn(before);
  if (after !== before) write(owner, after);
}

const changeItems = (owner: string, fn: (items: TodoItem[]) => TodoItem[]) =>
  change(owner, (doc) => ({ ...doc, items: fn(doc.items) }));

export interface DayList {
  date: string;
  items: TodoItem[];
  /** Unfinished items from earlier days that can be moved to this day */
  earlier: TodoItem[];
  autoJira: boolean;
}

export function dayList(owner: string, date: string): DayList {
  const { items, autoJira } = read(owner);
  const from = addDays(date, -EARLIER_DAYS);
  return {
    date,
    items: items.filter((i) => i.date === date),
    earlier: items
      .filter((i) => !i.done && i.date < date && i.date >= from)
      .sort((a, b) => b.date.localeCompare(a.date)),
    autoJira,
  };
}

export function autoJiraOn(owner: string): boolean {
  return read(owner).autoJira;
}

export function setAutoJira(owner: string, on: boolean) {
  change(owner, (doc) => ({ ...doc, autoJira: on }));
}

function newItem(input: Omit<TodoItem, "id" | "done" | "createdAt" | "doneAt">): TodoItem {
  return { id: randomUUID(), done: false, createdAt: new Date().toISOString(), doneAt: null, ...input };
}

export function addItem(
  owner: string,
  input: { text: string; date: string; issueKey: string | null; issueUrl: string | null },
): TodoItem | null {
  if (read(owner).items.filter((i) => !i.done).length >= MAX_ITEMS) return null;
  const item = newItem({ ...input, auto: null });
  changeItems(owner, (items) => [...items, item]);
  return item;
}

/**
 * Put open Jira tickets that are due on `date` (and, for today, overdue ones) on that day's list.
 * - A ticket is added once per due date; deleting it, or adding the ticket yourself, stops that.
 * - An unfinished auto-added item from an earlier day follows you to today while its ticket is overdue.
 */
export function syncDueTickets(owner: string, date: string, tickets: DueTicket[]) {
  change(owner, (doc) => {
    const dismissed = new Set(doc.dismissed);
    let items = doc.items;
    for (const t of tickets) {
      const id = dueId(t.key, t.dueDate);
      if (dismissed.has(id)) continue;
      const existing = items.find((i) => i.auto && i.issueKey === t.key && i.auto.dueDate === t.dueDate);
      if (existing) {
        if (!existing.done && existing.date < date) {
          items = [...items.filter((i) => i !== existing), { ...existing, date }];
        }
        continue;
      }
      // Already planned by hand: an unfinished item for this ticket, or one on this day.
      if (items.some((i) => i.issueKey === t.key && (!i.done || i.date === date))) continue;
      items = [...items, newItem({ text: t.summary, date, issueKey: t.key, issueUrl: t.url, auto: { dueDate: t.dueDate } })];
    }
    return items === doc.items ? doc : { ...doc, items };
  });
}

export function updateItem(owner: string, id: string, patch: { text?: string; done?: boolean }): boolean {
  let found = false;
  changeItems(owner, (items) =>
    items.map((i) => {
      if (i.id !== id) return i;
      found = true;
      const done = patch.done ?? i.done;
      return {
        ...i,
        text: patch.text ?? i.text,
        done,
        doneAt: done ? (i.doneAt ?? new Date().toISOString()) : null,
      };
    }),
  );
  return found;
}

export function deleteItem(owner: string, id: string) {
  change(owner, (doc) => {
    const item = doc.items.find((i) => i.id === id);
    const dismissed =
      item?.auto && item.issueKey ? [...doc.dismissed, dueId(item.issueKey, item.auto.dueDate)] : doc.dismissed;
    return { ...doc, items: doc.items.filter((i) => i.id !== id), dismissed };
  });
}

/** Move unfinished items to another day (e.g. carry yesterday's leftovers to today). */
export function moveItems(owner: string, ids: string[], date: string) {
  const wanted = new Set(ids);
  changeItems(owner, (items) => {
    const moved = items.filter((i) => wanted.has(i.id) && !i.done).map((i) => ({ ...i, date }));
    // Moved items go to the end, so they show after what's already planned that day.
    return [...items.filter((i) => !(wanted.has(i.id) && !i.done)), ...moved];
  });
}
