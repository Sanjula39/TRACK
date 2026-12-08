"use client";

import Link from "next/link";
import { useState } from "react";
import type { MeSummary } from "@/lib/me";
import { CONNECTIONS_CHANGED, FEATURES, type Connection } from "@/lib/features";

const usedBy = (c: Connection) =>
  Object.values(FEATURES)
    .filter((f) => f.needs.includes(c) || f.optional.includes(c))
    .map((f) => `${f.label}${f.needs.includes(c) ? "" : " (optional part)"}`)
    .join(", ");

const daysUntil = (date: string) => Math.ceil((new Date(`${date}T23:59:59`).getTime() - Date.now()) / 86_400_000);

function StatusChip({ ok, optional }: { ok: boolean; optional?: boolean }) {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        ok ? "bg-emerald-100 text-emerald-800" : optional ? "bg-slate-100 text-slate-600" : "bg-amber-100 text-amber-800"
      }`}
    >
      {ok ? "Connected" : optional ? "Optional" : "Needed"}
    </span>
  );
}

function Step({
  id,
  n,
  title,
  ok,
  optional,
  children,
}: {
  id: string;
  n: number;
  title: string;
  ok: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
            ok ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"
          }`}
          aria-hidden
        >
          {ok ? "✓" : n}
        </span>
        <h2 className="flex-1 text-base font-bold text-slate-900">{title}</h2>
        <StatusChip ok={ok} optional={optional} />
      </div>
      <div className="mt-3 space-y-3 pl-11 text-sm text-slate-700">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: React.ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      <input
        {...input}
        className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
      />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const ext = { target: "_blank", rel: "noopener noreferrer", className: "font-medium text-indigo-700 underline" };

export default function Connections({ initial, defaultOrg }: { initial: MeSummary; defaultOrg: string }) {
  const [me, setMe] = useState(initial);
  const [editing, setEditing] = useState<Partial<Record<Connection, boolean>>>({});
  const [busy, setBusy] = useState<Connection | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Connection, string>>>({});
  const [azure, setAzure] = useState({ org: initial.details?.azure?.org ?? defaultOrg, project: "", pat: "", expiresOn: "" });
  const [flowUrl, setFlowUrl] = useState("");
  const [apiKey, setApiKey] = useState("");

  if (me.mode === "single") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <h1 className="font-display text-2xl font-bold text-slate-900">Connections</h1>
        <p className="mt-2 text-sm text-slate-600">
          TRACK is in single-user mode, so every key comes from <code>.env.local</code> on this PC. Add{" "}
          <code>ATLASSIAN_CLIENT_ID</code> and <code>ATLASSIAN_CLIENT_SECRET</code> to turn on Sign in with Atlassian and
          per-person keys.
        </p>
        <ul className="mt-5 space-y-2 text-sm">
          {(Object.keys(me.connections) as Connection[]).map((c) => (
            <li key={c} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
              <span>{{ jira: "Jira", azure: "Azure DevOps", teams: "Teams messages", cursor: "AI standup summary" }[c]}</span>
              <StatusChip ok={me.connections[c]} optional={c === "teams" || c === "cursor"} />
            </li>
          ))}
        </ul>
      </main>
    );
  }

  async function refresh() {
    const res = await fetch("/api/me", { cache: "no-store" });
    if (res.ok) setMe((await res.json()) as MeSummary);
    window.dispatchEvent(new Event(CONNECTIONS_CHANGED));
  }

  async function save(kind: Connection, body: Record<string, string>) {
    setBusy(kind);
    setErrors((e) => ({ ...e, [kind]: undefined }));
    try {
      const res = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrors((e) => ({ ...e, [kind]: data.error ?? "Couldn't save that." }));
        return;
      }
      setEditing((e) => ({ ...e, [kind]: false }));
      if (kind === "azure") setAzure((a) => ({ ...a, pat: "" }));
      if (kind === "teams") setFlowUrl("");
      if (kind === "cursor") setApiKey("");
      await refresh();
    } catch {
      setErrors((e) => ({ ...e, [kind]: "Unable to reach the server." }));
    } finally {
      setBusy(null);
    }
  }

  async function remove(kind: Connection) {
    if (!window.confirm("Remove this saved key from TRACK? You can add it again any time.")) return;
    setBusy(kind);
    await fetch(`/api/connections?kind=${kind}`, { method: "DELETE" }).catch(() => undefined);
    await refresh();
    setBusy(null);
  }

  const d = me.details;
  const orgForLink = azure.org.trim() || "<your-org>";
  const azureDays = d?.azure?.expiresOn ? daysUntil(d.azure.expiresOn) : null;
  const ready = me.connections.jira && me.connections.azure;

  const savedRow = (kind: Connection, lines: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
      <div className="space-y-0.5">{lines}</div>
      <div className="flex gap-3 text-xs font-semibold">
        <button type="button" onClick={() => setEditing((e) => ({ ...e, [kind]: true }))} className="text-indigo-700 hover:underline">
          Replace
        </button>
        <button type="button" disabled={busy === kind} onClick={() => void remove(kind)} className="text-rose-700 hover:underline">
          Remove
        </button>
      </div>
    </div>
  );

  const saveButton = (kind: Connection, label = "Check and save") => (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={busy !== null}
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
      >
        {busy === kind ? "Checking…" : label}
      </button>
      {editing[kind] && (
        <button type="button" onClick={() => setEditing((e) => ({ ...e, [kind]: false }))} className="text-sm text-slate-500 hover:underline">
          Cancel
        </button>
      )}
      {errors[kind] && (
        <p role="alert" className="w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {errors[kind]}
        </p>
      )}
    </div>
  );

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-2xl font-bold text-slate-900">Connections</h1>
      <p className="mt-1 text-sm text-slate-600">
        Connect your own accounts so TRACK reads and posts as you. Keys are checked when you save, stored encrypted
        on the TRACK server, and never shown again in full.
      </p>

      <div className="mt-6 space-y-4">
        <Step id="jira" n={1} title="Jira" ok={me.connections.jira}>
          {me.user ? (
            <p>
              Signed in with Atlassian as <strong>{me.user.name}</strong> on{" "}
              <a href={me.user.site.url} {...ext}>
                {me.user.site.name}
              </a>
              . Nothing else to do: no Jira API token needed.
            </p>
          ) : (
            <p>
              Your Jira sign-in has expired. <Link href="/login" className="font-medium text-indigo-700 underline">Sign in again</Link>.
            </p>
          )}
          <p className="text-xs text-slate-500">Used by {usedBy("jira")}.</p>
        </Step>

        <Step id="azure" n={2} title="Azure DevOps personal access token" ok={me.connections.azure}>
          <p className="text-xs text-slate-500">Needed for {usedBy("azure")}.</p>
          {d?.azure && !editing.azure ? (
            <>
              {savedRow(
                "azure",
                <>
                  <p>
                    <strong>{d.azure.org}</strong>
                    {d.azure.project ? ` · ${d.azure.project}` : ""} · token {d.azure.hint}
                  </p>
                  <p className="text-xs text-slate-500">
                    Checked {new Date(d.azure.verifiedAt).toLocaleDateString()}
                    {d.azure.expiresOn ? ` · expires ${new Date(`${d.azure.expiresOn}T00:00:00`).toLocaleDateString()}` : ""}
                  </p>
                </>,
              )}
              {azureDays !== null && azureDays <= 7 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                  {azureDays < 0
                    ? "This token has expired. Create a new one and replace it."
                    : `This token expires in ${azureDays} day${azureDays === 1 ? "" : "s"}. Create a new one and replace it.`}
                </p>
              )}
            </>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void save("azure", azure);
              }}
            >
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  Open{" "}
                  <a href={`https://dev.azure.com/${encodeURIComponent(orgForLink)}/_usersSettings/tokens`} {...ext}>
                    Personal access tokens
                  </a>{" "}
                  in Azure DevOps and click <strong>New Token</strong>.
                </li>
                <li>
                  Name it <em>TRACK</em>, pick an expiry, choose <strong>Custom defined</strong> scopes and tick{" "}
                  <strong>Code → Read</strong> and <strong>Project and Team → Read</strong>. Nothing else is needed.
                </li>
                <li>Click Create, copy the token, and paste it below. Azure shows it only once.</li>
              </ol>
              <p className="text-xs text-slate-500">
                More help:{" "}
                <a
                  href="https://learn.microsoft.com/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate"
                  {...ext}
                >
                  Microsoft&apos;s guide to personal access tokens
                </a>
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Organization"
                  value={azure.org}
                  onChange={(e) => setAzure((a) => ({ ...a, org: e.target.value }))}
                  placeholder="your-org"
                  hint="The name after dev.azure.com/"
                  required
                  autoComplete="off"
                />
                <Field
                  label="Project (optional)"
                  value={azure.project}
                  onChange={(e) => setAzure((a) => ({ ...a, project: e.target.value }))}
                  placeholder="All projects"
                  hint="Limit PR search to one project (faster)"
                  autoComplete="off"
                />
              </div>
              <Field
                label="Personal access token"
                type="password"
                value={azure.pat}
                onChange={(e) => setAzure((a) => ({ ...a, pat: e.target.value }))}
                required
                autoComplete="off"
                spellCheck={false}
              />
              <Field
                label="Expires on (optional)"
                type="date"
                value={azure.expiresOn}
                onChange={(e) => setAzure((a) => ({ ...a, expiresOn: e.target.value }))}
                hint="TRACK reminds you a week before it runs out."
              />
              {saveButton("azure")}
            </form>
          )}
        </Step>

        <Step id="teams" n={3} title="Teams messages" ok={me.connections.teams} optional>
          <p className="text-xs text-slate-500">Used by {usedBy("teams")}. Skip it and Post PR still posts to Jira.</p>
          {d?.teams && !editing.teams ? (
            savedRow("teams", <p>Flow URL {d.teams.hint}</p>)
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void save("teams", { flowUrl });
              }}
            >
              <p>
                Messages are sent from <strong>your own</strong> Teams account, so you need your own flow:
              </p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  In{" "}
                  <a href="https://make.powerautomate.com" {...ext}>
                    Power Automate
                  </a>
                  , create an instant flow with the trigger <strong>When a Teams webhook request is received</strong>{" "}
                  (who can trigger: Anyone).
                </li>
                <li>
                  Add <strong>Create a chat</strong> with Members set to <code>recipient</code> from the trigger body.
                </li>
                <li>
                  Add <strong>Post message in a chat or channel</strong>: post as User, in the chat from the previous
                  step, with the message set to <code>message</code> from the trigger body.
                </li>
                <li>Save, open the trigger again, and copy its HTTP URL here.</li>
              </ol>
              <Field
                label="Flow HTTP URL"
                type="password"
                value={flowUrl}
                onChange={(e) => setFlowUrl(e.target.value)}
                required
                autoComplete="off"
                spellCheck={false}
                hint="Treat it like a password: anyone with it can post as you."
              />
              {saveButton("teams", "Save")}
            </form>
          )}
        </Step>

        <Step id="cursor" n={4} title="AI standup summary" ok={me.connections.cursor}>
          <p className="text-xs text-slate-500">Needed for {usedBy("cursor")}.</p>
          {d?.cursor && !editing.cursor ? (
            savedRow("cursor", <p>Cursor API key {d.cursor.hint}</p>)
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void save("cursor", { apiKey });
              }}
            >
              <p>
                Create a key in the{" "}
                <a href="https://cursor.com/dashboard?tab=integrations" {...ext}>
                  Cursor dashboard → Integrations
                </a>{" "}
                and paste it here.
              </p>
              <Field
                label="Cursor API key"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                required
                autoComplete="off"
                spellCheck={false}
              />
              {saveButton("cursor", "Save")}
            </form>
          )}
        </Step>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
        <p className="text-sm text-slate-600">
          {ready ? "You're ready. Anything optional can be added later here." : "Connect Azure DevOps to unlock Post PR and PR status."}
        </p>
        <Link
          href="/availability"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700"
        >
          {ready ? "Go to TRACK" : "Skip for now"}
        </Link>
      </div>
    </main>
  );
}
