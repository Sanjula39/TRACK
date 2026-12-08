import type {
  AzureBuildResult,
  AzureMergeStatus,
  AzurePolicy,
  AzurePrNextStep,
  AzurePrStatus,
  AzureReviewer,
  AzureReviewVote,
} from "./azure-types";

export function mapVote(vote: number | undefined): AzureReviewVote {
  if (vote === undefined || vote === 0) return "noVote";
  if (vote >= 10) return "approved";
  if (vote > 0) return "approvedWithSuggestions";
  if (vote <= -10) return "rejected";
  return "waitingForAuthor";
}

export function mapMergeStatus(status: string | undefined): AzureMergeStatus {
  if (
    status === "succeeded" ||
    status === "conflicts" ||
    status === "queued" ||
    status === "failure" ||
    status === "rejectedByPolicy"
  ) {
    return status;
  }
  return "unknown";
}

interface ThreadLike {
  status?: string;
  isDeleted?: boolean;
  comments?: Array<{ commentType?: string; isDeleted?: boolean }>;
}

/** Counts human review threads; system threads (votes, pushes) are ignored. */
export function countThreads(threads: ThreadLike[]): {
  unresolved: number;
  resolved: number;
} {
  let unresolved = 0;
  let resolved = 0;
  for (const t of threads) {
    if (t.isDeleted || !t.status) continue;
    const human = t.comments?.some(
      (c) => c.commentType === "text" && !c.isDeleted,
    );
    if (!human) continue;
    if (t.status === "active" || t.status === "pending") unresolved += 1;
    else resolved += 1;
  }
  return { unresolved, resolved };
}

function names(reviewers: AzureReviewer[]): string {
  return reviewers.map((r) => r.name).join(", ");
}

export function describeNextStep(pr: {
  status: AzurePrStatus;
  isDraft: boolean;
  mergeStatus: AzureMergeStatus;
  reviewers: AzureReviewer[];
  unresolvedComments: number | null;
  policies: AzurePolicy[];
  buildResult: AzureBuildResult | null;
  closedBy: string | null;
}): AzurePrNextStep {
  const by = pr.closedBy ? ` by ${pr.closedBy}` : "";
  if (pr.status === "completed") {
    return { tone: "ok", text: `Merged${by}` };
  }
  if (pr.status === "abandoned") {
    return { tone: "muted", text: `Abandoned${by}` };
  }
  if (pr.isDraft) {
    return { tone: "muted", text: "Draft — not published for review yet" };
  }
  if (pr.mergeStatus === "conflicts") {
    return { tone: "bad", text: "Merge conflicts — author must resolve them" };
  }
  if (pr.mergeStatus === "failure") {
    return { tone: "bad", text: "Merge check failed" };
  }

  const rejected = pr.reviewers.filter((r) => r.vote === "rejected");
  if (rejected.length > 0) {
    return { tone: "bad", text: `Rejected by ${names(rejected)}` };
  }
  if (pr.buildResult === "failed") {
    return { tone: "bad", text: "Latest build failed" };
  }

  const waiting = pr.reviewers.filter((r) => r.vote === "waitingForAuthor");
  if (waiting.length > 0) {
    return {
      tone: "warn",
      text: `Waiting for author — requested by ${names(waiting)}`,
    };
  }
  if (pr.unresolvedComments) {
    const n = pr.unresolvedComments;
    return {
      tone: "warn",
      text: `${n} unresolved comment${n === 1 ? "" : "s"}`,
    };
  }

  const pendingRequired = pr.reviewers.filter(
    (r) => r.required && r.vote === "noVote",
  );
  if (pendingRequired.length > 0) {
    return {
      tone: "warn",
      text: `Waiting for approval from ${names(pendingRequired)}`,
    };
  }

  const blocking = pr.policies.filter(
    (p) => p.blocking && p.status !== "approved",
  );
  if (blocking.length > 0) {
    return {
      tone: "warn",
      text: `Waiting on policy: ${blocking.map((p) => p.name).join(", ")}`,
    };
  }

  if (pr.reviewers.length === 0) {
    return { tone: "warn", text: "No reviewers assigned" };
  }
  const approved = pr.reviewers.some(
    (r) => r.vote === "approved" || r.vote === "approvedWithSuggestions",
  );
  if (!approved) {
    return {
      tone: "warn",
      text: `Waiting for review from ${names(pr.reviewers)}`,
    };
  }
  return { tone: "ok", text: "Approved — ready to complete" };
}
