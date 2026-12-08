export interface IssueComment {
  author: string;
  created: string;
  body: string;
}

export interface IssueStatusChange {
  from: string;
  to: string;
  when: string;
  author: string;
}

export interface IssueDetail {
  key: string;
  summary: string;
  description: string;
  status: string;
  statusCategory: string;
  issueType: string | null;
  priority: string | null;
  dueDate: string | null;
  created: string | null;
  updated: string | null;
  url: string;
  assignee: {
    displayName: string;
    avatarUrl: string | null;
    accountId: string | null;
    emailAddress?: string;
  };
  reporter: {
    displayName: string;
    avatarUrl: string | null;
  } | null;
  labels: string[];
  comments: IssueComment[];
  recentStatusChanges: IssueStatusChange[];
}

export interface IssueApiSuccess {
  issue: IssueDetail;
}

export interface IssueApiError {
  error: string;
  code?: "MISSING_KEY" | "INVALID_KEY" | "NOT_FOUND" | "CONFIG_ERROR" | "JIRA_ERROR";
}

export type IssueApiResponse = IssueApiSuccess | IssueApiError;
