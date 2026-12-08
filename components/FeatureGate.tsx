import Link from "next/link";
import { connectionStatus } from "@/lib/credentials";
import { CONNECTION_LABELS, FEATURES, missingFor, type FeatureId } from "@/lib/features";

const WHY: Record<string, string> = {
  jira: "Sign in with Atlassian again to reconnect Jira.",
  azure: "Add your Azure DevOps personal access token so TRACK can read PRs and the DB project.",
  teams: "Add your Power Automate flow URL so TRACK can send PR links in Teams.",
  cursor: "Add your Cursor API key so TRACK can write the standup summary.",
};

/**
 * Server-side lock for a page: renders the page only when its required
 * connections are ready, otherwise explains what's missing and links to setup.
 */
export default async function FeatureGate({
  feature,
  children,
}: {
  feature: FeatureId;
  children: React.ReactNode;
}) {
  const missing = missingFor(feature, await connectionStatus());
  if (missing.length === 0) return children;

  const { label } = FEATURES[feature];
  return (
    <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
      <div className="rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Can&apos;t open {label} yet</h1>
            <p className="text-sm text-slate-500">
              It needs {missing.map((c) => CONNECTION_LABELS[c]).join(" and ")}, which isn&apos;t connected.
            </p>
          </div>
        </div>
        <ul className="mt-5 space-y-3">
          {missing.map((c) => (
            <li key={c} className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">{CONNECTION_LABELS[c]}</p>
              <p className="mt-0.5">{WHY[c]}</p>
            </li>
          ))}
        </ul>
        <Link
          href={missing[0] === "jira" ? "/login" : `/setup#${missing[0]}`}
          className="mt-5 inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500"
        >
          {missing[0] === "jira" ? "Sign in" : `Set up ${CONNECTION_LABELS[missing[0]]}`}
        </Link>
      </div>
    </main>
  );
}
