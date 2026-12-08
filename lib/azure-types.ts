export type AzurePrStatus = "active" | "completed" | "abandoned" | "other";
export type AzureBuildResult =
  | "succeeded"
  | "failed"
  | "partiallySucceeded"
  | "canceled"
  | "none"
  | "unknown";

export type AzureMergeStatus =
  | "succeeded"
  | "conflicts"
  | "queued"
  | "failure"
  | "rejectedByPolicy"
  | "unknown";

export type AzureReviewVote =
  | "approved"
  | "approvedWithSuggestions"
  | "noVote"
  | "waitingForAuthor"
  | "rejected";

export interface AzureReviewer {
  name: string;
  email: string | null;
  vote: AzureReviewVote;
  required: boolean;
  isGroup: boolean;
}

export interface AzurePolicy {
  name: string;
  status: string;
  blocking: boolean;
}

export interface AzurePrNextStep {
  tone: "ok" | "warn" | "bad" | "muted";
  text: string;
}

export interface AzurePrReview {
  isDraft: boolean;
  mergeStatus: AzureMergeStatus;
  reviewers: AzureReviewer[];
  /** null when threads could not be read */
  unresolvedComments: number | null;
  resolvedComments: number | null;
  policies: AzurePolicy[];
  closedBy: string | null;
  nextStep: AzurePrNextStep;
}

export interface AzurePullRequest {
  id: number;
  title: string;
  status: AzurePrStatus;
  createdBy: string;
  sourceBranch: string;
  targetBranch: string;
  project: string;
  repository: string;
  url: string;
  created: string | null;
  closed: string | null;
  buildResult: AzureBuildResult | null;
  buildUrl: string | null;
  /** Only loaded for ticket lookups */
  review?: AzurePrReview | null;
}

export interface AzureDevStatus {
  org: string;
  issueKey: string | null;
  pullRequests: AzurePullRequest[];
  configured: boolean;
  message?: string;
}

export interface AzureDevStatusApiSuccess {
  azure: AzureDevStatus;
}

export interface AzureDevStatusApiError {
  error: string;
  code?: "MISSING_QUERY" | "CONFIG_ERROR" | "AZURE_ERROR";
}

export type AzureDevStatusApiResponse =
  | AzureDevStatusApiSuccess
  | AzureDevStatusApiError;
