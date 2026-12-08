# Hosting TRACK on IIS

TRACK runs in its own IIS **application pool**. IIS starts TRACK's Node process itself (through the HttpPlatformHandler module), restarts it if it stops, and passes every request to it.

```
browser ──https──▶ IIS site "TRACK" (app pool TRACK, company certificate) ──▶ node\node.exe server.js
```

## The server's Node version doesn't matter

TRACK needs Node 20.9 or newer, and many servers still have Node 10. TRACK doesn't use the server's Node at all: it carries its own `node.exe` (Node 22, the portable zip) in its site folder.

- Nothing is installed or upgraded on the server, so other apps that rely on Node 10 keep working.
- `node -v` on the server still shows the old version; that's expected.

## What the server needs (ask IT)

| | |
|---|---|
| **HttpPlatformHandler v1.2** for IIS | https://www.iis.net/downloads/microsoft/httpplatformhandler (an admin installs it once) |
| **An HTTPS certificate** and a DNS name, e.g. `track.example.com` | Atlassian only accepts `https://` sign-in addresses, apart from localhost |
| **Outbound internet** to `*.atlassian.net`, `auth.atlassian.com`, `api.atlassian.com`, `dev.azure.com`, the Power Automate flow host and `cursor.com` | TRACK calls these from the server |

The server doesn't need the source code, `npm`, Git or a newer Node install.

## 1. Get TRACK's own Node (once, on your PC)

1. Download the **Windows Binary (.zip), x64** of the current **Node 22 LTS** from https://nodejs.org/en/download (for example `node-v22.14.0-win-x64.zip`).
2. Open the zip and copy only **`node.exe`** to `deploy\iis\node\node.exe` in this project (git-ignored).

## 2. Build the package (on your PC)

Stop `npm run dev` first, because the build and the dev server share the `.next` folder.

```powershell
npm run build
```

This creates `.next\standalone`, which contains:

| | |
|---|---|
| `server.js`, `node_modules`, `.next`, `public` | TRACK itself |
| `node\node.exe` | TRACK's own Node 22 |
| `web.config` | Tells IIS to start `node\node.exe server.js` |
| `logs\` | Where TRACK's output goes |
| `start-app.cmd` | Runs TRACK by hand for testing |
| `.env.local` | A copy of your PC's settings; replace it on the server (step 4) |

## 3. Copy it to the server

1. Copy everything **inside** `.next\standalone` to the site folder, for example `D:\Sites\TRACK`.
2. Create a **separate** data folder, for example `D:\TRACK-data`. It holds sign-ins, encrypted keys and everyone's to-do lists, and is never replaced when you deploy a new version.

## 4. Settings on the server

Edit `D:\Sites\TRACK\.env.local`:

```env
ATLASSIAN_CLIENT_ID=...          # same app as on your PC
ATLASSIAN_CLIENT_SECRET=...
TRACK_SECRET=...                 # never change it: it encrypts saved keys
JIRA_DOMAIN=your-team.atlassian.net
TRACK_BASE_URL=https://track.example.com
TRACK_DATA_DIR=D:/TRACK-data
```

`TRACK_BASE_URL` must be the exact address people type, with no trailing slash.

To keep existing users and lists, copy your PC's `data` folder contents into `D:\TRACK-data` and keep the **same** `TRACK_SECRET`.

## 5. Application pool

**IIS Manager → Application Pools → Add Application Pool**:

| Setting | Value |
|---|---|
| Name | `TRACK` |
| .NET CLR version | **No Managed Code** |
| Managed pipeline mode | Integrated |

Then select the pool → **Advanced Settings**:

| Setting | Value | Why |
|---|---|---|
| Start Mode | **AlwaysRunning** | TRACK is ready without waiting for the first visitor |
| Idle Time-out (minutes) | **0** | Stops IIS shutting TRACK down when nobody's using it |
| Regular Time Interval (Recycling) | **0** | No restart every 29 hours |
| Identity | ApplicationPoolIdentity (default) | |

## 6. Folder permissions

The pool runs as `IIS AppPool\TRACK`. In PowerShell **as administrator**:

```powershell
icacls "D:\Sites\TRACK" /grant "IIS AppPool\TRACK:(OI)(CI)RX"
icacls "D:\Sites\TRACK\logs" /grant "IIS AppPool\TRACK:(OI)(CI)M"
icacls "D:\TRACK-data" /grant "IIS AppPool\TRACK:(OI)(CI)M"
```

Restrict `D:\TRACK-data` to that pool and administrators: it holds everyone's encrypted keys.

## 7. Website

**IIS Manager → Sites → Add Website**:

| Setting | Value |
|---|---|
| Site name | `TRACK` |
| Application pool | **TRACK** (click **Select**) |
| Physical path | `D:\Sites\TRACK` |
| Binding | **https**, port 443, host name `track.example.com`, the company certificate |

Open `https://track.example.com` on the server. The first request takes a few seconds while IIS starts Node; then you see **Sign in with Atlassian**.

To run TRACK under an existing site instead (e.g. `https://apps.example.com/track`), ask before doing it: TRACK expects to be at the root of its address.

## 8. Atlassian console

At https://developer.atlassian.com/console/myapps/ → TRACK:

1. **Authorization → OAuth 2.0 (3LO)**: add `https://track.example.com/api/auth/callback`. Keep the localhost ones for your PC.
2. **Distribution**: turn **Sharing** on, or only you can sign in.

## Updating to a new version

1. On your PC: `npm run build`.
2. On the server: **Application Pools → TRACK → Stop**.
3. Replace the files in `D:\Sites\TRACK`, **except `.env.local`**.
4. **Start** the pool.

The data folder isn't touched, so nobody loses anything.

## If something goes wrong

Check `D:\Sites\TRACK\logs\` first: TRACK's own messages and errors are there.

| What you see | Why |
|---|---|
| **500.19** | HttpPlatformHandler isn't installed |
| **502.3** or **502.5** | TRACK didn't start. Read the newest file in `logs\`. Common causes: `node\node.exe` missing, or the pool can't read the folder (step 6) |
| Errors mention syntax, `??` or `node:` | It ran on the server's old Node: `node\node.exe` is missing from the site folder |
| **This address isn't allowed** | The address isn't `TRACK_BASE_URL`; add other names to `TRACK_ALLOWED_HOSTS` |
| Atlassian says **redirect_uri is not registered** | The callback in step 8 doesn't match `TRACK_BASE_URL` exactly |
| Can't save to-dos, keys or comments ("refused") | `TRACK_BASE_URL` doesn't match the address in the browser |
| Everyone has to sign in again after an update | `TRACK_SECRET` changed, or `TRACK_DATA_DIR` points somewhere new |
| To-dos or keys don't save (permission errors in `logs\`) | The pool needs Modify on `D:\TRACK-data` (step 6) |

## Without HttpPlatformHandler

If IT won't install HttpPlatformHandler, use URL Rewrite + Application Request Routing instead:

1. Rename `web.arr.config` to `web.config`.
2. Run `start-app.cmd` as a Windows scheduled task at startup.

IIS then only forwards requests to `localhost:3000`.
