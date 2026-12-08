import { currentUser, signInEnabled } from "@/lib/credentials";

/** Whose to-do list a request is for, and the Jira site used for ticket links. */
export async function todoOwner(): Promise<{ id: string; site: string | null } | null> {
  if (!signInEnabled()) {
    const site = process.env.JIRA_DOMAIN?.trim().replace(/^https?:\/\//, "").replace(/\/$/, "") || null;
    return { id: "local", site };
  }
  const user = await currentUser();
  return user ? { id: user.accountId, site: new URL(user.site.url).host } : null;
}
