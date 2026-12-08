export interface StandupTicketInfo {
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  issueType: string | null;
  priority: string | null;
  dueDate: string | null;
  assigneeName: string;
  assigneeAvatar: string | null;
  url: string;
}

export interface StandupTicketBlurb {
  key: string;
  summary: string;
  status: string;
  blurb: string;
  url: string;
}

export interface StandupAiPayload {
  aiSummary: string;
  yesterday: string[];
  today: string[];
  blockers: string;
  ticketSummaries: StandupTicketBlurb[];
  slackText: string;
}

export interface StandupSuccessResponse extends StandupAiPayload {
  mode: "person" | "ticket";
  ticketInfo: StandupTicketInfo;
  tickets: Array<{
    key: string;
    summary: string;
    status: string;
    statusCategory: string;
    priority: string | null;
    updated: string | null;
    url: string;
  }>;
}

export interface StandupErrorResponse {
  error: string;
  code?:
    | "MISSING_KEY"
    | "INVALID_KEY"
    | "NOT_FOUND"
    | "USER_NOT_FOUND"
    | "CONFIG_ERROR"
    | "JIRA_ERROR"
    | "AI_ERROR";
}

export type StandupApiResponse = StandupSuccessResponse | StandupErrorResponse;

export interface StandupIssueContext {
  ticketInfo: StandupTicketInfo;
  description: string;
  comments: Array<{
    author: string;
    created: string;
    body: string;
    highlights: string[];
  }>;
  recentStatusChanges: Array<{
    from: string;
    to: string;
    when: string;
    author: string;
  }>;
  azureActivity: string[];
}

export interface StandupPersonTicketSnippet {
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  priority: string | null;
  updated: string | null;
  dueDate: string | null;
  url: string;
  recentComment: string | null;
}

export interface StandupPersonContext {
  assigneeName: string;
  assigneeAvatar: string | null;
  accountId: string;
  tickets: StandupPersonTicketSnippet[];
  yesterdayWindow: string;
  todayWindow: string;
  /** Azure DevOps PR/build bullets for standup enrichment */
  azureActivity: string[];
}
