import { connectionStatus, currentUser, signInEnabled } from "./credentials";
import type { ConnectionStatus } from "./features";
import { hint } from "./user-store";

/** What the browser may know about the current person. Never includes a key, only its last 4 characters. */
export interface MeSummary {
  mode: "single" | "sign-in";
  user: {
    name: string;
    email: string | null;
    avatarUrl: string | null;
    site: { name: string; url: string };
  } | null;
  connections: ConnectionStatus;
  details: {
    azure: { org: string; project: string | null; expiresOn: string | null; verifiedAt: string; hint: string | null } | null;
    teams: { hint: string | null; savedAt: string } | null;
    cursor: { hint: string | null; savedAt: string } | null;
  } | null;
}

export async function describeMe(): Promise<MeSummary> {
  const [user, connections] = await Promise.all([currentUser(), connectionStatus()]);
  return {
    mode: signInEnabled() ? "sign-in" : "single",
    user: user && {
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl,
      site: { name: user.site.name, url: user.site.url },
    },
    connections,
    details: user && {
      azure: user.azure
        ? {
            org: user.azure.org,
            project: user.azure.project,
            expiresOn: user.azure.expiresOn,
            verifiedAt: user.azure.verifiedAt,
            hint: hint(user.azure.pat),
          }
        : null,
      teams: user.teams ? { hint: hint(user.teams.flowUrl), savedAt: user.teams.savedAt } : null,
      cursor: user.cursor ? { hint: hint(user.cursor.apiKey), savedAt: user.cursor.savedAt } : null,
    },
  };
}
