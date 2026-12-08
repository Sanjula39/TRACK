import { hostname as machineName } from "node:os";
import { isIP } from "node:net";

/**
 * Request checks that run in proxy.ts before any route:
 * - hostAllowed: refuse unknown Host names (stops DNS-rebinding pages reading TRACK through your browser).
 * - sameOriginWrite: refuse POST/PUT/PATCH/DELETE sent by another website (stops cross-site request forgery).
 */

const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "::1"]);

/** "host:port" or "[::1]:port" → lowercase hostname */
export function hostnameOf(hostHeader: string | null): string {
  if (!hostHeader) return "";
  const host = hostHeader.trim().toLowerCase();
  if (host.startsWith("[")) return host.slice(1, host.indexOf("]"));
  return host.replace(/:\d+$/, "");
}

function extraHosts(): string[] {
  const base = process.env.TRACK_BASE_URL?.trim();
  const list = (process.env.TRACK_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (base) {
    try {
      list.push(new URL(base).hostname.toLowerCase());
    } catch {
      // ignore a malformed TRACK_BASE_URL here; redirects report it
    }
  }
  return list;
}

/**
 * Allowed: this PC's names, any IP address (rebinding needs a domain name),
 * the machine name, TRACK_BASE_URL's host, and TRACK_ALLOWED_HOSTS ("track.example.com, *.corp.local").
 */
export function hostAllowed(hostHeader: string | null): boolean {
  const host = hostnameOf(hostHeader);
  if (!host) return false;
  if (LOCAL_NAMES.has(host) || host.endsWith(".localhost") || isIP(host)) return true;
  const machine = machineName().toLowerCase();
  if (host === machine || host.startsWith(`${machine}.`)) return true;
  return extraHosts().some((allowed) =>
    allowed.startsWith("*.") ? host.endsWith(allowed.slice(1)) : host === allowed,
  );
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** TRACK_BASE_URL's "host:port", e.g. "track.example.com" for https://track.example.com. */
function baseHost(): string | null {
  const base = process.env.TRACK_BASE_URL?.trim();
  if (!base) return null;
  try {
    return new URL(base).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * A browser always sends Origin (and Sec-Fetch-Site) on a cross-site POST, so a write is
 * allowed only when they say it came from TRACK itself. Tools like curl send neither and are allowed.
 */
export function sameOriginWrite(method: string, headers: Headers): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  const origin = headers.get("origin");
  const fetchSite = headers.get("sec-fetch-site");
  if (origin) {
    try {
      const from = new URL(origin).host.toLowerCase();
      // Behind IIS the Host header can be "localhost:3000" while the page was TRACK_BASE_URL.
      return from === (headers.get("host") ?? "").toLowerCase() || from === baseHost();
    } catch {
      return false;
    }
  }
  if (fetchSite) return fetchSite === "same-origin" || fetchSite === "none";
  return true;
}
