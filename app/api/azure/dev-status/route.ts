import { NextRequest, NextResponse } from "next/server";
import {
  getAzureActivityForPerson,
  getDevStatusForIssueKey,
} from "@/lib/azure-devops";
import { ISSUE_KEY_RE } from "@/lib/issue-key";
import { getAzureConfig } from "@/lib/credentials";
import type { AzureDevStatusApiResponse } from "@/lib/azure-types";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const issueKey = request.nextUrl.searchParams.get("issueKey")?.trim();
  const author = request.nextUrl.searchParams.get("author")?.trim();
  const email = request.nextUrl.searchParams.get("email")?.trim();
  const keysParam = request.nextUrl.searchParams.get("ticketKeys")?.trim();

  if (!issueKey && !author) {
    return NextResponse.json(
      {
        error: "Pass ?issueKey=PROJ-105 or ?author=Display Name",
        code: "MISSING_QUERY",
      } satisfies AzureDevStatusApiResponse,
      { status: 400 },
    );
  }

  try {
    if (issueKey) {
      if (!ISSUE_KEY_RE.test(issueKey)) {
        return NextResponse.json(
          {
            error: "Invalid issue key format.",
            code: "MISSING_QUERY",
          } satisfies AzureDevStatusApiResponse,
          { status: 400 },
        );
      }
      const azure = await getDevStatusForIssueKey(issueKey.toUpperCase());
      return NextResponse.json({ azure } satisfies AzureDevStatusApiResponse);
    }

    const ticketKeys = keysParam
      ? keysParam.split(",").map((k) => k.trim()).filter(Boolean)
      : [];

    const activity = await getAzureActivityForPerson({
      displayName: author!,
      email,
      ticketKeys,
    });

    return NextResponse.json({
      azure: {
        org: (await getAzureConfig())?.org ?? "",
        issueKey: null,
        pullRequests: activity.pullRequests,
        configured: activity.configured,
        message: activity.message,
      },
    } satisfies AzureDevStatusApiResponse);
  } catch (err) {
    console.error("[azure/dev-status] Error:", err);
    return NextResponse.json(
      {
        error: "Failed to query Azure DevOps.",
        code: "AZURE_ERROR",
      } satisfies AzureDevStatusApiResponse,
      { status: 502 },
    );
  }
}
