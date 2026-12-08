import type {
  StandupAiPayload,
  StandupIssueContext,
  StandupPersonContext,
  StandupTicketBlurb,
} from "./standup-types";
import { getCursorApiKey } from "./credentials";

const CURSOR_MODEL = process.env.CURSOR_MODEL?.trim() || "composer-2.5";

const JSON_SHAPE = `{
  "aiSummary": "string (2 short sentences)",
  "yesterday": ["string bullets citing ticket keys"],
  "today": ["string bullets citing ticket keys"],
  "blockers": "string or None",
  "ticketSummaries": [
    { "key": "PROJ-1", "summary": "...", "status": "...", "blurb": "1-2 sentences", "url": "https://..." }
  ],
  "slackText": "Daily Developer Update in the exact manager format"
}`;

const STATUS_OPTIONS =
  "Not Started / In Progress / Blocked / Completed";

function mapManagerStatus(status: string): string {
  const s = status.toLowerCase();
  if (/done|complete|closed|resolved|released/i.test(s)) return "Completed";
  if (/block|hold|wait|imped/i.test(s)) return "Blocked";
  if (/to\s*do|open|backlog|new|ready|queue|selected/i.test(s)) {
    return "Not Started";
  }
  return "In Progress";
}

function estimateProgress(status: string): number {
  const mapped = mapManagerStatus(status);
  if (mapped === "Completed") return 100;
  if (mapped === "Not Started") return 0;
  if (mapped === "Blocked") return 40;
  const s = status.toLowerCase();
  if (/review|qa|uat|test/i.test(s)) return 80;
  if (/deploy|release/i.test(s)) return 90;
  if (/progress|develop|coding|implement/i.test(s)) return 50;
  return 40;
}

function formatEta(dueDate: string | null | undefined): string {
  if (!dueDate) return "TBD";
  return dueDate;
}

function nextAvailableHint(
  tickets: Array<{ status: string; dueDate?: string | null }>,
): string {
  const active = tickets.filter(
    (t) => mapManagerStatus(t.status) !== "Completed",
  );
  if (active.length === 0) return "Today";
  const dues = active
    .map((t) => t.dueDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  if (dues.length > 0) return dues[dues.length - 1];
  if (active.every((t) => /review|qa|uat|deploy/i.test(t.status))) {
    return "Soon (pending review/QA)";
  }
  return "TBD";
}

function buildDailyUpdateText(input: {
  tasks: Array<{
    key: string;
    details: string;
    status: string;
    progress?: number;
    eta?: string;
  }>;
  blockers: string;
  nextAvailableDate: string;
}): string {
  const lines: string[] = ["Daily Developer Update", ""];

  if (input.tasks.length === 0) {
    lines.push(
      "Task 1",
      "Ticket No: —",
      "Task Details: No active tasks found in Jira.",
      "Status: Not Started",
      "Progress (%): 0",
      "ETA: TBD",
      "",
    );
  } else {
    input.tasks.forEach((task, i) => {
      const status = mapManagerStatus(task.status);
      const progress =
        task.progress ?? estimateProgress(task.status);
      lines.push(
        `Task ${i + 1}`,
        `Ticket No: ${task.key}`,
        `Task Details: ${task.details}`,
        `Status: ${status}`,
        `Progress (%): ${progress}`,
        `ETA: ${task.eta ?? "TBD"}`,
        "",
      );
    });
  }

  lines.push(
    `Blockers: ${input.blockers || "None"}`,
    `Next Available Date: ${input.nextAvailableDate}`,
    "",
    `Status Options: ${STATUS_OPTIONS}`,
  );

  return lines.join("\n");
}

function normalizePayload(
  parsed: Partial<StandupAiPayload>,
  fallback: StandupAiPayload,
): StandupAiPayload {
  const ticketSummaries: StandupTicketBlurb[] = Array.isArray(
    parsed.ticketSummaries,
  )
    ? parsed.ticketSummaries
        .map((t) => ({
          key: String(t?.key ?? "").trim(),
          summary: String(t?.summary ?? "").trim(),
          status: String(t?.status ?? "").trim(),
          blurb: String(t?.blurb ?? "").trim(),
          url: String(t?.url ?? "").trim(),
        }))
        .filter((t) => t.key && t.blurb)
    : fallback.ticketSummaries;

  const blockers = String(parsed.blockers ?? "None").trim() || "None";
  const summaries =
    ticketSummaries.length > 0 ? ticketSummaries : fallback.ticketSummaries;
  const aiSlack = String(parsed.slackText ?? "").trim();
  const slackText = aiSlack.startsWith("Daily Developer Update")
    ? aiSlack
    : buildDailyUpdateText({
        tasks: summaries.slice(0, 6).map((t) => ({
          key: t.key,
          details: t.summary || t.blurb,
          status: t.status,
          progress: estimateProgress(t.status),
          eta: "TBD",
        })),
        blockers,
        nextAvailableDate: nextAvailableHint(
          summaries.map((t) => ({ status: t.status })),
        ),
      });

  return {
    aiSummary: String(parsed.aiSummary ?? "").trim() || fallback.aiSummary,
    yesterday: Array.isArray(parsed.yesterday)
      ? parsed.yesterday.map(String).filter(Boolean)
      : fallback.yesterday,
    today: Array.isArray(parsed.today)
      ? parsed.today.map(String).filter(Boolean)
      : fallback.today,
    blockers,
    ticketSummaries: summaries,
    slackText: slackText || fallback.slackText,
  };
}

function extractJsonObject(text: string): Partial<StandupAiPayload> {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  let candidate = (fence?.[1] ?? trimmed).trim();

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) {
    candidate = candidate.slice(start, end + 1);
  }

  return JSON.parse(candidate) as Partial<StandupAiPayload>;
}

async function runCursorPrompt(prompt: string): Promise<string> {
  const apiKey = await getCursorApiKey();
  if (!apiKey) throw new Error("MISSING_CURSOR_KEY");

  const fullPrompt = `${prompt}

IMPORTANT:
- Do not edit files or run tools. Reply with JSON only.
- No markdown fences unless required. Prefer raw JSON.
- Match this shape exactly:
${JSON_SHAPE}`;

  // Dynamic import keeps @cursor/sdk out of the Turbopack graph
  const { Agent, CursorAgentError } = await import("@cursor/sdk");

  try {
    console.log("[standup] Calling Cursor Agent model:", CURSOR_MODEL);
    const result = await Agent.prompt(fullPrompt, {
      apiKey,
      model: { id: CURSOR_MODEL },
      local: { cwd: process.cwd() },
    });

    if (result.status === "error") {
      throw new Error(`CURSOR_FAILED: Agent run failed (${result.id})`);
    }

    const text = result.result?.trim();
    if (!text) throw new Error("CURSOR_FAILED: Empty response from Cursor Agent");
    console.log("[standup] Cursor Agent succeeded");
    return text;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("CURSOR_FAILED:")) {
      throw err;
    }
    if (err instanceof CursorAgentError) {
      throw new Error(`CURSOR_FAILED: ${err.message}`);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`CURSOR_FAILED: ${msg}`);
  }
}

function personFallback(ctx: StandupPersonContext): StandupAiPayload {
  const inProgress = ctx.tickets.filter((t) =>
    /progress|review|qa|deploy/i.test(t.status),
  );
  const recentlyUpdated = [...ctx.tickets]
    .filter((t) => t.updated)
    .slice(0, 5);

  const yesterday =
    recentlyUpdated.length > 0
      ? recentlyUpdated.map(
          (t) =>
            `${t.key} (${t.status}): ${t.summary}` +
            (t.recentComment ? ` — ${t.recentComment.slice(0, 100)}` : ""),
        )
      : ["No clear yesterday activity in recent Jira updates."];

  const today =
    inProgress.length > 0
      ? inProgress
          .slice(0, 6)
          .map((t) => `${t.key}: continue — ${t.summary} [${t.status}]`)
      : ctx.tickets
          .filter((t) => t.statusCategory !== "done")
          .slice(0, 5)
          .map((t) => `${t.key}: ${t.summary} [${t.status}]`);

  const ticketSummaries: StandupTicketBlurb[] = ctx.tickets
    .slice(0, 12)
    .map((t) => ({
      key: t.key,
      summary: t.summary,
      status: t.status,
      blurb: `${t.summary}. Current status: ${t.status}.`,
      url: t.url,
    }));

  const blockers =
    ctx.azureActivity.some((b) => /fail|blocked/i.test(b))
      ? ctx.azureActivity.filter((b) => /fail|blocked/i.test(b)).join("; ")
      : "None";
  const aiSummary = `${ctx.assigneeName} has ${ctx.tickets.length} recent/active tickets. Focus is on ${
    inProgress[0]?.key ?? ctx.tickets[0]?.key ?? "assigned work"
  }.`;

  const focusTickets =
    (inProgress.length > 0 ? inProgress : ctx.tickets.filter((t) => t.statusCategory !== "done"))
      .slice(0, 6);

  const slackText = buildDailyUpdateText({
    tasks: focusTickets.map((t) => ({
      key: t.key,
      details: t.summary,
      status: t.status,
      progress: estimateProgress(t.status),
      eta: formatEta(t.dueDate),
    })),
    blockers,
    nextAvailableDate: nextAvailableHint(focusTickets),
  });

  return { aiSummary, yesterday, today, blockers, ticketSummaries, slackText };
}

function ticketFallback(ctx: StandupIssueContext): StandupAiPayload {
  const recent = ctx.recentStatusChanges
    .slice(0, 3)
    .map((c) => `Status moved ${c.from} → ${c.to} (${c.when})`);
  const commentBits = ctx.comments.slice(0, 3).map((c) => {
    const tag = c.highlights.length ? ` [${c.highlights.join(", ")}]` : "";
    return `${c.author}${tag}: ${c.body.slice(0, 140).replace(/\s+/g, " ")}`;
  });

  const yesterday =
    recent.length || commentBits.length
      ? [...recent, ...commentBits].slice(0, 5)
      : [`Work ongoing on ${ctx.ticketInfo.key}.`];

  const today = [
    `Continue ${ctx.ticketInfo.key} — ${ctx.ticketInfo.summary} (${ctx.ticketInfo.status}).`,
  ];

  const ticketSummaries: StandupTicketBlurb[] = [
    {
      key: ctx.ticketInfo.key,
      summary: ctx.ticketInfo.summary,
      status: ctx.ticketInfo.status,
      blurb: `${ctx.ticketInfo.summary}. Status: ${ctx.ticketInfo.status}.`,
      url: ctx.ticketInfo.url,
    },
  ];

  const blockers =
    ctx.azureActivity.some((b) => /fail|blocked/i.test(b))
      ? ctx.azureActivity.filter((b) => /fail|blocked/i.test(b)).join("; ")
      : "None";
  const aiSummary = `${ctx.ticketInfo.key}: ${ctx.ticketInfo.summary}. Currently ${ctx.ticketInfo.status}, assigned to ${ctx.ticketInfo.assigneeName}.`;
  const slackText = buildDailyUpdateText({
    tasks: [
      {
        key: ctx.ticketInfo.key,
        details: ctx.ticketInfo.summary,
        status: ctx.ticketInfo.status,
        progress: estimateProgress(ctx.ticketInfo.status),
        eta: formatEta(ctx.ticketInfo.dueDate),
      },
    ],
    blockers,
    nextAvailableDate: nextAvailableHint([
      {
        status: ctx.ticketInfo.status,
        dueDate: ctx.ticketInfo.dueDate,
      },
    ]),
  });

  return { aiSummary, yesterday, today, blockers, ticketSummaries, slackText };
}

function buildPersonPrompt(ctx: StandupPersonContext): string {
  const ticketsBlock = ctx.tickets
    .map(
      (t, i) =>
        `[${i + 1}] ${t.key} | ${t.status} | updated=${t.updated ?? "n/a"} | due=${t.dueDate ?? "n/a"} | ${t.priority ?? "prio n/a"}
Title: ${t.summary}
URL: ${t.url}
Last comment: ${t.recentComment ?? "(none)"}`,
    )
    .join("\n\n");

  const azureBlock =
    ctx.azureActivity.length === 0
      ? "(No Azure DevOps PR/build activity matched)"
      : ctx.azureActivity.map((b, i) => `[${i + 1}] ${b}`).join("\n");

  return `You are preparing a Daily Developer Update for managers.

Person: ${ctx.assigneeName}
Time windows: Yesterday ≈ ${ctx.yesterdayWindow}; Today ≈ ${ctx.todayWindow}

Produce JSON with yesterday, today, blockers, ticketSummaries, aiSummary, and slackText.

slackText MUST use this exact plain-text format (fill from active/ongoing tickets; add Task 3+ if needed):

Daily Developer Update

Task 1
Ticket No: <Jira key e.g. PROJ-105>
Task Details: <short clear task description>
Status: <exactly one of: Not Started | In Progress | Blocked | Completed>
Progress (%): <0-100 integer>
ETA: <YYYY-MM-DD or TBD>
Task 2
Ticket No:
Task Details:
Status:
Progress (%):
ETA:
Blockers: <None or short list>
Next Available Date: <YYYY-MM-DD, Today, Soon, or TBD>

Status Options: Not Started / In Progress / Blocked / Completed

Rules for slackText:
- Map Jira statuses into only those Status Options.
- Prefer In Progress / recently updated tickets; include up to 6 tasks.
- Progress and ETA must be realistic from status/due date.
- If Azure build failed or work is blocked, put it in Blockers.
- No markdown bullets or bold — plain text only, matching the template.

Also fill yesterday/today arrays for the UI cards (meeting talking points).

JIRA TICKETS
${ticketsBlock || "(no tickets)"}

AZURE DEVOPS
${azureBlock}`;
}

function buildTicketPrompt(ctx: StandupIssueContext): string {
  const commentsBlock =
    ctx.comments.length === 0
      ? "(No comments)"
      : ctx.comments
          .map(
            (c, i) =>
              `[${i + 1}] ${c.author} @ ${c.created}` +
              (c.highlights.length ? ` [${c.highlights.join(", ")}]` : "") +
              `\n${c.body}`,
          )
          .join("\n\n");

  const changelogBlock =
    ctx.recentStatusChanges.length === 0
      ? "(No recent status transitions)"
      : ctx.recentStatusChanges
          .map((c) => `${c.when}: ${c.from} → ${c.to} (by ${c.author})`)
          .join("\n");

  const azureBlock =
    ctx.azureActivity.length === 0
      ? "(No Azure DevOps PR/build activity matched)"
      : ctx.azureActivity.map((b, i) => `[${i + 1}] ${b}`).join("\n");

  return `You are preparing a Daily Developer Update for managers for one Jira ticket as JSON (include ticketSummaries with one entry for this key).

slackText MUST use this exact plain-text format:

Daily Developer Update

Task 1
Ticket No: ${ctx.ticketInfo.key}
Task Details: <short task description>
Status: <Not Started | In Progress | Blocked | Completed>
Progress (%): <0-100>
ETA: <YYYY-MM-DD or TBD>
Blockers: <None or short list>
Next Available Date: <YYYY-MM-DD, Today, Soon, or TBD>

Status Options: Not Started / In Progress / Blocked / Completed

Rules: map Jira status into Status Options only; plain text (no markdown); realistic Progress/ETA from status and due date.

TICKET
Key: ${ctx.ticketInfo.key}
Summary: ${ctx.ticketInfo.summary}
Type: ${ctx.ticketInfo.issueType ?? "n/a"}
Status: ${ctx.ticketInfo.status} (${ctx.ticketInfo.statusCategory})
Priority: ${ctx.ticketInfo.priority ?? "n/a"}
Due: ${ctx.ticketInfo.dueDate ?? "n/a"}
Assignee: ${ctx.ticketInfo.assigneeName}
URL: ${ctx.ticketInfo.url}

DESCRIPTION
${ctx.description || "(empty)"}

RECENT STATUS CHANGES
${changelogBlock}

LATEST COMMENTS
${commentsBlock}

AZURE DEVOPS
${azureBlock}`;
}

export async function synthesizePersonStandup(
  ctx: StandupPersonContext,
): Promise<StandupAiPayload> {
  const fallback = personFallback(ctx);
  try {
    const raw = await runCursorPrompt(buildPersonPrompt(ctx));
    return normalizePayload(extractJsonObject(raw), fallback);
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === "MISSING_CURSOR_KEY" ||
        err.message.startsWith("CURSOR_FAILED:"))
    ) {
      throw err;
    }
    console.error("[standup] Person synthesize parse/fallback:", err);
    return fallback;
  }
}

export async function synthesizeStandup(
  ctx: StandupIssueContext,
): Promise<StandupAiPayload> {
  const fallback = ticketFallback(ctx);
  try {
    const raw = await runCursorPrompt(buildTicketPrompt(ctx));
    return normalizePayload(extractJsonObject(raw), fallback);
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === "MISSING_CURSOR_KEY" ||
        err.message.startsWith("CURSOR_FAILED:"))
    ) {
      throw err;
    }
    console.error("[standup] Ticket synthesize parse/fallback:", err);
    return fallback;
  }
}
