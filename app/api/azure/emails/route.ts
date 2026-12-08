import { NextRequest, NextResponse } from "next/server";
import { findEmailsByName } from "@/lib/azure-devops";

export const runtime = "nodejs";

/** Work emails for Teams recipients: GET /api/azure/emails?name=A&name=B */
export async function GET(request: NextRequest) {
  const names = [
    ...new Set(
      request.nextUrl.searchParams
        .getAll("name")
        .map((n) => n.trim())
        .filter((n) => n.length > 1 && n.length <= 100),
    ),
  ].slice(0, 30);

  try {
    return NextResponse.json({ emails: await findEmailsByName(names) });
  } catch {
    return NextResponse.json({ error: "Azure lookup failed." }, { status: 502 });
  }
}
