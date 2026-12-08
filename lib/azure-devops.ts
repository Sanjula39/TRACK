import { createHash } from "node:crypto";
import {
  countThreads,
  describeNextStep,
  mapMergeStatus,
  mapVote,
} from "./azure-pr-status";
import type {
  AzureBuildResult,
  AzureDevStatus,
  AzurePolicy,
  AzurePrReview,
  AzurePrStatus,
  AzurePullRequest,
  AzureReviewer,
} from "./azure-types";

/** Keys for this request: the signed-in person's PAT, or .env.local in single-user mode. */
export { getAzureConfig } from "./credentials";
import { getAzureConfig } from "./credentials";

function azureHeaders(pat: string): Record<string, string> {
  const token = Buffer.from(`:${pat}`).toString("base64");
  return {
    Authorization: `Basic ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

async function azureGet<T>(
  url: string,
  headers: Record<string, string>,
): Promise<T | null> {
  let res = await fetch(url, { headers, cache: "no-store" });
  if (res.status === 429 || res.status >= 500) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    res = await fetch(url, { headers, cache: "no-store" });
  }
  if (!res.ok) {
    console.warn("[azure] GET failed:", res.status, url, await res.text());
    return null;
  }
  return (await res.json()) as T;
}

const PR_PAGE_SIZE = 200;
const MAX_PRS_PER_STATUS = 1000;
const PROJECT_CONCURRENCY = 8;

interface AzProject {
  name: string;
}

interface AzPrRaw {
  pullRequestId: number;
  title: string;
  status: string;
  creationDate?: string;
  closedDate?: string;
  sourceRefName?: string;
  targetRefName?: string;
  createdBy?: { displayName?: string; uniqueName?: string };
  closedBy?: { displayName?: string };
  repository?: {
    id?: string;
    name?: string;
    project?: { id?: string; name?: string };
  };
  url?: string;
  isDraft?: boolean;
  mergeStatus?: string;
  reviewers?: AzReviewerRaw[];
}

interface AzReviewerRaw {
  displayName?: string;
  uniqueName?: string;
  vote?: number;
  isRequired?: boolean;
  isContainer?: boolean;
}

interface AzThreadRaw {
  status?: string;
  isDeleted?: boolean;
  comments?: Array<{ commentType?: string; isDeleted?: boolean }>;
}

interface AzPolicyEvaluationRaw {
  status?: string;
  configuration?: {
    isBlocking?: boolean;
    type?: { displayName?: string };
    settings?: { displayName?: string };
  };
}

interface AzBuildRaw {
  result?: string;
  status?: string;
  _links?: { web?: { href?: string } };
  url?: string;
}

function mapPrStatus(status: string): AzurePrStatus {
  if (status === "active" || status === "completed" || status === "abandoned") {
    return status;
  }
  return "other";
}

function mapBuildResult(result: string | undefined): AzureBuildResult {
  if (!result) return "none";
  if (
    result === "succeeded" ||
    result === "failed" ||
    result === "partiallySucceeded" ||
    result === "canceled"
  ) {
    return result;
  }
  return "unknown";
}

function branchShort(ref: string | undefined): string {
  if (!ref) return "";
  return ref.replace(/^refs\/heads\//, "").replace(/^refs\/pull\//, "pull/");
}

function mentionsKey(haystack: string, issueKey: string): boolean {
  const key = issueKey.toUpperCase().replace("-", "[-_]");
  return new RegExp(`(?<![A-Z0-9])${key}(?![0-9])`, "i").test(haystack);
}

function personMatch(
  displayName: string,
  email: string | undefined,
  createdByName: string,
  uniqueName: string,
): boolean {
  const n = displayName.trim().toLowerCase();
  const by = createdByName.trim().toLowerCase();
  if (n && by && (by === n || by.includes(n) || n.includes(by))) return true;
  if (email) {
    const e = email.toLowerCase();
    if (uniqueName.toLowerCase().includes(e)) return true;
  }
  // first+last token match
  const parts = n.split(/\s+/).filter((p) => p.length > 2);
  if (parts.length >= 2 && parts.every((p) => by.includes(p))) return true;
  return false;
}

function webPrUrl(
  org: string,
  project: string,
  repo: string,
  id: number,
): string {
  return `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repo)}/pullrequest/${id}`;
}

async function listProjects(
  org: string,
  headers: Record<string, string>,
): Promise<string[]> {
  const data = await cached(`projects:${org}`, 60 * 60_000, headers, () =>
    azureGet<{ value?: AzProject[] }>(
      `https://dev.azure.com/${org}/_apis/projects?$top=200&api-version=7.1`,
      headers,
    ),
  );
  return (data?.value ?? []).map((p) => p.name).filter(Boolean);
}

async function listRecentPrs(
  org: string,
  project: string,
  headers: Record<string, string>,
  status: "all" | "active" | "completed" | "abandoned" = "all",
  top = 80,
  skip = 0,
): Promise<AzPrRaw[] | null> {
  const url =
    `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_apis/git/pullrequests` +
    `?searchCriteria.status=${status}&$top=${top}&$skip=${skip}&api-version=7.1`;
  const data = await azureGet<{ value?: AzPrRaw[] }>(url, headers);
  return data ? (data.value ?? []) : null;
}

const cache = new Map<string, { expires: number; value: Promise<unknown> }>();

/**
 * Shares in-flight and recent results; null results (failed calls) are not kept.
 * Keyed per token, so nobody sees results fetched with someone else's access.
 */
function cached<T>(
  name: string,
  ttlMs: number,
  headers: Record<string, string>,
  load: () => Promise<T | null>,
): Promise<T | null> {
  const owner = createHash("sha256").update(headers.Authorization ?? "").digest("base64url").slice(0, 16);
  const key = `${owner}:${name}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T | null>;
  const value = load().then(
    (v) => {
      if (v === null) cache.delete(key);
      return v;
    },
    (err: unknown) => {
      cache.delete(key);
      throw err;
    },
  );
  cache.set(key, { expires: Date.now() + ttlMs, value });
  return value;
}

/** Active PRs change often; merged/abandoned lists only grow. */
const PR_LIST_TTL_MS = { active: 60_000, completed: 10 * 60_000, abandoned: 10 * 60_000 };

function listAllPrs(
  org: string,
  project: string,
  headers: Record<string, string>,
  status: "active" | "completed" | "abandoned",
): Promise<AzPrRaw[]> {
  return cached(`prs:${org}:${project}:${status}`, PR_LIST_TTL_MS[status], headers, async () => {
    const out: AzPrRaw[] = [];
    for (let skip = 0; skip < MAX_PRS_PER_STATUS; skip += PR_PAGE_SIZE) {
      const page = await listRecentPrs(org, project, headers, status, PR_PAGE_SIZE, skip);
      if (!page) return null;
      out.push(...page);
      if (page.length < PR_PAGE_SIZE) break;
    }
    return out;
  }).then((prs) => prs ?? []);
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function latestBuildForBranch(
  org: string,
  project: string,
  branchRef: string,
  headers: Record<string, string>,
): Promise<{ result: AzureBuildResult; url: string | null } | null> {
  if (!branchRef) return null;
  const url =
    `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_apis/build/builds` +
    `?branchName=${encodeURIComponent(branchRef)}&$top=1&api-version=7.1`;
  const data = await azureGet<{ value?: AzBuildRaw[] }>(url, headers);
  const build = data?.value?.[0];
  if (!build) return null;
  return {
    result: mapBuildResult(build.result),
    url: build._links?.web?.href ?? build.url ?? null,
  };
}

function toPullRequest(
  org: string,
  pr: AzPrRaw,
  build: { result: AzureBuildResult; url: string | null } | null,
): AzurePullRequest {
  const project = pr.repository?.project?.name ?? "Unknown";
  const repo = pr.repository?.name ?? "Unknown";
  return {
    id: pr.pullRequestId,
    title: pr.title,
    status: mapPrStatus(pr.status),
    createdBy: pr.createdBy?.displayName ?? "Unknown",
    sourceBranch: branchShort(pr.sourceRefName),
    targetBranch: branchShort(pr.targetRefName),
    project,
    repository: repo,
    url: webPrUrl(org, project, repo, pr.pullRequestId),
    created: pr.creationDate ?? null,
    closed: pr.closedDate ?? null,
    buildResult: build?.result ?? null,
    buildUrl: build?.url ?? null,
  };
}

async function enrichWithBuilds(
  org: string,
  headers: Record<string, string>,
  prs: AzPrRaw[],
): Promise<AzurePullRequest[]> {
  return mapLimit(prs.slice(0, 15), PROJECT_CONCURRENCY, async (pr) => {
    const project = pr.repository?.project?.name;
    let build = null;
    if (project) {
      // PR validation builds run on the merge ref, not the source branch
      build =
        (await latestBuildForBranch(
          org,
          project,
          `refs/pull/${pr.pullRequestId}/merge`,
          headers,
        )) ??
        (await latestBuildForBranch(
          org,
          project,
          pr.sourceRefName ?? "",
          headers,
        ));
    }
    return toPullRequest(org, pr, build);
  });
}

function mapReviewers(raw: AzReviewerRaw[] | undefined): AzureReviewer[] {
  return (raw ?? [])
    .map((r) => ({
      name: (r.displayName ?? "Unknown").replace(/^\[[^\]]*\]\\/, ""),
      email: r.uniqueName?.includes("@") ? r.uniqueName : null,
      vote: mapVote(r.vote),
      required: Boolean(r.isRequired),
      isGroup: Boolean(r.isContainer),
    }))
    .sort((a, b) => Number(b.required) - Number(a.required));
}

async function loadReview(
  org: string,
  pr: AzPrRaw,
  buildResult: AzureBuildResult | null,
  headers: Record<string, string>,
): Promise<AzurePrReview | null> {
  const project = pr.repository?.project;
  const repoId = pr.repository?.id;
  if (!project?.name || !repoId) return null;

  const api = `https://dev.azure.com/${org}/${encodeURIComponent(project.name)}/_apis`;
  const prUrl = `${api}/git/repositories/${repoId}/pullrequests/${pr.pullRequestId}`;
  const artifactId = `vstfs:///CodeReview/CodeReviewId/${project.id}/${pr.pullRequestId}`;

  const [detail, threads, evaluations] = await Promise.all([
    azureGet<AzPrRaw>(`${prUrl}?api-version=7.1`, headers),
    azureGet<{ value?: AzThreadRaw[] }>(
      `${prUrl}/threads?api-version=7.1`,
      headers,
    ),
    pr.status === "active" && project.id
      ? azureGet<{ value?: AzPolicyEvaluationRaw[] }>(
          `${api}/policy/evaluations?artifactId=${encodeURIComponent(artifactId)}&api-version=7.1-preview.1`,
          headers,
        )
      : null,
  ]);

  const source = detail ?? pr;
  const counts = threads ? countThreads(threads.value ?? []) : null;
  const policies: AzurePolicy[] = Array.from(
    new Map(
      (evaluations?.value ?? [])
        .filter(
          (e) =>
            e.status &&
            e.status !== "notApplicable" &&
            e.configuration?.isBlocking,
        )
        .map((e) => {
          const name =
            e.configuration?.settings?.displayName ||
            e.configuration?.type?.displayName ||
            "Policy";
          const status = e.status ?? "unknown";
          return [`${name}|${status}`, { name, status, blocking: true }];
        }),
    ).values(),
  );

  const review = {
    isDraft: Boolean(source.isDraft),
    mergeStatus: mapMergeStatus(source.mergeStatus),
    reviewers: mapReviewers(source.reviewers),
    unresolvedComments: counts?.unresolved ?? null,
    resolvedComments: counts?.resolved ?? null,
    policies,
    closedBy: source.closedBy?.displayName ?? null,
  };

  return {
    ...review,
    nextStep: describeNextStep({
      ...review,
      status: mapPrStatus(source.status),
      buildResult,
    }),
  };
}

async function enrichWithReviews(
  org: string,
  headers: Record<string, string>,
  prs: AzPrRaw[],
): Promise<AzurePullRequest[]> {
  const limited = [...prs]
    .sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        (b.creationDate ?? "").localeCompare(a.creationDate ?? ""),
    )
    .slice(0, 15);
  const withBuilds = await enrichWithBuilds(org, headers, limited);
  return Promise.all(
    withBuilds.map(async (pr, i) => ({
      ...pr,
      review: await loadReview(org, limited[i], pr.buildResult, headers),
    })),
  );
}

async function collectProjects(
  org: string,
  headers: Record<string, string>,
  configuredProject: string | null,
): Promise<string[]> {
  if (configuredProject) return [configuredProject];
  return listProjects(org, headers);
}

/** Find PRs/builds linked to a Jira issue key (title/branch/description). */
export async function getDevStatusForIssueKey(
  issueKey: string,
): Promise<AzureDevStatus> {
  const config = await getAzureConfig();
  if (!config) {
    return {
      org: "",
      issueKey,
      pullRequests: [],
      configured: false,
      message:
        "Azure DevOps isn't connected. Add your personal access token in Connections.",
    };
  }

  const { org, pat, project } = config;
  const headers = azureHeaders(pat);
  const projects = await collectProjects(org, headers, project);
  const matches: AzPrRaw[] = [];

  await mapLimit(projects, PROJECT_CONCURRENCY, async (proj) => {
    const [active, completed, abandoned] = await Promise.all([
      listAllPrs(org, proj, headers, "active"),
      listAllPrs(org, proj, headers, "completed"),
      listAllPrs(org, proj, headers, "abandoned"),
    ]);
    for (const pr of [...active, ...completed, ...abandoned]) {
      const blob = `${pr.title}\n${pr.sourceRefName ?? ""}\n${pr.targetRefName ?? ""}`;
      if (mentionsKey(blob, issueKey)) {
        matches.push(pr);
      }
    }
  });

  // Dedupe by id
  const unique = Array.from(
    new Map(matches.map((p) => [p.pullRequestId, p])).values(),
  );

  const pullRequests = await enrichWithReviews(org, headers, unique);

  return {
    org,
    issueKey,
    pullRequests,
    configured: true,
    message:
      pullRequests.length === 0
        ? `No Azure PRs found mentioning ${issueKey} in org ${org}.`
        : undefined,
  };
}

const normPerson = (s: string) => s.trim().toLowerCase().replace(/[._\s]+/g, " ");

/**
 * Work emails for people by display name, taken from PR authors and reviewers
 * (the PAT has no identity scope, so this is the only directory available).
 */
export async function findEmailsByName(names: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = Object.fromEntries(names.map((n) => [n, null]));
  const config = await getAzureConfig();
  if (!config || names.length === 0) return out;

  const { org, pat, project } = config;
  const headers = azureHeaders(pat);
  const wanted = new Map(names.map((n) => [normPerson(n), n]));
  const projects = await collectProjects(org, headers, project);

  const note = (displayName?: string, uniqueName?: string) => {
    if (!displayName || !uniqueName?.includes("@")) return;
    const name = wanted.get(normPerson(displayName));
    if (name && !out[name]) out[name] = uniqueName;
  };

  await mapLimit(projects, PROJECT_CONCURRENCY, async (proj) => {
    const [active, completed] = await Promise.all([
      listAllPrs(org, proj, headers, "active"),
      listAllPrs(org, proj, headers, "completed"),
    ]);
    for (const pr of [...(active ?? []), ...(completed ?? [])]) {
      note(pr.createdBy?.displayName, pr.createdBy?.uniqueName);
      for (const r of pr.reviewers ?? []) note(r.displayName, r.uniqueName);
    }
  });
  return out;
}

/** Recent Azure PR activity for a person (by display name / email) and/or their ticket keys. */
export async function getAzureActivityForPerson(options: {
  displayName: string;
  email?: string;
  ticketKeys: string[];
}): Promise<{
  configured: boolean;
  bullets: string[];
  pullRequests: AzurePullRequest[];
  message?: string;
}> {
  const config = await getAzureConfig();
  if (!config) {
    return {
      configured: false,
      bullets: [],
      pullRequests: [],
      message: "Azure DevOps PAT not configured.",
    };
  }

  const { org, pat, project } = config;
  const headers = azureHeaders(pat);
  const projects = await collectProjects(org, headers, project);
  const keySet = new Set(options.ticketKeys.map((k) => k.toUpperCase()));
  const matches: AzPrRaw[] = [];

  await mapLimit(projects, PROJECT_CONCURRENCY, async (proj) => {
    const [active, completed] = await Promise.all([
      listRecentPrs(org, proj, headers, "active", 60),
      listRecentPrs(org, proj, headers, "completed", 60),
    ]);

    for (const pr of [...(active ?? []), ...(completed ?? [])]) {
      const byName = pr.createdBy?.displayName ?? "";
      const byUnique = pr.createdBy?.uniqueName ?? "";
      const blob = `${pr.title}\n${pr.sourceRefName ?? ""}`;
      const byPerson = personMatch(
        options.displayName,
        options.email,
        byName,
        byUnique,
      );
      const byTicket = [...keySet].some((k) => mentionsKey(blob, k));

      // Prefer recent completed for "yesterday", active for "today"
      if (byPerson || byTicket) {
        matches.push(pr);
      }
    }
  });

  const unique = Array.from(
    new Map(matches.map((p) => [p.pullRequestId, p])).values(),
  ).slice(0, 20);

  const pullRequests = await enrichWithBuilds(org, headers, unique);

  const bullets = pullRequests.map((pr) => {
    const build =
      pr.buildResult && pr.buildResult !== "none"
        ? `, build ${pr.buildResult}`
        : "";
    return `Azure PR !${pr.id} [${pr.status}] — ${pr.title} (${pr.sourceBranch} → ${pr.targetBranch}${build})`;
  });

  return {
    configured: true,
    bullets,
    pullRequests,
    message:
      pullRequests.length === 0
        ? "No matching Azure PRs found for this person/tickets."
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// Daily update: which tickets already have a PR raised

/**
 * For each Jira key, the ids of active or completed PRs that mention it (abandoned PRs don't count).
 * Lists each project's PRs once, so checking many tickets costs the same as checking one.
 */
export async function findRaisedPrs(
  issueKeys: string[],
): Promise<{ configured: boolean; byKey: Record<string, number[]> }> {
  const byKey: Record<string, number[]> = Object.fromEntries(issueKeys.map((k) => [k, []]));
  if (issueKeys.length === 0) return { configured: true, byKey };
  const config = await getAzureConfig();
  if (!config) return { configured: false, byKey };

  const { org, pat, project } = config;
  const headers = azureHeaders(pat);
  const projects = await collectProjects(org, headers, project);
  const seen = new Set<string>();

  await mapLimit(projects, PROJECT_CONCURRENCY, async (proj) => {
    const [active, completed] = await Promise.all([
      listAllPrs(org, proj, headers, "active"),
      listAllPrs(org, proj, headers, "completed"),
    ]);
    for (const pr of [...active, ...completed]) {
      const blob = `${pr.title}\n${pr.sourceRefName ?? ""}\n${pr.targetRefName ?? ""}`;
      for (const key of issueKeys) {
        if (!mentionsKey(blob, key) || seen.has(`${key}:${pr.pullRequestId}`)) continue;
        seen.add(`${key}:${pr.pullRequestId}`);
        byKey[key].push(pr.pullRequestId);
      }
    }
  });
  return { configured: true, byKey };
}
