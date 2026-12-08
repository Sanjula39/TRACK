# Sign in with Atlassian

TRACK runs in one of two modes:

| Mode | When | Keys come from |
|---|---|---|
| **Single-user** | `ATLASSIAN_CLIENT_ID`, `ATLASSIAN_CLIENT_SECRET` or `TRACK_SECRET` is empty | `.env.local` on the server |
| **Sign-in** | All three are set | Each person's own sign-in and the keys they add in **Connections** |

In sign-in mode nothing falls back to `.env.local`: people read and post only as themselves.

## 1. Register the app with Atlassian (once, by the TRACK owner)

1. Open https://developer.atlassian.com/console/myapps/ and choose **Create → OAuth 2.0 integration**. Name it `TRACK`.
2. **Permissions → Jira API → Add**, then **Configure** and add these classic scopes:
   - `read:jira-work` (tickets, comments, search)
   - `write:jira-work` (post approval comments)
   - `read:jira-user` (find people to mention)
3. **Permissions → User identity API → Add** (gives `read:me`, used to show your name and photo).
4. **Authorization → OAuth 2.0 (3LO) → Configure** and set the callback URL to TRACK's address plus `/api/auth/callback`, for example:
   - `http://127.0.0.1:3100/api/auth/callback` on this PC
   - `https://track.your-company.local/api/auth/callback` on a server
5. **Settings**: copy the **Client ID** and **Secret**.

While the app is in development, only people you add under **Distribution** (or your own account) can sign in. To let your whole team in, set **Distribution → Sharing** to on.

## 2. Configure TRACK

In `.env.local`:

```env
ATLASSIAN_CLIENT_ID=...
ATLASSIAN_CLIENT_SECRET=...
TRACK_SECRET=...            # 32+ random characters
# Optional. Unset: sign-in returns to whatever address you opened, so register a callback for each
# (e.g. 127.0.0.1 and localhost, port 3000 and 3100). Set it when TRACK has one fixed address.
# TRACK_BASE_URL=https://track.your-company.local
# Required: only accounts with access to this Jira site can sign in
JIRA_DOMAIN=your-team.atlassian.net
# Other names people use to open TRACK (IP addresses and this PC's name are always allowed)
# TRACK_ALLOWED_HOSTS=track.your-company.local, *.corp.local
```

Generate `TRACK_SECRET` with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Restart TRACK. Every page now asks people to sign in.

> Keep `TRACK_SECRET` safe and don't change it: it encrypts the saved keys in `data/users.json`.
> If it changes, everyone has to sign in again and re-enter their keys.

## Sharing TRACK on the network from your PC

Atlassian only accepts `http://` callbacks for `127.0.0.1`/`localhost`, so anything other people open must be `https://`.

1. Create a certificate for the PC's network name (git-ignored, valid about 2 years):

   ```bash
   mkdir -p certificates
   openssl req -x509 -newkey rsa:2048 -nodes -days 825 -sha256 \
     -keyout certificates/track-key.pem -out certificates/track-cert.pem \
     -subj "/CN=<pc>.<domain>" \
     -addext "subjectAltName=DNS:<pc>.<domain>,DNS:<pc>,DNS:localhost,IP:127.0.0.1" \
     -addext "extendedKeyUsage=serverAuth"
   ```

2. In `.env.local`, set `TRACK_BASE_URL=https://<pc>.<domain>:3100`.
3. In the Atlassian console, **Authorization → OAuth 2.0 (3LO)**, add `https://<pc>.<domain>:3100/api/auth/callback` as a callback URL (one per line, keep the `127.0.0.1` one).
4. Allow port 3100 through Windows Firewall (PowerShell **as administrator**, once):

   ```powershell
   New-NetFirewallRule -DisplayName "TRACK (port 3100)" -Direction Inbound -Protocol TCP -LocalPort 3100 -Action Allow -Profile Domain
   ```

5. Start it with `npm run dev:share` and open `https://<pc>.<domain>:3100` (use this address yourself too: sign-in cookies belong to one address).
6. In the Atlassian console, turn on **Distribution → Sharing**, or only you can sign in.

The certificate is self-signed, so browsers show "Your connection isn't private" once per person: **Advanced → Continue**.
TRACK is only reachable while this PC is on and `npm run dev:share` is running. For a permanent setup, use the IIS server with a company certificate.

## 3. What each person does after signing in

The **Connections** page (`/setup`, also in the account menu) walks them through:

| Step | Needed for | Where to get it |
|---|---|---|
| Jira | Everything | Done by signing in; no API token |
| Azure DevOps PAT | Post PR, PR status, standup activity | `https://dev.azure.com/<org>/_usersSettings/tokens`, scopes **Code (Read)** and **Project and Team (Read)** |
| Teams flow URL | Sending PR links in Teams (optional) | Their own Power Automate flow, so messages come from them |
| Cursor API key | AI standup summary | https://cursor.com/dashboard?tab=integrations |

Each key is checked when saved, stored encrypted, and only its last 4 characters are ever shown again.
Pages whose keys are missing show **Can't open … yet** with a link to the right step, and the menu marks them with a lock.

## Built-in protections (both modes)

- **Other websites can't make TRACK act for you.** Any POST, PUT or DELETE sent from another site is refused, so a page you visit can't post a Jira comment or Teams message through your browser.
- **Unknown addresses are refused.** TRACK only answers on this PC's names, IP addresses, `TRACK_BASE_URL`'s host and `TRACK_ALLOWED_HOSTS`. This stops "DNS rebinding" pages from reading TRACK through your browser. If you open TRACK by a new name and see "This address isn't allowed", add that name to `TRACK_ALLOWED_HOSTS`.
- **Only your company's Jira site can sign in** (`JIRA_DOMAIN`).
- **Signing out signs you out everywhere**, including any copied session cookie.
- Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` when TRACK runs on HTTPS.

## Where data lives

- `data/users.json`: one entry per person, with every token encrypted (AES-256-GCM). Git-ignored.
- Session: an httpOnly cookie signed with `TRACK_SECRET`, valid for 14 days.
- Signing out ends every session for that person but keeps saved keys, so signing in again needs no setup.
- On Windows, restrict the `data` folder to the account that runs TRACK (and admins), since file permissions aren't set automatically there.
