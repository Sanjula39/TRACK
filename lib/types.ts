export type StatusCategoryKey = "new" | "indeterminate" | "done" | "undefined";

export interface JiraTask {
  id: string;
  key: string;
  summary: string;
  status: string;
  statusCategory: StatusCategoryKey;
  dueDate: string | null;
  priority: string | null;
  url: string;
}

export interface JiraUser {
  displayName: string;
  avatarUrl: string | null;
  accountId: string;
  emailAddress?: string;
}

export interface CategorizedTasks {
  overdue: JiraTask[];
  currentFocus: JiraTask[];
  upcoming: JiraTask[];
}

export interface WorkloadStats {
  totalActive: number;
  overdue: number;
  dueToday: number;
}

export interface TasksApiSuccess {
  user: JiraUser;
  tasks: CategorizedTasks;
  stats: WorkloadStats;
}

export interface TasksApiError {
  error: string;
  code?: "MISSING_ASSIGNEE" | "USER_NOT_FOUND" | "CONFIG_ERROR" | "JIRA_ERROR";
}

export type TasksApiResponse = TasksApiSuccess | TasksApiError;
