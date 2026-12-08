"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import TicketDetail from "@/components/TicketDetail";
import TicketKeyInput from "@/components/TicketKeyInput";
import { ISSUE_KEY_RE } from "@/lib/issue-key";
import type { IssueApiResponse, IssueDetail } from "@/lib/issue-types";

export default function TicketSearch() {
  return (
    <Suspense fallback={<TicketSkeleton />}>
      <TicketSearchContent />
    </Suspense>
  );
}

function TicketSearchContent() {
  const keyParam = useSearchParams().get("key")?.trim().toUpperCase() ?? "";
  return <TicketLookup key={keyParam} issueKey={keyParam} />;
}

function TicketLookup({ issueKey }: { issueKey: string }) {
  const router = useRouter();
  const [input, setInput] = useState(issueKey);
  const [ticket, setTicket] = useState<IssueDetail | null>(null);
  const [loading, setLoading] = useState(Boolean(issueKey));
  const [error, setError] = useState<{ title: string; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (!issueKey) return;
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch(
          `/api/jira/issue?issueKey=${encodeURIComponent(issueKey)}`,
        );
        const data = (await res.json()) as IssueApiResponse;
        if (cancelled) return;
        if (!res.ok || "error" in data) {
          const err = data as { error?: string; code?: string };
          setError({
            title: err.code === "NOT_FOUND" ? "Ticket not found" : "Unable to load",
            text: err.error ?? "Could not load this ticket.",
          });
          return;
        }
        setTicket(data.issue);
      } catch {
        if (!cancelled) {
          setError({
            title: "Unable to load",
            text: "Unable to reach the server. Please try again.",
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

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const key = input.trim().toUpperCase();
    if (!key) return;
    if (!ISSUE_KEY_RE.test(key)) {
      setTicket(null);
      setError({
        title: "Check the ticket number",
        text: "Use a ticket number like PROJ-1310.",
      });
      return;
    }
    router.push(`/tickets?key=${encodeURIComponent(key)}`);
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
      <section className="mx-auto max-w-2xl text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Ticket Search
        </h1>
        <p className="mt-2 text-sm text-slate-600 sm:text-base">
          Enter a ticket number to see its status and pull requests.
        </p>

        <form
          onSubmit={handleSubmit}
          className="relative mt-6 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-200/60 transition focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-100"
        >
          <TicketKeyInput
            value={input}
            onChange={setInput}
            onPick={(key) => router.push(`/tickets?key=${encodeURIComponent(key)}`)}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            suppressHydrationWarning
          >
            {loading ? "Searching…" : "Search"}
          </button>
        </form>
      </section>

      <div className="mt-10">
        {loading && <TicketSkeleton />}

        {!loading && error && (
          <div
            role="alert"
            className="animate-fade-in mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 px-6 py-5"
          >
            <p className="font-semibold text-rose-900">{error.title}</p>
            <p className="mt-1 text-sm text-rose-700">{error.text}</p>
          </div>
        )}

        {!loading && ticket && (
          <TicketDetail
            issue={ticket}
            onViewAssigneeWorkload={(name) =>
              router.push(`/standup?q=${encodeURIComponent(name)}`)
            }
          />
        )}
      </div>
    </main>
  );
}

function TicketSkeleton() {
  return (
    <div className="space-y-5" aria-label="Loading ticket" role="status">
      <div className="skeleton h-44 rounded-2xl" />
      <div className="skeleton h-32 rounded-2xl" />
    </div>
  );
}
