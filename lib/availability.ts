import {
  isDueToday,
  isOverdue,
  parseDueDate,
  startOfToday,
} from "./jira";
import type { JiraSearchIssue } from "./jira-resolve";
import type {
  AvailabilityBand,
  DeveloperAvailability,
  DeveloperFocusTicket,
} from "./availability-types";

interface Acc {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  emailAddress?: string;
  active: number;
  inProgress: number;
  overdue: number;
  dueToday: number;
  dueSoon: number;
  waiting: number;
  focus: DeveloperFocusTicket[];
}

function endOfSoon(today = startOfToday()): Date {
  const d = new Date(today);
  d.setDate(d.getDate() + 3);
  return d;
}

function isDueSoon(dueDate: string | null, today = startOfToday()): boolean {
  const due = parseDueDate(dueDate);
  if (!due) return false;
  return due >= today && due <= endOfSoon(today);
}

function isWaitingStatus(statusName: string, category: string | undefined): boolean {
  if (/review|qa|uat|blocked|waiting|hold|deploy/i.test(statusName)) return true;
  // To Do / backlog-ish while having other WIP still counts separately
  return category === "new" && /ready|queue|backlog|to\s*do/i.test(statusName);
}

function isInProgress(category: string | undefined, statusName: string): boolean {
  if (category === "indeterminate") return true;
  return /progress|develop|coding|implement/i.test(statusName);
}

/** Lower score = more available for new work. */
export function classifyAvailability(input: {
  active: number;
  inProgress: number;
  overdue: number;
  dueToday: number;
  dueSoon: number;
  waiting: number;
}): { band: AvailabilityBand; score: number; reason: string } {
  const { active, inProgress, overdue, dueToday, dueSoon, waiting } = input;

  const score =
    inProgress * 3 +
    overdue * 5 +
    dueToday * 2 +
    Math.max(0, active - waiting) * 1 +
    (active > 8 ? 4 : 0);

  if (overdue >= 2 || inProgress >= 5 || active >= 12) {
    return {
      band: "overloaded",
      score,
      reason: overdue >= 2
        ? `${overdue} overdue tickets need attention`
        : `Heavy WIP (${inProgress} in progress, ${active} active)`,
    };
  }

  if (inProgress <= 1 && overdue === 0 && active <= 4) {
    return {
      band: "available",
      score,
      reason:
        active === 0
          ? "No active tickets in the sample window"
          : `Light load · ${inProgress} in progress · ${active} active`,
    };
  }

  // Freeing up soon: mostly waiting on review/QA, or wrapping dues in 1–3 days
  if (
    overdue <= 1 &&
    inProgress <= 2 &&
    (waiting >= Math.ceil(active / 2) || (dueSoon + dueToday >= inProgress && inProgress > 0))
  ) {
    return {
      band: "soon",
      score,
      reason:
        waiting >= Math.ceil(active / 2)
          ? `${waiting} tickets waiting (review/QA/queue) — capacity opening`
          : `${dueSoon + dueToday} ticket(s) due today/soon — likely free shortly`,
    };
  }

  if (inProgress <= 3 && overdue <= 1 && active <= 8) {
    return {
      band: "busy",
      score,
      reason: `${inProgress} in progress · ${active} active · limited spare capacity`,
    };
  }

  return {
    band: "busy",
    score,
    reason: `${inProgress} in progress · ${overdue} overdue · ${active} active`,
  };
}

export function buildAvailabilityFromIssues(
  issues: JiraSearchIssue[],
  domain: string,
): DeveloperAvailability[] {
  const today = startOfToday();
  const map = new Map<string, Acc>();

  for (const issue of issues) {
    const a = issue.fields.assignee;
    if (!a?.accountId || !a.displayName) continue;

    const statusName = issue.fields.status?.name ?? "Unknown";
    const category = issue.fields.status?.statusCategory?.key;
    if (category === "done") continue;

    let acc = map.get(a.accountId);
    if (!acc) {
      acc = {
        accountId: a.accountId,
        displayName: a.displayName,
        avatarUrl: a.avatarUrls?.["48x48"] ?? a.avatarUrls?.["24x24"] ?? null,
        emailAddress: a.emailAddress,
        active: 0,
        inProgress: 0,
        overdue: 0,
        dueToday: 0,
        dueSoon: 0,
        waiting: 0,
        focus: [],
      };
      map.set(a.accountId, acc);
    }

    const due = issue.fields.duedate ?? null;
    acc.active += 1;
    if (isInProgress(category, statusName)) acc.inProgress += 1;
    if (isOverdue(due, today)) acc.overdue += 1;
    if (isDueToday(due, today)) acc.dueToday += 1;
    if (isDueSoon(due, today)) acc.dueSoon += 1;
    if (isWaitingStatus(statusName, category)) acc.waiting += 1;

    if (isInProgress(category, statusName) && acc.focus.length < 3) {
      acc.focus.push({
        key: issue.key,
        summary: issue.fields.summary ?? "(No summary)",
        status: statusName,
        dueDate: due,
        url: `https://${domain}/browse/${issue.key}`,
      });
    }
  }

  const developers: DeveloperAvailability[] = [...map.values()].map((acc) => {
    const { band, score, reason } = classifyAvailability(acc);
    return {
      accountId: acc.accountId,
      displayName: acc.displayName,
      avatarUrl: acc.avatarUrl,
      emailAddress: acc.emailAddress,
      band,
      score,
      reason,
      active: acc.active,
      inProgress: acc.inProgress,
      overdue: acc.overdue,
      dueToday: acc.dueToday,
      dueSoon: acc.dueSoon,
      waiting: acc.waiting,
      focus: acc.focus,
    };
  });

  const bandOrder: Record<AvailabilityBand, number> = {
    available: 0,
    soon: 1,
    busy: 2,
    overloaded: 3,
  };

  developers.sort((a, b) => {
    const bo = bandOrder[a.band] - bandOrder[b.band];
    if (bo !== 0) return bo;
    return a.score - b.score || a.displayName.localeCompare(b.displayName);
  });

  return developers;
}
