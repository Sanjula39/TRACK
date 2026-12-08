export type AvailabilityBand =
  | "available"
  | "soon"
  | "busy"
  | "overloaded";

export interface DeveloperFocusTicket {
  key: string;
  summary: string;
  status: string;
  dueDate: string | null;
  url: string;
}

export interface DeveloperAvailability {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  emailAddress?: string;
  band: AvailabilityBand;
  score: number;
  reason: string;
  active: number;
  inProgress: number;
  overdue: number;
  dueToday: number;
  dueSoon: number;
  waiting: number;
  focus: DeveloperFocusTicket[];
}

export interface AvailabilityApiSuccess {
  generatedAt: string;
  developers: DeveloperAvailability[];
  counts: Record<AvailabilityBand, number>;
}

export interface AvailabilityApiError {
  error: string;
  code?: "CONFIG_ERROR" | "JIRA_ERROR";
}

export type AvailabilityApiResponse =
  | AvailabilityApiSuccess
  | AvailabilityApiError;
