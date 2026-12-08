"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ApprovalPanel from "@/components/ApprovalPanel";
import TicketKeyInput from "@/components/TicketKeyInput";
import { ISSUE_KEY_RE } from "@/lib/issue-key";
import type { IssueApiResponse, IssueDetail } from "@/lib/issue-types";
import type {
  AzureDevStatusApiResponse,
  AzurePrNextStep,
  AzurePullRequest,
} from "@/lib/azure-types";

interface Loaded {
  issue: IssueDetail;
  prs: AzurePullRequest[];
  azureMessage: string | null;
}

const TONE: Record<AzurePrNextStep["tone"], string> = {
  ok: "text-emerald-700",
  warn: "text-amber-700",
  bad: "text-rose-700",
  muted: "text-slate-500",
};

export default function PostPr() {
  return (
    <Suspense fallback={<Skeleton />}>
      <PostPrContent />
    </Suspense>
  );
}

function PostPrContent() {
  const key = useSearchParams().get("key")?.trim().toUpperCase() ?? "";
  return <PostPrLookup key={key} issueKey={key} />;
}

function PostPrLookup({ issueKey }: { issueKey: string }) {
  const router = useRouter();
  const [input, setInput] = useState(issueKey);
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(Boolean(issueKey));
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<number> | null>(null);

  useEffect(() => {
    if (!issueKey) return;
    let cancelled = false;

    void (async () => {
      try {
        const [issueRes, azureRes] = await Promise.all([
          fetch(`/api/jira/issue?issueKey=${encodeURIComponent(issueKey)}`),
          fetch(`/api/azure/dev-status?issueKey=${encodeURIComponent(issueKey)}`),
        ]);
        const issue = (await issueRes.json()) as IssueApiResponse;
        const azure = (await azureRes.json()) as AzureDevStatusApiResponse;
        if (cancelled) return;
        if (!issueRes.ok || "error" in issue) {
          setError("error" in issue ? issue.error : "Could not load this ticket.");
          return;
        }
        const ok = azureRes.ok && !("error" in azure);
        setData({
          issue: issue.issue,
          prs: ok ? azure.azure.pullRequests.filter((pr) => pr.status === "active") : [],
          azureMessage: ok
            ? azure.azure.configured
              ? null
              : (azure.azure.message ?? "Azure DevOps isn't configured.")
            : "Could not load PRs from Azure DevOps.",
        });
      } catch {
        if (!cancelled) setError("Unable to reach the server. Please try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [issueKey]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const key = input.trim().toUpperCase();
    if (!ISSUE_KEY_RE.test(key)) {
      setError("Use a ticket number like PROJ-1310.");
      return;
    }
    router.push(`/post-pr?key=${encodeURIComponent(key)}`);
  }

  const prs = data?.prs ?? [];
  const selectedIds = picked ?? new Set(prs.map((pr) => pr.id));
  const selected = prs.filter((pr) => selectedIds.has(pr.id));

  function toggle(id: number) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-10 sm:px-6">
      <section className="text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Post PR
        </h1>
        <p className="mt-2 text-sm text-slate-600 sm:text-base">
          Ask for approval on your open PRs in Jira and Teams.
        </p>

        <form
          onSubmit={handleSubmit}
          className="relative mt-6 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-200/60 transition focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-100"
        >
          <TicketKeyInput
            value={input}
            onChange={setInput}
            onPick={(key) => router.push(`/post-pr?key=${encodeURIComponent(key)}`)}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            suppressHydrationWarning
          >
            {loading ? "Searching…" : "Find PRs"}
          </button>
        </form>
      </section>

      <div className="mt-8">
        {loading && <Skeleton />}

        {!loading && error && (
          <p
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
          >
            {error}
          </p>
        )}

        {!loading && data && (
          <section className="animate-fade-in rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={data.issue.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-sm font-bold text-indigo-700 hover:underline"
              >
                {data.issue.key}
              </a>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {data.issue.status}
              </span>
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900">{data.issue.summary}</h2>

            {data.azureMessage ? (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                {data.azureMessage}
              </p>
            ) : prs.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                No open PRs for {data.issue.key}. Merged and abandoned PRs aren&apos;t shown here.
              </p>
            ) : (
              <>
                <p className="mt-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Open PRs
                </p>
                <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {prs.map((pr) => (
                    <li key={pr.id}>
                      <label className="flex cursor-pointer items-start gap-3 px-3 py-3 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(pr.id)}
                          onChange={() => toggle(pr.id)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
                        />
                        <span className="min-w-0 flex-1">
                          <a
                            href={pr.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="break-words text-sm font-semibold text-indigo-700 hover:underline"
                          >
                            !{pr.id} — {pr.title}
                          </a>
                          <span className="mt-0.5 block break-words text-xs text-slate-500">
                            {pr.repository} → {pr.targetBranch}
                            {pr.created ? ` · raised ${new Date(pr.created).toLocaleDateString()}` : ""}
                          </span>
                          {pr.review && (
                            <span className={`mt-1 block text-xs font-medium ${TONE[pr.review.nextStep.tone]}`}>
                              {pr.review.nextStep.text}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>

                {selected.length > 0 ? (
                  <ApprovalPanel
                    key={[...selectedIds].sort().join(",")}
                    issueKey={data.issue.key}
                    issueUrl={data.issue.url}
                    prs={selected}
                  />
                ) : (
                  <p className="mt-4 text-sm text-slate-500">Tick at least one PR.</p>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading PRs" className="space-y-3">
      <div className="skeleton h-24 rounded-2xl" />
      <div className="skeleton h-48 rounded-2xl" />
    </div>
  );
}
