"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AvailabilityApiResponse,
  AvailabilityBand,
  DeveloperAvailability,
} from "@/lib/availability-types";

const BANDS: AvailabilityBand[] = [
  "available",
  "soon",
  "busy",
  "overloaded",
];

const BAND_META: Record<
  AvailabilityBand,
  { title: string; blurb: string; chip: string; border: string; bg: string }
> = {
  available: {
    title: "Available today",
    blurb: "Light WIP — good for new work",
    chip: "bg-emerald-100 text-emerald-800",
    border: "border-emerald-200",
    bg: "from-emerald-50 to-white",
  },
  soon: {
    title: "Free soon",
    blurb: "Wrapping up or waiting on review/QA",
    chip: "bg-sky-100 text-sky-800",
    border: "border-sky-200",
    bg: "from-sky-50 to-white",
  },
  busy: {
    title: "Busy",
    blurb: "Limited spare capacity",
    chip: "bg-amber-100 text-amber-900",
    border: "border-amber-200",
    bg: "from-amber-50 to-white",
  },
  overloaded: {
    title: "Overloaded",
    blurb: "High WIP or overdue — avoid new assigns",
    chip: "bg-rose-100 text-rose-800",
    border: "border-rose-200",
    bg: "from-rose-50 to-white",
  },
};

export default function AvailabilityPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [developers, setDevelopers] = useState<DeveloperAvailability[]>([]);
  const [counts, setCounts] = useState<Record<AvailabilityBand, number>>({
    available: 0,
    soon: 0,
    busy: 0,
    overloaded: 0,
  });
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [filter, setFilter] = useState<AvailabilityBand | "all">("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/jira/availability");
      const data = (await res.json()) as AvailabilityApiResponse;
      if (!res.ok || "error" in data) {
        setError(
          "error" in data ? data.error : "Failed to load availability.",
        );
        setDevelopers([]);
        return;
      }
      setDevelopers(data.developers);
      setCounts(data.counts);
      setGeneratedAt(data.generatedAt);
    } catch {
      setError("Unable to reach the server.");
      setDevelopers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return developers.filter((d) => {
      if (filter !== "all" && d.band !== filter) return false;
      if (!q) return true;
      return (
        d.displayName.toLowerCase().includes(q) ||
        (d.emailAddress?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [developers, filter, query]);

  const grouped = useMemo(() => {
    const map: Record<AvailabilityBand, DeveloperAvailability[]> = {
      available: [],
      soon: [],
      busy: [],
      overloaded: [],
    };
    for (const d of visible) map[d.band].push(d);
    return map;
  }, [visible]);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Developer availability
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              Inferred from active Jira workload: in progress, overdue, due
              soon, and review or QA waits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </section>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {BANDS.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setFilter((f) => (f === b ? "all" : b))}
              aria-pressed={filter === b}
              className={`rounded-2xl border bg-gradient-to-b p-4 text-left shadow-sm transition duration-200 ${BAND_META[b].border} ${BAND_META[b].bg} ${
                filter === b
                  ? "ring-2 ring-indigo-500"
                  : "hover:-translate-y-0.5 hover:shadow-md"
              }`}
            >
              <p className="text-2xl font-bold tabular-nums text-slate-900">
                {counts[b]}
              </p>
              <p className="mt-1 text-sm font-bold text-slate-800">
                {BAND_META[b].title}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {BAND_META[b].blurb}
              </p>
            </button>
          ))}
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by developer name…"
            className="w-full flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
            suppressHydrationWarning
          />
          {filter !== "all" && (
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="text-sm font-semibold text-indigo-700"
            >
              Clear filter
            </button>
          )}
          {generatedAt && (
            <p className="text-xs text-slate-400 sm:ml-auto">
              Updated {new Date(generatedAt).toLocaleString()}
            </p>
          )}
        </div>

        {loading && (
          <div
            role="status"
            aria-label="Scanning active Jira assignments"
            className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="skeleton h-52 rounded-2xl" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 px-6 py-5 text-sm text-rose-800"
          >
            <p className="font-semibold text-rose-900">Couldn’t load board</p>
            <p className="mt-1">{error}</p>
          </div>
        )}

        {!loading && !error && (
          <div className="mt-8 space-y-8">
            {BANDS.map((band) => {
              const list = grouped[band];
              if (filter !== "all" && filter !== band) return null;
              if (list.length === 0) return null;
              const meta = BAND_META[band];
              return (
                <section key={band}>
                  <div className="mb-3 flex items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      {meta.title}
                    </h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.chip}`}
                    >
                      {list.length}
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {list.map((dev) => (
                      <DeveloperCard key={dev.accountId} dev={dev} />
                    ))}
                  </div>
                </section>
              );
            })}

            {visible.length === 0 && (
              <p className="rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-12 text-center text-sm text-slate-500">
                No developers match this filter.
              </p>
            )}
          </div>
        )}
    </main>
  );
}

function DeveloperCard({ dev }: { dev: DeveloperAvailability }) {
  const meta = BAND_META[dev.band];
  const initials = dev.displayName
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <article
      className={`flex flex-col rounded-2xl border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${meta.border}`}
    >
      <div className="flex items-start gap-3">
        {dev.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dev.avatarUrl}
            alt={dev.displayName}
            className="h-11 w-11 rounded-full border border-slate-200 object-cover"
          />
        ) : (
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
            {initials}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-bold text-slate-900">
              {dev.displayName}
            </h3>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${meta.chip}`}
            >
              {dev.band}
            </span>
          </div>
          <p className="mt-1 text-xs leading-snug text-slate-500">
            {dev.reason}
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        <Stat label="Active" value={dev.active} />
        <Stat label="WIP" value={dev.inProgress} />
        <Stat label="Overdue" value={dev.overdue} warn={dev.overdue > 0} />
        <Stat label="Due soon" value={dev.dueSoon + dev.dueToday} />
      </div>

      {dev.focus.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
          {dev.focus.map((t) => (
            <li key={t.key} className="text-xs text-slate-600">
              <a
                href={t.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono font-semibold text-indigo-600 hover:underline"
              >
                {t.key}
              </a>{" "}
              <span className="text-slate-400">·</span> {t.status}
            </li>
          ))}
        </ul>
      )}

      <Link
        href={`/standup?q=${encodeURIComponent(dev.displayName)}`}
        className="mt-4 inline-flex items-center justify-center rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
      >
        Open standup &amp; workload
      </Link>
    </article>
  );
}

function Stat({
  label,
  value,
  warn,
}: {
  label: string;
  value: number;
  warn?: boolean;
}) {
  return (
    <div className="rounded-lg bg-slate-50 px-1 py-1.5">
      <p
        className={`text-sm font-bold tabular-nums ${
          warn ? "text-rose-600" : "text-slate-900"
        }`}
      >
        {value}
      </p>
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
    </div>
  );
}
