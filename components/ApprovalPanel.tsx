"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_CC,
  EMAIL_RE,
  MAX_INTRO,
  buildJiraAdf,
  candidatesFor,
  groupPrs,
  prLabel,
  defaultSupervisor,
  normName,
  pendingReviewers,
  sameName,
  stageFor,
  supervisorApproved,
  supervisorOptions,
  teamsClipboard,
  type ApprovalMode,
  type ApprovalPerson,
  type ApprovalRequest,
} from "@/lib/approval";
import type { AzurePullRequest } from "@/lib/azure-types";

interface ApprovalPanelProps {
  issueKey: string;
  issueUrl: string;
  prs: AzurePullRequest[];
}

interface Preview {
  adf: AdfNode;
  people: ApprovalPerson[];
  mentions: ApprovalPerson[];
  ccResolved: ApprovalPerson[];
  jiraIntro: string;
  duplicates: Array<{ prId: number; created: string | null }>;
  sender: string;
  teams: {
    configured: boolean;
    recipients: Array<{ name: string; email: string; text: string; defaultText: string }>;
    willSend: boolean;
  };
}

interface SendResult {
  commentUrl: string;
  teams: Array<{ name: string; sent: boolean; error?: string }>;
}

const EMAILS_KEY = "teams-emails";

/** Emails typed in by hand, remembered for every ticket (keyed by normalised name). */
function readSavedEmails(): Record<string, string> {
  try {
    const saved = JSON.parse(window.localStorage.getItem(EMAILS_KEY) ?? "{}") as unknown;
    return saved && typeof saved === "object" ? (saved as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function EmailInput({ name, onSave }: { name: string; onSave: (email: string) => void }) {
  const [value, setValue] = useState("");
  const valid = EMAIL_RE.test(value.trim());
  return (
    <span className="flex items-center gap-1">
      <input
        type="email"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && valid) {
            e.preventDefault();
            onSave(value.trim());
          }
        }}
        placeholder="work email"
        aria-label={`Teams email for ${name}`}
        className="w-48 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-900"
      />
      <button
        type="button"
        disabled={!valid}
        onClick={() => onSave(value.trim())}
        className="rounded px-1.5 py-0.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
      >
        Save
      </button>
    </span>
  );
}

interface AdfNode {
  type: string;
  text?: string;
  attrs?: { text?: string; href?: string; url?: string };
  marks?: Array<{ type: string; attrs?: { href?: string } }>;
  content?: AdfNode[];
}

const storageKey = (issueKey: string) => `approval-supervisor:${issueKey}`;

function readSupervisor(issueKey: string): string {
  try {
    return window.localStorage.getItem(storageKey(issueKey)) ?? "";
  } catch {
    return "";
  }
}

const ccKey = (issueKey: string) => `approval-cc:${issueKey}`;

/** CC list remembered per ticket; new tickets start with the configured defaults (PMO). */
function readCc(issueKey: string): ApprovalPerson[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(ccKey(issueKey)) ?? "null") as
      | ApprovalPerson[]
      | null;
    if (Array.isArray(saved)) return saved.filter((p) => typeof p?.name === "string");
  } catch {
    // fall back to defaults
  }
  return DEFAULT_CC.map((name) => ({ name, email: null }));
}

interface JiraUserHit {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
}

function CcSearch({
  exclude,
  onAdd,
}: {
  exclude: ApprovalPerson[];
  onAdd: (person: ApprovalPerson) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<JiraUserHit[]>([]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/jira/users?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { users?: JiraUserHit[] };
        if (!cancelled) setHits(data.users ?? []);
      } catch {
        if (!cancelled) setHits([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const shown =
    query.trim().length < 2
      ? []
      : hits.filter((h) => !exclude.some((p) => sameName(p.name, h.displayName)));

  return (
    <div className="relative mt-2">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Add someone to CC, e.g. the BA…"
        aria-label="Search Jira people to add to CC"
        className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
      />
      {shown.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {shown.map((h) => (
            <li key={h.accountId}>
              <button
                type="button"
                onClick={() => {
                  onAdd({ name: h.displayName, email: null, accountId: h.accountId });
                  setQuery("");
                  setHits([]);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-800 hover:bg-indigo-50"
              >
                {h.avatarUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={h.avatarUrl} alt="" className="h-5 w-5 rounded-full" />
                )}
                {h.displayName}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ApprovalPanel({ issueKey, issueUrl, prs }: ApprovalPanelProps) {
  const options = useMemo(() => supervisorOptions(prs), [prs]);
  const [chosen, setChosen] = useState(() => readSupervisor(issueKey));
  const [mode, setMode] = useState<ApprovalMode>("request");
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const [teamsTicks, setTeamsTicks] = useState<Record<string, boolean>>({});
  const [savedEmails, setSavedEmails] = useState<Record<string, string>>(() => readSavedEmails());
  const [foundEmails, setFoundEmails] = useState<Record<string, string | null>>({});
  const [preview, setPreview] = useState<{ sig: string; data: Preview } | null>(null);
  const [busy, setBusy] = useState<"preview" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SendResult | null>(null);
  const [copied, setCopied] = useState(false);
  /** Your edits to the previewed wording; cleared on every new preview. */
  const [jiraEdit, setJiraEdit] = useState<string | null>(null);
  const [teamsEdits, setTeamsEdits] = useState<Record<string, string>>({});

  const supervisor = options.find((o) => o.name === chosen) ?? defaultSupervisor(options);
  const stage = supervisor ? stageFor(prs, supervisor.name) : "supervisor";
  const candidates = useMemo(
    () => (supervisor ? candidatesFor(prs, supervisor, stage) : []),
    [prs, supervisor, stage],
  );
  const people = candidates.filter((c) => ticks[c.name] ?? c.suggested);
  const [cc, setCc] = useState<ApprovalPerson[]>(() => readCc(issueKey));
  const ccShown = cc.filter((c) => !people.some((p) => sameName(p.name, c.name)));

  function updateCc(next: ApprovalPerson[]) {
    setCc(next);
    try {
      window.localStorage.setItem(ccKey(issueKey), JSON.stringify(next));
    } catch {
      // remembering the CC list is optional
    }
  }

  // Everyone who could get the PR links in Teams: supervisor, mention list, CC.
  const teamsPool = (supervisor ? [supervisor, ...candidates, ...ccShown] : []).filter(
    (p, i, all) => all.findIndex((q) => sameName(q.name, p.name)) === i,
  );
  const emailOf = (p: ApprovalPerson) =>
    savedEmails[normName(p.name)] ?? p.email ?? foundEmails[p.name] ?? null;
  const missingNames = teamsPool
    .filter((p) => !emailOf(p) && !(p.name in foundEmails))
    .map((p) => p.name);
  const missingKey = missingNames.join("|");

  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    const names = missingKey.split("|");
    const query = names.map((n) => `name=${encodeURIComponent(n)}`).join("&");
    fetch(`/api/azure/emails?${query}`)
      .then((res) => res.json() as Promise<{ emails?: Record<string, string | null> }>)
      .catch(() => ({ emails: undefined }))
      .then((data) => {
        if (cancelled) return;
        const found = data.emails ?? Object.fromEntries(names.map((n) => [n, null]));
        setFoundEmails((prev) => ({ ...prev, ...found }));
      });
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  const isTeamsTicked = (p: ApprovalPerson) =>
    teamsTicks[p.name] ?? (supervisor ? sameName(p.name, supervisor.name) : false);
  const teamsTo = teamsPool
    .filter((p) => isTeamsTicked(p) && emailOf(p))
    .map((p) => ({ name: p.name, email: emailOf(p) }));

  function saveEmail(name: string, email: string) {
    const next = { ...savedEmails, [normName(name)]: email };
    setSavedEmails(next);
    setTeamsTicks((t) => ({ ...t, [name]: true }));
    try {
      window.localStorage.setItem(EMAILS_KEY, JSON.stringify(next));
    } catch {
      // remembering emails is optional
    }
  }

  const request: ApprovalRequest | null = supervisor
    ? {
        issueKey,
        issueUrl,
        mode,
        stage,
        supervisor: { name: supervisor.name, email: supervisor.email },
        people: people.map(({ name, email }) => ({ name, email })),
        prs: prs.map((pr) => ({
          id: pr.id,
          title: pr.title,
          url: pr.url,
          repository: pr.repository,
          targetBranch: pr.targetBranch,
          reviewers: pendingReviewers(pr, supervisor.name).map((p) => p.name),
        })),
        cc: ccShown,
        note,
        teamsTo,
      }
    : null;
  const sig = JSON.stringify(request);
  const current = preview?.sig === sig ? preview.data : null;

  const jiraText = jiraEdit ?? current?.jiraIntro ?? "";
  const teamsTextFor = (r: { email: string; defaultText: string }) =>
    teamsEdits[r.email.toLowerCase()] ?? r.defaultText;
  /** The request as it will be sent: your edits on top of the generated wording. */
  const edited: ApprovalRequest | null =
    request && current
      ? {
          ...request,
          jiraIntro: jiraEdit ?? undefined,
          teamsIntro: Object.keys(teamsEdits).length ? teamsEdits : undefined,
        }
      : request;
  const liveAdf =
    request && current
      ? (buildJiraAdf({
          ...request,
          people: current.mentions,
          cc: current.ccResolved,
          jiraIntro: jiraText,
        }) as unknown as AdfNode)
      : null;

  function pickSupervisor(name: string) {
    setChosen(name);
    setTicks({});
    setTeamsTicks({});
    try {
      window.localStorage.setItem(storageKey(issueKey), name);
    } catch {
      // remembering the choice is optional
    }
  }

  async function call(action: "preview" | "send") {
    if (!request) return;
    if (action === "send" && !jiraText.trim()) {
      setError("The Jira message can't be empty.");
      return;
    }
    setBusy(action);
    setError(null);
    try {
      const res = await fetch("/api/approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, request: action === "send" ? edited : request }),
      });
      const data = (await res.json()) as {
        error?: string;
        preview?: Preview;
        result?: SendResult;
      };
      if (!res.ok || data.error) {
        setError(data.error ?? "Request failed.");
        return;
      }
      if (data.preview && action === "preview") {
        setPreview({ sig, data: data.preview });
        setJiraEdit(null);
        setTeamsEdits({});
      }
      if (data.result) setResult(data.result);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setBusy(null);
    }
  }

  async function copyForTeams() {
    if (!request) return;
    const { html, plain } = teamsClipboard(request);
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
    } catch {
      await navigator.clipboard.writeText(plain).catch(() => undefined);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  if (result) {
    return (
      <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        <p className="font-semibold">Comment posted to {issueKey}.</p>
        <a
          href={result.commentUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-block font-medium text-emerald-800 underline"
        >
          Open the comment in Jira
        </a>
        {result.teams.length === 0 ? (
          <p className="mt-2">No Teams message was sent.</p>
        ) : (
          <ul className="mt-2 space-y-0.5">
            {result.teams.map((t) => (
              <li key={t.name}>
                {t.sent ? `Teams message sent to ${t.name}.` : `Not sent to ${t.name}: ${t.error}`}
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setPreview(null);
            setMode("reminder");
          }}
          className="mt-3 text-xs font-semibold text-emerald-800 underline"
        >
          Start another message
        </button>
      </div>
    );
  }

  return (
    <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">Request approval</h4>
        <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
          {(["request", "reminder"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`rounded-md px-3 py-1 transition ${
                mode === m ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {m === "request" ? "Request" : "Reminder"}
            </button>
          ))}
        </div>
      </div>

      <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Supervisor
        <select
          value={supervisor?.name ?? ""}
          onChange={(e) => pickSupervisor(e.target.value)}
          className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900"
        >
          <option value="" disabled>
            {options.length ? "Select the supervisor…" : "No reviewers on these PRs yet"}
          </option>
          {options.map((o) => (
            <option key={o.name} value={o.name}>
              {o.name}
              {o.required ? " (required)" : ""}
            </option>
          ))}
        </select>
      </label>

      {supervisor && (
        <>
          <p className="mt-2 text-xs text-slate-600">
            {stage === "supervisor"
              ? `${supervisor.name} hasn't approved ${
                  prs.filter((pr) => !supervisorApproved(pr, supervisor.name)).length
                } of ${prs.length} selected PR(s), so only they are asked first.`
              : `${supervisor.name} has approved all selected PRs, so the other reviewers are asked next.`}
          </p>

          <fieldset className="mt-4">
            <legend className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Mention in Jira
            </legend>
            <ul className="mt-1 space-y-1">
              {candidates.map((c) => (
                <li key={c.name}>
                  <label className="flex items-center gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={ticks[c.name] ?? c.suggested}
                      onChange={(e) => setTicks((t) => ({ ...t, [c.name]: e.target.checked }))}
                      className="h-4 w-4 accent-indigo-600"
                    />
                    {c.name}
                    <span className="text-xs text-slate-400">{c.reason}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <fieldset className="mt-4">
            <legend className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              CC <span className="normal-case tracking-normal text-slate-400">· BA, PMO, others</span>
            </legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {ccShown.map((c) => (
                <span
                  key={c.name}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-sm text-slate-800 ring-1 ring-slate-200"
                >
                  {c.name}
                  <button
                    type="button"
                    onClick={() => updateCc(cc.filter((x) => x !== c))}
                    aria-label={`Remove ${c.name} from CC`}
                    className="rounded-full px-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    ×
                  </button>
                </span>
              ))}
              {ccShown.length === 0 && <span className="text-sm text-slate-400">No one</span>}
            </div>
            <CcSearch
              exclude={[...cc, ...people]}
              onAdd={(p) => updateCc([...cc, p])}
            />
          </fieldset>

          <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Custom message (optional)
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder="e.g. DB script needs to run before the API deploy."
              className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900"
            />
          </label>

          <fieldset className="mt-4">
            <legend className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Send PR links in Teams
            </legend>
            <ul className="mt-1 space-y-1">
              {teamsPool.map((p) => {
                const email = emailOf(p);
                const looking = !email && !(p.name in foundEmails);
                return (
                  <li key={p.name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <label className="flex items-center gap-2 text-sm text-slate-800">
                      <input
                        type="checkbox"
                        disabled={!email}
                        checked={Boolean(email) && isTeamsTicked(p)}
                        onChange={(e) =>
                          setTeamsTicks((t) => ({ ...t, [p.name]: e.target.checked }))
                        }
                        className="h-4 w-4 accent-indigo-600 disabled:opacity-40"
                      />
                      {p.name}
                    </label>
                    {email ? (
                      <span className="text-xs text-slate-400">{email}</span>
                    ) : looking ? (
                      <span className="text-xs text-slate-400">finding email…</span>
                    ) : (
                      <EmailInput name={p.name} onSave={(e) => saveEmail(p.name, e)} />
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={people.length === 0 || busy !== null}
              onClick={() => void call("preview")}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {busy === "preview" ? "Preparing…" : "Preview"}
            </button>
            <button
              type="button"
              onClick={() => void copyForTeams()}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-indigo-300"
            >
              {copied ? "Copied" : "Copy for Teams"}
            </button>
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {error}
        </p>
      )}

      {current && (
        <div className="mt-5 space-y-3">
          {current.duplicates.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Already posted on this ticket:{" "}
              {current.duplicates.map((d) => `!${d.prId}`).join(", ")}. Send again only if that&apos;s intended.
            </p>
          )}
          {current.people.some((p) => !p.accountId) && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              No Jira account found for{" "}
              {current.people.filter((p) => !p.accountId).map((p) => p.name).join(", ")}. They&apos;ll
              appear as plain text and won&apos;t be notified.
            </p>
          )}

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Jira comment on {issueKey} · as {current.sender}
            </p>
            <div className="mt-1 rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-800">
              <EditableText
                label="Your message"
                value={jiraText}
                changed={jiraEdit !== null && jiraEdit !== current.jiraIntro}
                onChange={setJiraEdit}
                onReset={() => setJiraEdit(null)}
              />
              <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                How it will look
              </p>
              <div className="mt-1 rounded-md bg-slate-50 p-2.5">
                <AdfView node={liveAdf ?? current.adf} />
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Mentions, PR links and CC are added for you, so they always notify the right people.
              </p>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Teams messages
            </p>
            <div className="mt-1 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
              {current.teams.willSend ? (
                <>
                  {current.teams.recipients.map((r) => {
                    const key = r.email.toLowerCase();
                    const value = teamsTextFor(r);
                    return (
                      <div key={r.email} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                        <EditableText
                          label={`To ${r.name} · ${r.email}`}
                          value={value}
                          changed={key in teamsEdits && teamsEdits[key] !== r.defaultText}
                          onChange={(v) => setTeamsEdits((t) => ({ ...t, [key]: v }))}
                          onReset={() =>
                            setTeamsEdits((t) => {
                              const next = { ...t };
                              delete next[key];
                              return next;
                            })
                          }
                        />
                        {groupPrs(prs).map((group, _i, groups) => (
                          <div key={group.environment} className="mt-1.5 text-sm">
                            {groups.length > 1 && <p className="font-semibold text-slate-900">{group.environment}</p>}
                            <ul className="space-y-0.5 pl-1">
                              {group.prs.map((pr) => (
                                <li key={pr.id}>
                                  •{" "}
                                  <a
                                    href={pr.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-700 underline"
                                  >
                                    {prLabel({ ...pr, reviewers: [] })}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                        {note.trim() && <p className="mt-1.5 text-sm italic text-slate-600">{note.trim()}</p>}
                        <p className="mt-1.5 text-sm">
                          View{" "}
                          <a href={issueUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
                            {issueKey}
                          </a>{" "}
                          in Jira
                        </p>
                      </div>
                    );
                  })}
                  <p className="text-xs text-slate-500">
                    Each gets their own message from you in your 1:1 Teams chat, with the same PR links and your message.
                  </p>
                </>
              ) : (
                <p className="text-slate-500">
                  {current.teams.recipients.length === 0
                    ? "Not sending to Teams."
                    : "Teams sending isn't set up yet (TEAMS_FLOW_URL). Use Copy for Teams instead."}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void call("send")}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {busy === "send"
              ? "Posting…"
              : current.teams.willSend
                ? `Post to Jira and send to ${current.teams.recipients.length} in Teams`
                : "Post to Jira"}
          </button>
        </div>
      )}
    </div>
  );
}

/** A prefilled, editable message box with a reset back to the generated wording. */
function EditableText({
  label,
  value,
  changed,
  onChange,
  onReset,
}: {
  label: string;
  value: string;
  changed: boolean;
  onChange: (value: string) => void;
  onReset: () => void;
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
        <span>
          {label}
          {changed && <span className="ml-1.5 font-normal text-indigo-600">· edited</span>}
        </span>
        {changed && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onReset();
            }}
            className="font-semibold text-slate-500 underline hover:text-slate-800"
          >
            Reset
          </button>
        )}
      </span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={Math.min(6, Math.max(2, Math.ceil(value.length / 90)))}
        maxLength={MAX_INTRO}
        className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
      />
    </label>
  );
}

function AdfView({ node }: { node: AdfNode }) {
  const children = node.content?.map((c, i) => <AdfView key={i} node={c} />);
  switch (node.type) {
    case "doc":
      return <div className="space-y-2">{children}</div>;
    case "paragraph":
      return <p>{children}</p>;
    case "bulletList":
      return <ul className="list-disc space-y-1 pl-5">{children}</ul>;
    case "listItem":
      return <li>{children}</li>;
    case "hardBreak":
      return <br />;
    case "inlineCard": {
      const url = node.attrs?.url ?? "";
      return (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-indigo-700 hover:border-indigo-300"
        >
          PR !{url.split("/").pop()}
        </a>
      );
    }
    case "mention":
      return (
        <span className="rounded bg-indigo-100 px-1 font-medium text-indigo-800">
          {node.attrs?.text}
        </span>
      );
    case "text": {
      const href = node.marks?.find((m) => m.type === "link")?.attrs?.href;
      const strong = node.marks?.some((m) => m.type === "strong");
      return href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-indigo-700 underline">
          {node.text}
        </a>
      ) : strong ? (
        <strong className="font-semibold text-slate-900">{node.text}</strong>
      ) : (
        <>{node.text}</>
      );
    }
    default:
      return <>{children}</>;
  }
}
