# TRACK

**Tickets · Reviews · Availability · Comments · Knowledge**

TRACK is a developer's daily workspace that sits on top of **Jira** and **Azure DevOps**. It plans your day around your tickets, writes your standup, follows your pull requests through review, and asks for approvals in Jira and Microsoft Teams, so you don't have to keep switching between tabs.

Built with Next.js 16 (App Router), React 19, TypeScript and Tailwind CSS.

## Features

| Page | What it does |
|---|---|
| **Today** | A daily to-do list. Jira tickets are added automatically on their due date, unfinished items carry over, and a **Daily update** writes your status report from the list: a ticket with a raised PR counts as Completed, the rest take their live Jira status. |
| **Ticket Search** | Type a ticket number or pick from tickets assigned to you. See its status and details, plus every linked Azure DevOps PR with reviewer votes, merge conflicts, comment counts, policies and the next step. |
| **Post PR** | Pick the open PRs for a ticket and ask for approval: a Jira comment that mentions the right reviewers, plus a Teams message, both previewed and editable before sending. PRs are grouped by environment (UAT, Staging, Main). |
| **Standup** | Search a teammate and get an AI-written standup (yesterday, today, blockers) from their Jira tickets and Azure DevOps activity. |
| **Availability** | A capacity board showing who has room for more work. |

## Two ways to run it

| Mode | When | Keys come from |
|---|---|---|
| **Single-user** | Just you, on your own PC | `.env.local` |
| **Sign in with Atlassian** | A team, each person as themselves | Each person signs in with Atlassian (OAuth 2.0, 3LO) and adds their own Azure DevOps, Teams and Cursor keys on the **Connections** page |

In sign-in mode every saved key is encrypted (AES-256-GCM) and nothing falls back to shared credentials.

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

Open http://localhost:3000.

- **Single-user:** fill in `JIRA_DOMAIN`, `JIRA_ADMIN_EMAIL`, `JIRA_ADMIN_API_TOKEN` and, optionally, `AZURE_DEVOPS_ORG`, `AZURE_DEVOPS_PAT`, `CURSOR_API_KEY` and `TEAMS_FLOW_URL`.
- **Sign-in mode:** register an Atlassian OAuth app and set `ATLASSIAN_CLIENT_ID`, `ATLASSIAN_CLIENT_SECRET`, `TRACK_SECRET` and `JIRA_DOMAIN`. See [docs/SIGN_IN_SETUP.md](docs/SIGN_IN_SETUP.md).

Reviewers, environments, repository labels and message templates for Post PR live in [config/approval.json](config/approval.json).

## Security

- Other websites can't make TRACK act for you: cross-site writes are refused.
- Unknown host names are refused, which blocks DNS-rebinding attacks.
- Only accounts on your own Jira site can sign in.
- Sessions are HMAC-signed, HttpOnly cookies; signing out ends every session.

## Deploying

- **IIS (Windows Server):** runs in its own application pool and ships its own Node, so the server's Node version doesn't matter. See [docs/IIS_SETUP.md](docs/IIS_SETUP.md).
- **Anywhere Node 20.9+ runs:** `npm run build`, then `npm run start`.

Data is stored as JSON files in `data/` (or `TRACK_DATA_DIR`), so hosts without a lasting disk, such as Vercel, would need a database instead.

## License

© Sanjula Ranasinghe. All rights reserved.
