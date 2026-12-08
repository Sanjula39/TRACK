"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SearchBar from "@/components/SearchBar";
import UserBanner from "@/components/UserBanner";
import ResultsTabs from "@/components/ResultsTabs";
import { ISSUE_KEY_RE } from "@/lib/issue-key";
import type { TasksApiResponse, TasksApiSuccess } from "@/lib/types";
import type {
  StandupApiResponse,
  StandupSuccessResponse,
} from "@/lib/standup-types";

const QUICK_TRY = ["Suraj Lakshitha"];

type Mode = "idle" | "person";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
        </div>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}

function HomePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qParam = searchParams.get("q");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>("idle");
  const [loading, setLoading] = useState(false);
  const [loadingStandup, setLoadingStandup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [standupError, setStandupError] = useState<string | null>(null);
  const [workload, setWorkload] = useState<TasksApiSuccess | null>(null);
  const [standup, setStandup] = useState<StandupSuccessResponse | null>(null);
  const [lastQuery, setLastQuery] = useState("");
  const [copied, setCopied] = useState(false);

  const resetResults = () => {
    setError(null);
    setErrorCode(null);
    setStandupError(null);
    setWorkload(null);
    setStandup(null);
    setCopied(false);
  };

  const searchPerson = useCallback(async (q: string) => {
    setMode("person");
    setLoading(true);
    setLoadingStandup(false);

    try {
      const tasksRes = await fetch(
        `/api/jira/tasks?assignee=${encodeURIComponent(q)}`,
      );
      const tasksData = (await tasksRes.json()) as TasksApiResponse;

      if (!tasksRes.ok || "error" in tasksData) {
        const err = tasksData as { error: string; code?: string };
        setError(err.error ?? "Something went wrong.");
        setErrorCode(err.code ?? null);
        setLoading(false);
        return;
      }

      setWorkload(tasksData);
      setLoading(false);

      setLoadingStandup(true);
      try {
        const standupRes = await fetch(
          `/api/standup?q=${encodeURIComponent(tasksData.user.displayName)}`,
        );
        const standupData = (await standupRes.json()) as StandupApiResponse;

        if (!standupRes.ok || "error" in standupData) {
          const err = standupData as { error: string };
          setStandupError(err.error ?? "Could not generate standup summary.");
        } else {
          setStandup(standupData);
        }
      } catch {
        setStandupError("Unable to generate standup. Please try again.");
      } finally {
        setLoadingStandup(false);
      }
    } catch {
      setError("Unable to reach the server. Please try again.");
      setErrorCode(null);
      setLoading(false);
      setLoadingStandup(false);
    }
  }, []);

  const search = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!q) return;

      if (ISSUE_KEY_RE.test(q)) {
        router.push(`/tickets?key=${encodeURIComponent(q.toUpperCase())}`);
        return;
      }

      setQuery(q);
      setLastQuery(q);
      resetResults();
      await searchPerson(q);
    },
    [router, searchPerson],
  );

  useEffect(() => {
    const q = qParam?.trim();
    if (q) void search(q);
  }, [qParam, search]);

  async function copySlack() {
    if (!standup?.slackText) return;
    try {
      await navigator.clipboard.writeText(standup.slackText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setStandupError(
        "Could not copy to clipboard. Copy the daily update text manually.",
      );
    }
  }

  const busy = loading || loadingStandup;

  return (
    <>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
        <section className="mx-auto max-w-3xl text-center">
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Standup &amp; workload
          </h1>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">
            Search a team member to generate their daily update and see their
            workload.
          </p>

          <div className="mt-6 text-left">
            <SearchBar
              value={query}
              onChange={setQuery}
              onSearch={search}
              loading={busy}
              placeholder="Name or email (e.g. Suraj Lakshitha)…"
              submitLabel="Search"
            />
          </div>

          <div className="mt-5">
            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Quick Try
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {QUICK_TRY.map((name) => (
                <button
                  key={name}
                  type="button"
                  disabled={busy}
                  onClick={() => void search(name)}
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                  suppressHydrationWarning
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        </section>

        <div className="mt-12 space-y-6">
          {loading && (
            <div className="animate-fade-in flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-12 shadow-sm">
              <span className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
              <p className="text-sm font-medium text-slate-600">
                Looking up{" "}
                <span className="font-semibold text-slate-900">{lastQuery}</span>{" "}
                in Jira…
              </p>
            </div>
          )}

          {!loading && error && (
            <div
              role="alert"
              className="animate-fade-in rounded-2xl border border-rose-200 bg-rose-50 px-6 py-5 shadow-sm"
            >
              <p className="font-semibold text-rose-900">
                {errorCode === "NOT_FOUND" || errorCode === "USER_NOT_FOUND"
                  ? "Not found"
                  : "Unable to load"}
              </p>
              <p className="mt-1 text-sm text-rose-700">{error}</p>
            </div>
          )}

          {!loading && mode === "person" && workload && (
            <>
              <UserBanner user={workload.user} stats={workload.stats} />
              <ResultsTabs
                workload={workload}
                standup={standup}
                loadingStandup={loadingStandup}
                standupError={standupError}
                onCopy={() => void copySlack()}
                copied={copied}
              />
            </>
          )}

          {!loading && mode === "idle" && !error && (
            <div className="animate-fade-in rounded-2xl border border-dashed border-slate-200 bg-white/60 px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-500">
                Search a name to see their standup and workload.
              </p>
            </div>
          )}
        </div>
      </main>

      {copied && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 animate-fade-in rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-lg"
        >
          Copied daily developer update
        </div>
      )}
    </>
  );
}
