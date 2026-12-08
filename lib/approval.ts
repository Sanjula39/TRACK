import settings from "@/config/approval.json";
import type { AzurePullRequest, AzureReviewVote } from "./azure-types";

export type ApprovalMode = "request" | "reminder";
export type ApprovalStage = "supervisor" | "team";

export interface ApprovalPerson {
  name: string;
  email: string | null;
  /** Jira account, filled in on the server */
  accountId?: string | null;
}

export interface ApprovalPr {
  id: number;
  title: string;
  url: string;
  repository: string;
  targetBranch: string;
  /** People to mention at the end of this PR's line */
  reviewers: string[];
}

export interface ApprovalRequest {
  issueKey: string;
  issueUrl: string;
  mode: ApprovalMode;
  stage: ApprovalStage;
  supervisor: ApprovalPerson;
  people: ApprovalPerson[];
  cc: ApprovalPerson[];
  prs: ApprovalPr[];
  note: string;
  /** People who also get the PR links in Teams (one card each); empty = no Teams. */
  teamsTo: ApprovalPerson[];
  /** Your own wording for the Jira request sentence (mentions, PR lines and CC stay generated). */
  jiraIntro?: string;
  /** Your own Teams greeting per recipient, keyed by lowercase email. */
  teamsIntro?: Record<string, string>;
}

export const MAX_INTRO = 1000;

export const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export interface Candidate extends ApprovalPerson {
  /** pre-ticked for this stage */
  suggested: boolean;
  reason: string;
}

export interface SupervisorOption extends ApprovalPerson {
  required: boolean;
}

interface GroupConfig {
  project: string;
  members: string[];
}

const GROUPS = settings.reviewerGroups as Record<string, GroupConfig>;
const REPO_LABELS = settings.repoLabels as Record<string, string>;
export const DEFAULT_CC: string[] = settings.cc;
/** People ticked by default on every request (e.g. DevOps): name -> role shown in the list. */
const ALWAYS_MENTION = settings.alwaysMention as Record<string, string>;
const APPROVED: AzureReviewVote[] = ["approved", "approvedWithSuggestions"];

/** Jira shows some people as "Lawan.Werapitiya" where Azure has "Lawan Werapitiya". */
export const normName = (s: string) =>
  s.trim().toLowerCase().replace(/[._\s]+/g, " ");
export const sameName = (a: string, b: string) => normName(a) === normName(b);

/** Individual reviewers on the selected PRs (minus the author), required ones first. */
export function supervisorOptions(prs: AzurePullRequest[]): SupervisorOption[] {
  const out = new Map<string, SupervisorOption>();
  for (const pr of prs) {
    for (const r of pr.review?.reviewers ?? []) {
      if (r.isGroup || sameName(r.name, pr.createdBy)) continue;
      const key = normName(r.name);
      const prev = out.get(key);
      out.set(key, {
        name: r.name,
        email: r.email ?? prev?.email ?? null,
        required: r.required || Boolean(prev?.required),
      });
    }
  }
  return [...out.values()].sort((a, b) => Number(b.required) - Number(a.required));
}

/** Pre-select when the choice is obvious: one required reviewer, or one reviewer in total. */
export function defaultSupervisor(options: SupervisorOption[]): SupervisorOption | null {
  const required = options.filter((o) => o.required);
  if (required.length === 1) return required[0];
  return options.length === 1 ? options[0] : null;
}

export function supervisorApproved(pr: AzurePullRequest, supervisor: string): boolean {
  return (pr.review?.reviewers ?? []).some(
    (r) => sameName(r.name, supervisor) && APPROVED.includes(r.vote),
  );
}

export function stageFor(prs: AzurePullRequest[], supervisor: string): ApprovalStage {
  return prs.every((pr) => supervisorApproved(pr, supervisor)) ? "team" : "supervisor";
}

/** Reviewers on one PR who still need to approve, excluding author and supervisor. */
export function pendingReviewers(
  pr: AzurePullRequest,
  supervisor: string,
): Array<ApprovalPerson & { required: boolean; via: string | null }> {
  const reviewers = pr.review?.reviewers ?? [];
  const approved = reviewers.filter((r) => APPROVED.includes(r.vote)).map((r) => r.name);
  const skip = (name: string) =>
    approved.some((n) => sameName(n, name)) ||
    sameName(name, pr.createdBy) ||
    sameName(name, supervisor);

  const out: Array<ApprovalPerson & { required: boolean; via: string | null }> = [];
  for (const r of reviewers) {
    if (APPROVED.includes(r.vote)) continue;
    if (r.isGroup) {
      const group = GROUPS[r.name];
      if (!group || group.project !== pr.project) continue;
      for (const member of group.members) {
        if (!skip(member)) out.push({ name: member, email: null, required: r.required, via: r.name });
      }
    } else if (!skip(r.name)) {
      out.push({ name: r.name, email: r.email, required: r.required, via: null });
    }
  }
  return out.filter((p, i) => out.findIndex((q) => sameName(q.name, p.name)) === i);
}

/** Everyone who could be mentioned, with the stage's defaults pre-ticked. */
export function candidatesFor(
  prs: AzurePullRequest[],
  supervisor: ApprovalPerson,
  stage: ApprovalStage,
): Candidate[] {
  const out = new Map<string, Candidate>();
  out.set(normName(supervisor.name), {
    ...supervisor,
    suggested: stage === "supervisor",
    reason: "Supervisor",
  });
  for (const pr of prs) {
    for (const p of pendingReviewers(pr, supervisor.name)) {
      const key = normName(p.name);
      const prev = out.get(key);
      const suggested = stage === "team" && p.required;
      if (!prev || (suggested && !prev.suggested)) {
        out.set(key, {
          name: p.name,
          email: p.email ?? prev?.email ?? null,
          suggested,
          reason: p.via ?? (p.required ? "Required reviewer" : "Optional reviewer"),
        });
      }
    }
  }
  for (const [name, role] of Object.entries(ALWAYS_MENTION)) {
    const key = normName(name);
    const prev = out.get(key);
    const email =
      prev?.email ??
      prs.flatMap((pr) => pr.review?.reviewers ?? []).find((r) => sameName(r.name, name))?.email ??
      null;
    out.set(key, {
      name: prev?.name ?? name,
      email,
      suggested: true,
      reason: prev && prev.reason !== role ? `${prev.reason} · ${role}` : role,
    });
  }
  return [...out.values()];
}

const shortName = (repo: string) => {
  // "Company.Billing.Api" → "Billing": drop a leading company prefix, keep the first real part
  const part = (repo.includes(".") ? repo.slice(repo.indexOf(".") + 1) : repo).split(/[.\s]/)[0];
  return part.length <= 3 ? part.toUpperCase() : part;
};
const shortBranch = (branch: string) =>
  branch.length <= 3 ? branch.toUpperCase() : branch.charAt(0).toUpperCase() + branch.slice(1);

/** Line label like "DB Staging" or "Utility UAT", matching hand-written comments. */
export function prShortLabel(pr: Pick<ApprovalPr, "repository" | "targetBranch">): string {
  return `${REPO_LABELS[pr.repository] ?? shortName(pr.repository)} ${shortBranch(pr.targetBranch)}`;
}

interface EnvironmentConfig {
  name: string;
  branches: string[];
}

const ENVIRONMENTS = (settings.environments ?? []) as EnvironmentConfig[];

/** Environment for a target branch ("uat", "release/uat" → "UAT"); unknown branches use their own name. */
export function environmentOf(branch: string): { name: string; order: number } {
  const b = branch.toLowerCase();
  const last = b.split("/").pop() ?? b;
  const i = ENVIRONMENTS.findIndex((e) => e.branches.some((x) => x.toLowerCase() === b || x.toLowerCase() === last));
  return i >= 0 ? { name: ENVIRONMENTS[i].name, order: i } : { name: shortBranch(branch), order: ENVIRONMENTS.length };
}

export interface PrGroup<T> {
  environment: string;
  prs: T[];
}

/**
 * PRs grouped by environment in the configured order (e.g. UAT, Staging, Main),
 * keeping your order within each group. Headings are only worth showing when there's more than one group.
 */
export function groupPrs<T extends Pick<ApprovalPr, "targetBranch">>(prs: T[]): PrGroup<T>[] {
  const groups = new Map<string, { order: number; prs: T[] }>();
  for (const pr of prs) {
    const env = environmentOf(pr.targetBranch);
    const group = groups.get(env.name) ?? { order: env.order, prs: [] };
    group.prs.push(pr);
    groups.set(env.name, group);
  }
  return [...groups.entries()]
    .sort(([a, x], [b, y]) => x.order - y.order || a.localeCompare(b))
    .map(([environment, g]) => ({ environment, prs: g.prs }));
}

/** Short link text for Teams, like the Jira link: "PR 14044 – DB Staging". */
export function prLabel(pr: ApprovalPr): string {
  return `PR ${pr.id} – ${prShortLabel(pr)}`;
}

function fill(template: string, req: ApprovalRequest, name = req.supervisor.name): string {
  return template
    .replaceAll("{ticket}", req.issueKey)
    .replaceAll("{supervisor}", req.supervisor.name)
    .replaceAll("{name}", name);
}

/** Teams greeting for one recipient: the supervisor gets the stage text, others a plain request. */
export function teamsText(req: ApprovalRequest, to: ApprovalPerson = req.supervisor): string {
  const edited = to.email ? req.teamsIntro?.[to.email.toLowerCase()]?.trim() : "";
  if (edited) return typeset(edited, req.prs.length);
  return defaultTeamsText(req, to);
}

/** The template greeting, ignoring any edit. */
export function defaultTeamsText(req: ApprovalRequest, to: ApprovalPerson = req.supervisor): string {
  const t = settings.templates.teams;
  const template =
    req.mode === "reminder"
      ? t.reminder
      : sameName(to.name, req.supervisor.name)
        ? t[req.stage]
        : t.other;
  return typeset(fill(template, req, to.name), req.prs.length);
}

/**
 * Typography for Teams text: "PR"/"PRs" by count instead of "PR(s)",
 * curly apostrophes and quotes, en dash for spaced hyphens, a real ellipsis.
 */
export function typeset(text: string, prCount: number): string {
  return text
    .replace(/\bPR\(s\)/g, prCount === 1 ? "PR" : "PRs")
    .replace(/(\w)'(\w)/g, "$1’$2")
    .replace(/(^|[\s(])'/g, "$1‘")
    .replace(/'/g, "’")
    .replace(/(^|[\s(])"/g, "$1“")
    .replace(/"/g, "”")
    .replace(/ - /g, " – ")
    .replace(/\.\.\./g, "…");
}

type AdfNode = Record<string, unknown>;

const text = (value: string): AdfNode => ({ type: "text", text: value });
const br = (): AdfNode => ({ type: "hardBreak" });
const bold = (value: string): AdfNode => ({ type: "text", text: value, marks: [{ type: "strong" }] });

function mentionNodes(people: ApprovalPerson[]): AdfNode[] {
  return people.flatMap((p, i) => [
    ...(i > 0 ? [text(" ")] : []),
    p.accountId
      ? { type: "mention", attrs: { id: p.accountId, text: `@${p.name}` } }
      : text(`@${p.name}`),
  ]);
}

/**
 * Jira comment body (ADF) in the hand-written style:
 * mentions + request, a line per PR (label - link card - its approvers), then CC.
 */
/** The template request sentence for the Jira comment. */
export function defaultJiraIntro(req: ApprovalRequest): string {
  const t = settings.templates.jira;
  return fill(req.mode === "reminder" ? t.reminder : t[req.stage], req);
}

export function buildJiraAdf(req: ApprovalRequest): AdfNode {
  const intro = req.jiraIntro?.trim() || defaultJiraIntro(req);
  const known = [...req.people, ...req.cc];
  const lineMentions = req.stage === "team" && req.prs.length > 1;

  const introNodes = intro.split(/\r?\n/).flatMap((line, i) => (i ? [br(), text(line)] : [text(` ${line}`)]));
  const content: AdfNode[] = [...mentionNodes(req.people), ...introNodes, br(), br()];

  const groups = groupPrs(req.prs);
  const headings = groups.length > 1;
  groups.forEach((group, g) => {
    if (headings) {
      if (g > 0) content.push(br());
      content.push(bold(group.environment), br());
    }
    for (const pr of group.prs) {
      content.push(text(`${prShortLabel(pr)} - `), { type: "inlineCard", attrs: { url: pr.url } });
      if (lineMentions) {
        const people = pr.reviewers
          .map((name) => known.find((p) => sameName(p.name, name)))
          .filter((p): p is ApprovalPerson => Boolean(p));
        if (people.length) content.push(text(" - "), ...mentionNodes(people));
      }
      content.push(text(" "), br());
    }
  });

  if (req.note.trim()) content.push(br(), text(req.note.trim()), br());

  const cc = req.cc.filter((c) => !req.people.some((p) => sameName(p.name, c.name)));
  if (cc.length) content.push(br(), text("CC - "), ...mentionNodes(cc), text(" "));

  return { type: "doc", version: 1, content: [{ type: "paragraph", content }] };
}

/** Teams Workflows webhook body: an Adaptive Card for one recipient. */
export function buildTeamsPayload(req: ApprovalRequest, sender: string, to: ApprovalPerson) {
  const groups = groupPrs(req.prs);
  const body: AdfNode[] = [
    { type: "TextBlock", text: teamsText(req, to), wrap: true },
    ...groups.flatMap((group) => [
      ...(groups.length > 1 ? [{ type: "TextBlock", text: `**${group.environment}**`, wrap: true }] : []),
      ...group.prs.map((pr) => ({
        type: "TextBlock",
        text: `- [${prLabel(pr)}](${pr.url})`,
        wrap: true,
        spacing: "Small",
      })),
    ]),
  ];
  if (req.note.trim()) {
    body.push({ type: "TextBlock", text: req.note.trim(), wrap: true });
  }
  body.push({
    type: "TextBlock",
    text: `[${req.issueKey} in Jira](${req.issueUrl}) · from ${sender}`,
    wrap: true,
    isSubtle: true,
    size: "Small",
  });

  return {
    type: "message",
    recipient: to.email,
    /** HTML posted as you into your 1:1 chat with the recipient */
    message: teamsHtml(req, to),
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body,
        },
      },
    ],
  };
}

const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The same message as inline Teams HTML, for posting as a user (cards can only come from the bot).
 * Inline only (<br>, <a>): the flow wraps it in its own paragraph.
 */
export function teamsHtml(req: ApprovalRequest, to: ApprovalPerson): string {
  const note = req.note.trim();
  const groups = groupPrs(req.prs);
  const lines = [
    escHtml(teamsText(req, to)).replace(/\r?\n/g, "<br>"),
    ...groups.flatMap((group) => [
      "",
      ...(groups.length > 1 ? [`<b>${escHtml(group.environment)}</b>`] : []),
      ...group.prs.map((pr) => `&bull;&nbsp;<a href="${escHtml(pr.url)}">${escHtml(prLabel(pr))}</a>`),
    ]),
    ...(note ? ["", `<i>${escHtml(typeset(note, req.prs.length)).replace(/\n/g, "<br>")}</i>`] : []),
    "",
    `View <a href="${escHtml(req.issueUrl)}">${escHtml(req.issueKey)}</a> in Jira`,
  ];
  return lines.join("<br>");
}

/** Rich text for pasting into Teams when no flow is configured. */
export function teamsClipboard(req: ApprovalRequest): { html: string; plain: string } {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const intro = teamsText(req);
  const note = req.note.trim();
  const groups = groupPrs(req.prs);
  const headings = groups.length > 1;
  return {
    html:
      `<p>${esc(intro)}</p>` +
      groups
        .map(
          (g) =>
            (headings ? `<p><b>${esc(g.environment)}</b></p>` : "") +
            `<ul>${g.prs.map((pr) => `<li><a href="${esc(pr.url)}">${esc(prLabel(pr))}</a></li>`).join("")}</ul>`,
        )
        .join("") +
      (note ? `<p>${esc(note)}</p>` : ""),
    plain: [
      intro,
      ...groups.flatMap((g) => [...(headings ? ["", g.environment] : []), ...g.prs.map((pr) => `• ${prLabel(pr)} ${pr.url}`)]),
      ...(note ? ["", note] : []),
    ].join("\n"),
  };
}
