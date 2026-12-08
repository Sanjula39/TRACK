import { NextRequest, NextResponse } from "next/server";
import {
  buildJiraAdf,
  buildTeamsPayload,
  defaultJiraIntro,
  defaultTeamsText,
  EMAIL_RE,
  MAX_INTRO,
  sameName,
  teamsText,
  type ApprovalPerson,
  type ApprovalRequest,
} from "@/lib/approval";
import { getJiraAccess, getTeamsFlowUrl, signInEnabled } from "@/lib/credentials";
import { ISSUE_KEY_RE } from "@/lib/issue-key";

export const runtime = "nodejs";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const ACCOUNT_ID_RE = /^[A-Za-z0-9:_-]{6,128}$/;

interface JiraUserRaw {
  accountId?: string;
  displayName?: string;
  accountType?: string;
}

interface JiraCommentRaw {
  id?: string;
  created?: string;
  body?: unknown;
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/** Posting acts as your Jira account, so only accept requests made on this PC. */
function isLocalRequest(request: NextRequest): boolean {
  const host = request.headers.get("host")?.replace(/:\d+$/, "") ?? "";
  return LOCAL_HOSTS.has(host);
}

function isTicketUrl(value: string, issueKey: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname.endsWith(".atlassian.net") &&
      url.pathname.toUpperCase() === `/BROWSE/${issueKey.toUpperCase()}`
    );
  } catch {
    return false;
  }
}

function parseRequest(raw: unknown): ApprovalRequest | null {
  const r = raw as Partial<ApprovalRequest> | null;
  if (!r || typeof r.issueKey !== "string" || !ISSUE_KEY_RE.test(r.issueKey)) return null;
  if (!Array.isArray(r.prs) || r.prs.length === 0 || r.prs.length > 15) return null;
  if (!Array.isArray(r.people) || r.people.length === 0 || r.people.length > 20) return null;
  if (!r.supervisor?.name || (r.mode !== "request" && r.mode !== "reminder")) return null;
  if (r.stage !== "supervisor" && r.stage !== "team") return null;
  if (!r.prs.every((pr) => typeof pr.url === "string" && pr.url.startsWith("https://dev.azure.com/"))) {
    return null;
  }
  // The ticket link goes into Teams messages, so only accept a real Jira browse link for this ticket.
  if (typeof r.issueUrl !== "string" || !isTicketUrl(r.issueUrl, r.issueKey)) return null;
  return {
    issueKey: r.issueKey.toUpperCase(),
    issueUrl: String(r.issueUrl ?? ""),
    mode: r.mode,
    stage: r.stage,
    supervisor: { name: String(r.supervisor.name), email: r.supervisor.email ?? null },
    people: r.people.map((p) => ({ name: String(p.name), email: p.email ?? null })),
    prs: r.prs.map((pr) => ({
      id: Number(pr.id),
      title: String(pr.title),
      url: pr.url,
      repository: String(pr.repository),
      targetBranch: String(pr.targetBranch),
      reviewers: Array.isArray(pr.reviewers) ? pr.reviewers.slice(0, 20).map(String) : [],
    })),
    cc: (Array.isArray(r.cc) ? r.cc.slice(0, 10) : []).map((p) => ({
      name: String(p.name),
      email: p.email ?? null,
      accountId:
        typeof p.accountId === "string" && ACCOUNT_ID_RE.test(p.accountId) ? p.accountId : null,
    })),
    note: String(r.note ?? "").slice(0, 2000),
    teamsTo: (Array.isArray(r.teamsTo) ? r.teamsTo.slice(0, 10) : [])
      .map((p) => ({ name: String(p.name).slice(0, 100), email: String(p.email ?? "").trim() }))
      .filter((p) => EMAIL_RE.test(p.email) && p.email.length <= 200)
      .filter((p, i, all) => all.findIndex((q) => q.email.toLowerCase() === p.email.toLowerCase()) === i),
    jiraIntro: typeof r.jiraIntro === "string" ? r.jiraIntro.slice(0, MAX_INTRO) : undefined,
    teamsIntro: parseTeamsIntro(r.teamsIntro),
  };
}

/** Edited Teams greetings: { lowercase email: text }, capped in count and length. */
function parseTeamsIntro(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [email, value] of Object.entries(raw).slice(0, 10)) {
    if (EMAIL_RE.test(email) && typeof value === "string") out[email.toLowerCase()] = value.slice(0, MAX_INTRO);
  }
  return out;
}

async function jiraGet<T>(url: string, headers: Record<string, string>): Promise<T | null> {
  const res = await fetch(url, { headers, cache: "no-store" });
  return res.ok ? ((await res.json()) as T) : null;
}

async function resolvePerson(
  base: string,
  headers: Record<string, string>,
  person: ApprovalPerson,
): Promise<ApprovalPerson> {
  if (person.accountId) return person;
  const find = async (query: string) =>
    (
      (await jiraGet<JiraUserRaw[]>(
        `${base}/user/search?query=${encodeURIComponent(query)}&maxResults=10`,
        headers,
      )) ?? []
    ).filter((u) => u.accountType === "atlassian" && u.accountId);

  if (person.email) {
    const byEmail = await find(person.email);
    if (byEmail.length === 1) return { ...person, accountId: byEmail[0].accountId };
  }
  const byName = (await find(person.name)).filter(
    (u) => u.displayName && sameName(u.displayName, person.name),
  );
  return { ...person, accountId: byName.length === 1 ? byName[0].accountId : null };
}

export async function POST(request: NextRequest) {
  // Single-user mode posts with the shared .env.local account, so only from this PC.
  // In sign-in mode everyone posts as themselves, so any signed-in browser may.
  if (!signInEnabled() && !isLocalRequest(request)) {
    return fail("Approval requests can only be sent from this PC (open the app via localhost).", 403);
  }

  const jira = await getJiraAccess();
  if (!jira) return fail("Jira isn't connected. Sign in again.", 401);

  const body = (await request.json().catch(() => null)) as
    | { action?: string; request?: unknown }
    | null;
  const req = parseRequest(body?.request);
  if (!req || (body?.action !== "preview" && body?.action !== "send")) {
    return fail("Invalid approval request.", 400);
  }

  const base = jira.api;
  const headers = jira.headers;
  const flowUrl = await getTeamsFlowUrl();

  const [people, cc, me, comments] = await Promise.all([
    Promise.all(req.people.map((p) => resolvePerson(base, headers, p))),
    Promise.all(req.cc.map((p) => resolvePerson(base, headers, p))),
    jiraGet<JiraUserRaw>(`${base}/myself`, headers),
    jiraGet<{ comments?: JiraCommentRaw[] }>(
      `${base}/issue/${req.issueKey}/comment?maxResults=100&orderBy=-created`,
      headers,
    ),
  ]);
  const resolved: ApprovalRequest = { ...req, people, cc };
  const sender = me?.displayName ?? "TRACK";

  const duplicates = req.prs.flatMap((pr) => {
    const hit = (comments?.comments ?? []).find((c) =>
      JSON.stringify(c.body ?? "").includes(`/pullrequest/${pr.id}`),
    );
    return hit ? [{ prId: pr.id, created: hit.created ?? null }] : [];
  });

  const adf = buildJiraAdf(resolved);
  const preview = {
    adf,
    people: [...people, ...cc],
    /** Resolved mentions and CC, so the page can redraw the comment as you edit */
    mentions: people,
    ccResolved: cc,
    jiraIntro: defaultJiraIntro(resolved),
    duplicates,
    sender,
    teams: {
      configured: Boolean(flowUrl),
      recipients: req.teamsTo.map((to) => ({
        name: to.name,
        email: to.email,
        text: teamsText(resolved, to),
        defaultText: defaultTeamsText(resolved, to),
      })),
      willSend: Boolean(flowUrl) && req.teamsTo.length > 0,
    },
  };

  if (body.action === "preview") return NextResponse.json({ preview });

  const posted = await fetch(`${base}/issue/${req.issueKey}/comment`, {
    method: "POST",
    headers,
    body: JSON.stringify({ body: adf }),
  });
  if (!posted.ok) {
    console.error("[approval] Jira comment failed:", posted.status, await posted.text());
    return fail(`Jira rejected the comment (HTTP ${posted.status}). Nothing was sent to Teams.`, 502);
  }
  const comment = (await posted.json()) as JiraCommentRaw;
  const commentUrl = `${req.issueUrl}?focusedCommentId=${comment.id}`;

  const teams: Array<{ name: string; sent: boolean; error?: string }> = [];
  if (preview.teams.willSend && flowUrl) {
    for (const to of req.teamsTo) {
      try {
        const res = await fetch(flowUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildTeamsPayload(resolved, sender, to)),
        });
        teams.push(
          res.ok
            ? { name: to.name, sent: true }
            : { name: to.name, sent: false, error: `Teams flow returned HTTP ${res.status}` },
        );
      } catch {
        teams.push({ name: to.name, sent: false, error: "Could not reach the Teams flow." });
      }
    }
  }

  return NextResponse.json({ preview, result: { commentUrl, teams } });
}
