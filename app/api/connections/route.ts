import { NextRequest, NextResponse } from "next/server";
import { currentUser, normaliseAzureOrg, signInEnabled } from "@/lib/credentials";
import { seal, updateUser } from "@/lib/user-store";

export const runtime = "nodejs";

type Kind = "azure" | "teams" | "cursor";
const KINDS: Kind[] = ["azure", "teams", "cursor"];

const ORG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,49}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Power Automate HTTP trigger hosts */
const FLOW_HOST_RE = /(^|\.)(logic\.azure\.com|powerplatform\.com|powerautomate\.com)$/i;

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function azureCheck(url: string, pat: string): Promise<number> {
  const res = await fetch(url, {
    headers: { Authorization: `Basic ${Buffer.from(`:${pat}`).toString("base64")}`, Accept: "application/json" },
    cache: "no-store",
    redirect: "manual",
  });
  return res.status;
}

/** Proves the PAT works for this org (and project) and can read code (PRs, DB project files). */
async function verifyAzure(org: string, project: string | null, pat: string): Promise<string | null> {
  const base = `https://dev.azure.com/${encodeURIComponent(org)}`;
  const projects = await azureCheck(`${base}/_apis/projects?$top=1&api-version=7.1`, pat);
  if (projects === 401 || projects === 203 || projects === 302) {
    return "Azure DevOps didn't accept that token. Check it was copied fully and hasn't expired.";
  }
  if (projects === 404) return `Organization "${org}" wasn't found.`;
  if (projects === 403) return "The token works but can't list projects. Give it the Project and Team (Read) scope.";
  if (projects !== 200) return `Azure DevOps returned HTTP ${projects}. Try again.`;

  if (project) {
    const one = await azureCheck(`${base}/_apis/projects/${encodeURIComponent(project)}?api-version=7.1`, pat);
    if (one !== 200) return `Project "${project}" wasn't found, or the token can't see it.`;
  }
  const repos = await azureCheck(`${base}/_apis/git/repositories?$top=1&api-version=7.1`, pat);
  if (repos !== 200) return "The token works but can't read code. Give it the Code (Read) scope.";
  return null;
}

/** Save one connection after checking it. Sign-in mode only. */
export async function POST(request: NextRequest) {
  if (!signInEnabled()) return fail("Keys come from .env.local in single-user mode.");
  const user = await currentUser();
  if (!user) return fail("Sign in first.", 401);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = body?.kind as Kind;
  if (!KINDS.includes(kind)) return fail("Unknown connection.");
  const str = (key: string, max = 500) => (typeof body?.[key] === "string" ? (body[key] as string).trim().slice(0, max) : "");
  const now = new Date().toISOString();

  if (kind === "azure") {
    const org = normaliseAzureOrg(str("org"));
    const project = str("project", 100) || null;
    const pat = str("pat", 200);
    const expiresOn = str("expiresOn", 10) || null;
    if (!ORG_RE.test(org)) return fail("Enter your Azure DevOps organization: the name after dev.azure.com/.");
    if (pat.length < 20) return fail("Paste the full personal access token.");
    if (expiresOn && !DATE_RE.test(expiresOn)) return fail("Expiry must be a date.");
    const problem = await verifyAzure(org, project, pat);
    if (problem) return fail(problem);
    updateUser(user.accountId, (u) => ({ ...u, azure: { org, project, pat: seal(pat), expiresOn, verifiedAt: now } }));
  }

  if (kind === "teams") {
    const flowUrl = str("flowUrl", 2000);
    let url: URL;
    try {
      url = new URL(flowUrl);
    } catch {
      return fail("Paste the full HTTP URL from your Power Automate flow.");
    }
    if (url.protocol !== "https:" || !FLOW_HOST_RE.test(url.hostname)) {
      return fail("That doesn't look like a Power Automate flow URL.");
    }
    updateUser(user.accountId, (u) => ({ ...u, teams: { flowUrl: seal(flowUrl), savedAt: now } }));
  }

  if (kind === "cursor") {
    const apiKey = str("apiKey", 300);
    if (apiKey.length < 20 || /\s/.test(apiKey)) return fail("Paste the full Cursor API key.");
    updateUser(user.accountId, (u) => ({ ...u, cursor: { apiKey: seal(apiKey), savedAt: now } }));
  }

  return NextResponse.json({ ok: true });
}

/** Remove one saved connection. */
export async function DELETE(request: NextRequest) {
  if (!signInEnabled()) return fail("Keys come from .env.local in single-user mode.");
  const user = await currentUser();
  if (!user) return fail("Sign in first.", 401);
  const kind = request.nextUrl.searchParams.get("kind") as Kind;
  if (!KINDS.includes(kind)) return fail("Unknown connection.");
  updateUser(user.accountId, (u) => {
    const next = { ...u };
    delete next[kind];
    return next;
  });
  return NextResponse.json({ ok: true });
}
