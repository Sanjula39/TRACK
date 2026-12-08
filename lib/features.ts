/** Which connections each feature needs. Shared by the menu, page gates and API checks. */

export type Connection = "jira" | "azure" | "teams" | "cursor";

export type FeatureId = "today" | "availability" | "standup" | "tickets" | "post-pr";

export interface FeatureNeeds {
  label: string;
  /** Can't run at all without these */
  needs: Connection[];
  /** Parts of the page switch off without these */
  optional: Connection[];
}

export const FEATURES: Record<FeatureId, FeatureNeeds> = {
  today: { label: "Today", needs: [], optional: ["jira"] },
  availability: { label: "Availability", needs: ["jira"], optional: [] },
  standup: { label: "Standup", needs: ["jira", "cursor"], optional: ["azure"] },
  tickets: { label: "Ticket Search", needs: ["jira"], optional: ["azure"] },
  "post-pr": { label: "Post PR", needs: ["jira", "azure"], optional: ["teams"] },
};

export const CONNECTION_LABELS: Record<Connection, string> = {
  jira: "Jira",
  azure: "Azure DevOps",
  teams: "Teams messages",
  cursor: "AI standup summary",
};

export type ConnectionStatus = Record<Connection, boolean>;

/** Window event fired after keys are saved or removed, so the menu refreshes its locks. */
export const CONNECTIONS_CHANGED = "track:connections-changed";

export function missingFor(feature: FeatureId, status: ConnectionStatus): Connection[] {
  return FEATURES[feature].needs.filter((c) => !status[c]);
}
