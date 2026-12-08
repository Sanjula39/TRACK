import { NextResponse } from "next/server";
import { describeMe } from "@/lib/me";

export const runtime = "nodejs";

/** Who is signed in and which connections are ready (no keys, only their last 4 characters). */
export async function GET() {
  return NextResponse.json(await describeMe());
}
