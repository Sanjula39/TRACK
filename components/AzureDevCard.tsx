"use client";

import { useEffect, useState } from "react";
import type {
  AzureDevStatus,
  AzureDevStatusApiResponse,
  AzureMergeStatus,
  AzurePrNextStep,
  AzurePullRequest,
  AzureReviewVote,
} from "@/lib/azure-types";

interface AzureDevCardProps {
  issueKey: string;
}

export default function AzureDevCard({ issueKey }: AzureDevCardProps) {
  const [azure, setAzure] = useState<AzureDevStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    void (async () => {
      try {
        const res = await fetch(
          `/api/azure/dev-status?issueKey=${encodeURIComponent(issueKey)}`,
        );
        const data = (await res.json()) as AzureDevStatusApiResponse;
        if (cancelled) return;
        if (!res.ok || "error" in data) {
          setAzure({
            org: "",
            issueKey,
            pullRequests: [],
            configured: false,
            message:
              "error" in data
                ? data.error
                : "Could not load Azure DevOps status.",
          });
          return;
        }
        setAzure(data.azure);
      } catch {
        if (!cancelled) {
          setAzure({
            org: "",
            issueKey,
            pullRequests: [],
            configured: false,
            message: "Could not reach Azure DevOps API.",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [issueKey]);

  return (
    <section className="animate-fade-in rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Azure DevOps · Development
          </h3>
          <p className="text-xs text-slate-500">
            PRs &amp; builds linked to{" "}
            <span className="font-mono font-semibold text-slate-700">
              {issueKey}
            </span>{" "}
            {azure?.org && (
              <>
                ·{" "}
                <a
                  href={`https://dev.azure.com/${encodeURIComponent(azure.org)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-indigo-600 hover:underline"
                >
                  {azure.org}
                </a>
              </>
            )}
          </p>
        </div>
      </div>

      {loading && (
        <div className="mt-6 flex items-center gap-3 text-sm text-slate-500">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
          Checking Azure DevOps…
        </div>
      )}

      {!loading && azure && !azure.configured && (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          {azure.message ??
            "Connect Azure DevOps in Connections to see PRs here."}
        </p>
      )}

      {!loading && azure?.configured && azure.pullRequests.length === 0 && (
        <p className="mt-4 text-sm text-slate-400">
          {azure.message ?? "No linked pull requests found."}
        </p>
      )}

      {!loading && azure && azure.pullRequests.length > 0 && (
        <ul className="mt-4 space-y-3">
          {azure.pullRequests.map((pr) => (
            <PrRow key={pr.id} pr={pr} />
          ))}
        </ul>
      )}
    </section>
  );
}

type Tone = AzurePrNextStep["tone"];

const STATUS_LABEL: Record<AzurePullRequest["status"], string> = {
  active: "Active",
  completed: "Merged",
  abandoned: "Abandoned",
  other: "Unknown",
};

const VOTE_META: Record<AzureReviewVote, { label: string; tone: Tone }> = {
  approved: { label: "Approved", tone: "ok" },
  approvedWithSuggestions: { label: "Approved with suggestions", tone: "ok" },
  noVote: { label: "No vote yet", tone: "muted" },
  waitingForAuthor: { label: "Waiting for author", tone: "warn" },
  rejected: { label: "Rejected", tone: "bad" },
};

const MERGE_META: Record<AzureMergeStatus, { label: string; tone: Tone }> = {
  succeeded: { label: "No conflicts", tone: "ok" },
  conflicts: { label: "Merge conflicts", tone: "bad" },
  queued: { label: "Merge check running", tone: "muted" },
  failure: { label: "Merge check failed", tone: "bad" },
  rejectedByPolicy: { label: "Merge blocked by policy", tone: "bad" },
  unknown: { label: "Merge status unknown", tone: "muted" },
};

const POLICY_TONE: Record<string, Tone> = {
  approved: "ok",
  rejected: "bad",
  broken: "bad",
  running: "warn",
  queued: "warn",
};

const POLICY_LABEL: Record<string, string> = {
  approved: "passed",
  rejected: "failed",
  broken: "failed",
  running: "pending",
  queued: "pending",
};

const BANNER: Record<Tone, string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warn: "border-amber-200 bg-amber-50 text-amber-900",
  bad: "border-rose-200 bg-rose-50 text-rose-900",
  muted: "border-slate-200 bg-slate-100 text-slate-700",
};

function PrRow({ pr }: { pr: AzurePullRequest }) {
  const review = pr.review;
  const open = pr.status === "active";

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-indigo-200 hover:shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <a
            href={pr.url}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words text-sm font-semibold text-indigo-700 hover:underline"
          >
            !{pr.id} — {pr.title}
          </a>
          <p className="mt-1 break-words text-xs text-slate-500">
            {pr.createdBy} · {pr.repository} ·{" "}
            <span className="font-mono">
              {pr.sourceBranch} → {pr.targetBranch}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Pill
            label={review?.isDraft && open ? "Draft" : STATUS_LABEL[pr.status]}
            tone={
              pr.status === "completed"
                ? "ok"
                : pr.status === "active"
                  ? "warn"
                  : "muted"
            }
          />
          {pr.buildResult && pr.buildResult !== "none" && (
            <a
              href={pr.buildUrl ?? pr.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Pill
                label={`Build ${pr.buildResult}`}
                tone={
                  pr.buildResult === "succeeded"
                    ? "ok"
                    : pr.buildResult === "failed"
                      ? "bad"
                      : "warn"
                }
              />
            </a>
          )}
        </div>
      </div>

      {review && (
        <>
          <p
            className={`mt-3 rounded-lg border px-3 py-2 text-sm font-semibold ${BANNER[review.nextStep.tone]}`}
          >
            {review.nextStep.text}
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {open && (
              <Pill
                label={MERGE_META[review.mergeStatus].label}
                tone={MERGE_META[review.mergeStatus].tone}
              />
            )}
            {review.unresolvedComments !== null && (
              <Pill
                label={`${review.unresolvedComments} unresolved · ${review.resolvedComments ?? 0} resolved`}
                tone={review.unresolvedComments > 0 ? "warn" : "muted"}
              />
            )}
          </div>

          {review.reviewers.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Reviewers
              </p>
              <ul className="mt-1.5 divide-y divide-slate-100">
                {review.reviewers.map((r) => (
                  <li
                    key={r.name}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                  >
                    <span className="min-w-0 break-words text-sm text-slate-800">
                      {r.name}
                      {r.required && (
                        <span className="ml-1.5 text-xs font-medium text-slate-400">
                          Required
                        </span>
                      )}
                      {r.isGroup && (
                        <span className="ml-1.5 text-xs font-medium text-slate-400">
                          Group
                        </span>
                      )}
                    </span>
                    <Pill
                      label={VOTE_META[r.vote].label}
                      tone={VOTE_META[r.vote].tone}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {open && review.policies.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Policies
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {review.policies.map((p, i) => (
                  <Pill
                    key={`${p.name}-${i}`}
                    label={`${p.name}: ${POLICY_LABEL[p.status] ?? p.status}`}
                    tone={POLICY_TONE[p.status] ?? "muted"}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </li>
  );
}

function Pill({ label, tone }: { label: string; tone: Tone }) {
  const cls =
    tone === "ok"
      ? "bg-emerald-100 text-emerald-800"
      : tone === "warn"
        ? "bg-amber-100 text-amber-800"
        : tone === "bad"
          ? "bg-rose-100 text-rose-800"
          : "bg-slate-200 text-slate-700";
  return (
    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {label}
    </span>
  );
}
