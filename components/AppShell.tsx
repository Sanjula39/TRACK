"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import TrackLogo from "@/components/TrackLogo";
import { CONNECTIONS_CHANGED, CONNECTION_LABELS, missingFor, type FeatureId } from "@/lib/features";
import type { MeSummary } from "@/lib/me";

const NAV: Array<{ href: string; label: string; icon: string; feature: FeatureId }> = [
  {
    feature: "today",
    href: "/today",
    label: "Today",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  },
  {
    feature: "availability",
    href: "/availability",
    label: "Availability",
    icon: "M17 20h5v-2a4 4 0 00-5-3.87M9 20H4v-2a4 4 0 015-3.87m8-4.13a3 3 0 11-6 0 3 3 0 016 0zM9 7a3 3 0 11-6 0 3 3 0 016 0z",
  },
  {
    feature: "standup",
    href: "/standup",
    label: "Standup",
    icon: "M8 10h8M8 14h5m-8 6l3-3h11a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v14z",
  },
  {
    feature: "tickets",
    href: "/tickets",
    label: "Ticket Search",
    icon: "M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z",
  },
  {
    feature: "post-pr",
    href: "/post-pr",
    label: "Post PR",
    icon: "M12 19l9 2-9-18-9 18 9-2zm0 0v-8",
  },
];

/** Who is signed in and which connections are ready; refreshed when keys change. */
function useMe(pathname: string): MeSummary | null {
  const [me, setMe] = useState<MeSummary | null>(null);
  useEffect(() => {
    if (pathname === "/login") return;
    let cancelled = false;
    const load = () =>
      fetch("/api/me", { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<MeSummary>) : null))
        .then((data) => !cancelled && data && setMe(data))
        .catch(() => undefined);
    void load();
    window.addEventListener(CONNECTIONS_CHANGED, load);
    return () => {
      cancelled = true;
      window.removeEventListener(CONNECTIONS_CHANGED, load);
    };
  }, [pathname]);
  return me;
}

function UserMenu({ me }: { me: MeSummary }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!me.user) return null;
  const initials = me.user.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const missingRequired = !me.connections.azure;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Account: ${me.user.name}`}
        className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-indigo-100 text-xs font-bold text-indigo-800 ring-2 ring-white transition hover:ring-indigo-200"
      >
        {me.user.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={me.user.avatarUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
        ) : (
          initials
        )}
        {missingRequired && (
          <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" aria-hidden />
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 text-sm shadow-lg">
          <div className="px-3 py-2">
            <p className="truncate font-semibold text-slate-900">{me.user.name}</p>
            <p className="truncate text-xs text-slate-500">{me.user.email ?? me.user.site.name}</p>
          </div>
          <Link
            href="/setup"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-50"
          >
            Connections
            {missingRequired && <span className="text-xs font-semibold text-amber-700">Setup needed</span>}
          </Link>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="w-full rounded-lg px-3 py-2 text-left text-slate-700 hover:bg-slate-50">
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const me = useMe(pathname);

  if (pathname === "/login") {
    return (
      <div className="relative flex min-h-screen flex-col">
        <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-slate-50" aria-hidden>
          <div className="absolute -left-32 -top-24 h-[28rem] w-[28rem] rounded-full bg-indigo-200/40 blur-3xl" />
          <div className="absolute -right-24 top-1/3 h-96 w-96 rounded-full bg-sky-200/30 blur-3xl" />
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col">
      <div
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-slate-50"
        aria-hidden
      >
        <div className="absolute -left-32 -top-24 h-[28rem] w-[28rem] rounded-full bg-indigo-200/40 blur-3xl" />
        <div className="absolute -right-24 top-1/3 h-96 w-96 rounded-full bg-sky-200/30 blur-3xl" />
      </div>

      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/availability" className="flex min-w-0 items-center gap-3">
            <TrackLogo className="h-9 w-9 shrink-0 drop-shadow-md" />
            <span className="hidden min-w-0 flex-col leading-tight sm:flex">
              <span className="text-sm font-extrabold tracking-[0.18em] text-slate-900">TRACK</span>
              <span className="truncate text-[10px] font-medium text-slate-500">
                Tickets · Reviews · Availability · Comments · Knowledge
              </span>
            </span>
          </Link>

          <nav
            aria-label="Main"
            className="flex items-center gap-1 rounded-2xl border border-slate-200/80 bg-slate-100/70 p-1"
          >
            {NAV.map((item) => {
              const active = pathname.startsWith(item.href);
              const missing = me ? missingFor(item.feature, me.connections) : [];
              const locked = missing.length > 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-label={locked ? `${item.label} (needs ${missing.map((c) => CONNECTION_LABELS[c]).join(", ")})` : item.label}
                  title={locked ? `Needs ${missing.map((c) => CONNECTION_LABELS[c]).join(" and ")}` : undefined}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                  }`}
                >
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d={item.icon}
                    />
                  </svg>
                  <span className={`hidden sm:inline ${locked && !active ? "opacity-60" : ""}`}>{item.label}</span>
                  {locked && (
                    <svg className="h-3 w-3 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                    </svg>
                  )}
                </Link>
              );
            })}
          </nav>
          {me?.mode === "sign-in" && <UserMenu me={me} />}
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="space-y-1 border-t border-slate-200/70 py-5 text-center text-xs text-slate-400">
        <p>TRACK · Tickets, Reviews, Availability, Comments, Knowledge · Credentials stay server-side</p>
        <p>© {new Date().getFullYear()} Sanjula Ranasinghe. All rights reserved.</p>
      </footer>
    </div>
  );
}
