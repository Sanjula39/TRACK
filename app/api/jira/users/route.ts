import { NextRequest, NextResponse } from "next/server";
import { getJiraAccess } from "@/lib/credentials";

export const runtime = "nodejs";

interface JiraUserRaw {
  accountId?: string;
  displayName?: string;
  accountType?: string;
  active?: boolean;
  avatarUrls?: { "24x24"?: string };
}

/** People search for the CC picker: GET /api/jira/users?q=male */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ users: [] });

  const jira = await getJiraAccess();
  if (!jira) {
    return NextResponse.json({ error: "Jira isn't connected. Sign in again." }, { status: 500 });
  }

  const res = await fetch(
    `${jira.api}/user/search?query=${encodeURIComponent(q)}&maxResults=20`,
    { headers: jira.headers, cache: "no-store" },
  );
  if (!res.ok) {
    return NextResponse.json({ error: "Jira user search failed." }, { status: 502 });
  }

  const users = ((await res.json()) as JiraUserRaw[])
    .filter((u) => u.accountType === "atlassian" && u.active !== false && u.accountId)
    .slice(0, 8)
    .map((u) => ({
      accountId: u.accountId!,
      displayName: u.displayName ?? "Unknown",
      avatarUrl: u.avatarUrls?.["24x24"] ?? null,
    }));

  return NextResponse.json({ users });
}
