import { NextRequest, NextResponse } from "next/server";
import { getJiraAccess } from "@/lib/credentials";
import { todoOwner as owner } from "@/lib/todo-owner";
import { jiraSearch } from "@/lib/jira-resolve";
import {
  EARLIER_DAYS,
  MAX_TEXT,
  addDays,
  addItem,
  autoJiraOn,
  dayList,
  deleteItem,
  isDate,
  moveItems,
  setAutoJira,
  syncDueTickets,
  updateItem,
  type DueTicket,
} from "@/lib/todo-store";

export const runtime = "nodejs";

const ID_RE = /^[0-9a-f-]{36}$/i;
const KEY_IN_TEXT_RE = /\b([A-Z][A-Z0-9]+-\d+)\b/;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  return text || null;
}

/** Only today or nearby days: the page plans a week either side. */
function validDay(value: unknown): value is string {
  if (!isDate(value)) return false;
  const today = new Date().toISOString().slice(0, 10);
  return value >= addDays(today, -400) && value <= addDays(today, 400);
}

/** Open tickets assigned to you that are due in [from, to], cached briefly per person. */
const dueCache = new Map<string, { at: number; tickets: DueTicket[] }>();
const DUE_CACHE_MS = 2 * 60_000;

async function dueTickets(ownerId: string, from: string, to: string): Promise<DueTicket[] | null> {
  const cacheKey = `${ownerId}|${from}|${to}`;
  const hit = dueCache.get(cacheKey);
  if (hit && Date.now() - hit.at < DUE_CACHE_MS) return hit.tickets;

  const jira = await getJiraAccess();
  if (!jira) return null;
  try {
    const data = await jiraSearch(
      jira.api,
      jira.headers,
      `assignee = currentUser() AND statusCategory != Done AND duedate >= "${from}" AND duedate <= "${to}" ORDER BY duedate ASC, priority DESC`,
      ["summary", "duedate"],
      50,
    );
    const tickets = (data.issues ?? [])
      .filter((i) => isDate(i.fields.duedate))
      .map((i) => ({
        key: i.key,
        summary: cleanText(i.fields.summary) ?? i.key,
        url: `https://${jira.site}/browse/${i.key}`,
        dueDate: i.fields.duedate as string,
      }));
    if (dueCache.size > 500) dueCache.clear();
    dueCache.set(cacheKey, { at: Date.now(), tickets });
    return tickets;
  } catch (err) {
    console.warn("[todos] Couldn't check Jira due dates:", err);
    return null;
  }
}

export async function GET(request: NextRequest) {
  const me = await owner();
  if (!me) return fail("Sign in to see your list.", 401);
  const params = request.nextUrl.searchParams;
  const date = params.get("date");
  if (!validDay(date)) return fail("Pick a valid day.", 400);
  // The browser's own "today", since the server may be in another time zone.
  const today = params.get("today");

  // Tickets due on this day go on its list; today's list also picks up overdue ones.
  // Past days are left as they were.
  let jiraSync: "ok" | "failed" | "off" = "off";
  if (autoJiraOn(me.id) && validDay(today) && date >= today) {
    const from = date === today ? addDays(date, -EARLIER_DAYS) : date;
    const tickets = await dueTickets(me.id, from, date);
    jiraSync = tickets ? "ok" : "failed";
    if (tickets?.length) syncDueTickets(me.id, date, tickets);
  }
  return NextResponse.json({ ...dayList(me.id, date), jiraSync });
}

export async function POST(request: NextRequest) {
  const me = await owner();
  if (!me) return fail("Sign in to change your list.", 401);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const date = body?.date;
  if (!body || !validDay(date)) return fail("Pick a valid day.", 400);

  switch (body.action) {
    case "add": {
      const text = cleanText(body.text);
      if (!text) return fail("Write what you want to do.", 400);
      const key =
        (typeof body.issueKey === "string" && /^[A-Z][A-Z0-9]+-\d+$/i.test(body.issueKey) ? body.issueKey : null) ??
        text.match(KEY_IN_TEXT_RE)?.[1] ??
        null;
      const issueKey = key?.toUpperCase() ?? null;
      const issueUrl = issueKey && me.site ? `https://${me.site}/browse/${issueKey}` : null;
      if (!addItem(me.id, { text, date, issueKey, issueUrl })) {
        return fail("Your list is full. Tick off or remove some items first.", 400);
      }
      break;
    }
    case "update": {
      if (typeof body.id !== "string" || !ID_RE.test(body.id)) return fail("Unknown item.", 400);
      const patch: { text?: string; done?: boolean } = {};
      if (body.text !== undefined) {
        const text = cleanText(body.text);
        if (!text) return fail("An item can't be empty. Delete it instead.", 400);
        patch.text = text;
      }
      if (typeof body.done === "boolean") patch.done = body.done;
      if (!updateItem(me.id, body.id, patch)) return fail("That item no longer exists.", 404);
      break;
    }
    case "delete": {
      if (typeof body.id !== "string" || !ID_RE.test(body.id)) return fail("Unknown item.", 400);
      deleteItem(me.id, body.id);
      break;
    }
    case "move": {
      const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string" && ID_RE.test(id)) : [];
      if (ids.length === 0 || ids.length > 200) return fail("Nothing to move.", 400);
      moveItems(me.id, ids, date);
      break;
    }
    case "settings": {
      if (typeof body.autoJira !== "boolean") return fail("Unknown setting.", 400);
      setAutoJira(me.id, body.autoJira);
      break;
    }
    default:
      return fail("Unknown action.", 400);
  }

  return NextResponse.json(dayList(me.id, date));
}
