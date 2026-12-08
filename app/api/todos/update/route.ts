import { NextRequest, NextResponse } from "next/server";
import { findRaisedPrs } from "@/lib/azure-devops";
import { getJiraAccess } from "@/lib/credentials";
import { jiraSearch } from "@/lib/jira-resolve";
import { mapIssueToTask } from "@/lib/jira";
import { todoOwner } from "@/lib/todo-owner";
import { dayList, isDate } from "@/lib/todo-store";
import type { UpdateResponse, UpdateTask } from "@/lib/daily-update";

export const runtime = "nodejs";

/** Everything on one day's list, with live Jira status and whether a PR has been raised. */
export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date");
  if (!isDate(date)) return NextResponse.json({ error: "Pick a day." }, { status: 400 });
  const me = await todoOwner();
  if (!me) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  const { items } = dayList(me.id, date);
  const keys = [...new Set(items.map((i) => i.issueKey).filter((k): k is string => Boolean(k)))];

  const [jiraResult, azureResult] = await Promise.all([
    (async () => {
      if (keys.length === 0) return { state: "ok" as const, byKey: new Map<string, ReturnType<typeof mapIssueToTask>>() };
      const jira = await getJiraAccess();
      if (!jira) return { state: "off" as const, byKey: new Map() };
      try {
        const data = await jiraSearch(
          jira.api,
          jira.headers,
          `key in (${keys.join(",")})`,
          ["summary", "status", "statusCategory", "duedate", "priority"],
          keys.length,
        );
        const tasks = (data.issues ?? []).map((issue) => mapIssueToTask(issue, jira.site));
        return { state: "ok" as const, byKey: new Map(tasks.map((t) => [t.key, t])) };
      } catch (err) {
        console.error("[todos/update] Jira lookup failed:", err);
        return { state: "failed" as const, byKey: new Map() };
      }
    })(),
    (async () => {
      try {
        const res = await findRaisedPrs(keys);
        return { state: res.configured ? ("ok" as const) : ("off" as const), byKey: res.byKey };
      } catch (err) {
        console.error("[todos/update] Azure lookup failed:", err);
        return { state: "failed" as const, byKey: {} as Record<string, number[]> };
      }
    })(),
  ]);

  const tasks: UpdateTask[] = items.map((item) => {
    const issue = item.issueKey ? jiraResult.byKey.get(item.issueKey) : undefined;
    return {
      id: item.id,
      issueKey: item.issueKey,
      url: issue?.url ?? item.issueUrl,
      details: issue?.summary ?? item.text,
      done: item.done,
      jiraStatus: issue?.status ?? null,
      statusCategory: issue?.statusCategory ?? null,
      dueDate: issue?.dueDate ?? null,
      prIds: item.issueKey ? (azureResult.byKey[item.issueKey] ?? []) : [],
    };
  });

  return NextResponse.json({
    date,
    tasks,
    jira: jiraResult.state,
    azure: azureResult.state,
  } satisfies UpdateResponse);
}
