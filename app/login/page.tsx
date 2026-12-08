import type { Metadata } from "next";
import { redirect } from "next/navigation";
import TrackLogo from "@/components/TrackLogo";
import { signInEnabled } from "@/lib/session-token";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to TRACK with your Atlassian account.",
};

const ERRORS: Record<string, string> = {
  denied: "Sign-in was cancelled on the Atlassian page.",
  state: "That sign-in link expired or was opened in another browser. Try again.",
  code: "Atlassian didn't send a sign-in code. Try again.",
  site: "Your Atlassian account doesn't have access to this company's Jira site.",
  config: "TRACK isn't fully set up for sign-in yet (JIRA_DOMAIN is missing). Ask the person who runs TRACK.",
  scopes: "TRACK needs permission to read and comment in Jira. Accept all the permissions on the Atlassian page.",
  failed: "Sign-in didn't complete. Try again, and check the app's Atlassian settings if it keeps failing.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  if (!signInEnabled()) redirect("/");
  const { error, next } = await searchParams;
  const href = next ? `/api/auth/login?next=${encodeURIComponent(next)}` : "/api/auth/login";

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
        <TrackLogo className="mx-auto h-12 w-12 drop-shadow-md" />
        <h1 className="mt-4 text-xl font-extrabold tracking-[0.18em] text-slate-900">TRACK</h1>
        <p className="mt-1 text-xs text-slate-500">Tickets · Reviews · Availability · Comments · Knowledge</p>

        {error && (
          <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left text-sm text-rose-800">
            {ERRORS[error] ?? ERRORS.failed}
          </p>
        )}

        <a
          href={href}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[#0052CC] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0747A6]"
        >
          Sign in with Atlassian
        </a>
        <p className="mt-4 text-xs leading-relaxed text-slate-500">
          You&apos;ll approve TRACK on Atlassian&apos;s own page. TRACK never sees your Atlassian password, and
          everything it reads or posts in Jira is done as you.
        </p>
      </div>
    </main>
  );
}
