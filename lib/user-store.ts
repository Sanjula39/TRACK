import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Per-user data for sign-in mode, kept in data/users.json (git-ignored).
 * Every token and key is encrypted with AES-256-GCM using TRACK_SECRET,
 * so the file alone is useless without .env.local.
 */

/** TRACK_DATA_DIR puts the data outside the app folder (e.g. on a server), so redeploys can't wipe it. */
const DATA_DIR = process.env.TRACK_DATA_DIR?.trim() || path.join(process.cwd(), "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");

/** An encrypted value: base64 iv.tag.ciphertext */
type Sealed = string;

export interface StoredUser {
  accountId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  /** Jira site the user signed in to */
  site: { cloudId: string; url: string; name: string };
  atlassian: { accessToken: Sealed; refreshToken: Sealed | null; expiresAt: number };
  azure?: { org: string; project: string | null; pat: Sealed; expiresOn: string | null; verifiedAt: string };
  teams?: { flowUrl: Sealed; savedAt: string };
  cursor?: { apiKey: Sealed; savedAt: string };
  /** Bumped on sign-out; sessions signed with an older version stop working. */
  sessionVersion?: number;
  createdAt: string;
  lastSignIn: string;
}

function secretKey(): Buffer {
  const secret = process.env.TRACK_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error("TRACK_SECRET is missing or too short (needs 32+ characters) in .env.local.");
  }
  return createHash("sha256").update(secret).digest();
}

export function seal(value: string): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function unseal(sealed: Sealed): string | null {
  try {
    const [iv, tag, data] = sealed.split(".").map((p) => Buffer.from(p, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Last four characters, for showing a saved key without revealing it. */
export function hint(sealed: Sealed | undefined): string | null {
  const value = sealed ? unseal(sealed) : null;
  return value ? `••••${value.slice(-4)}` : null;
}

function readAll(): Record<string, StoredUser> {
  try {
    return JSON.parse(readFileSync(USERS_FILE, "utf8")) as Record<string, StoredUser>;
  } catch {
    return {};
  }
}

function writeAll(users: Record<string, StoredUser>) {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${USERS_FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(users, null, 2), { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, USERS_FILE);
}

export function getUser(accountId: string): StoredUser | null {
  return readAll()[accountId] ?? null;
}

export function saveUser(user: StoredUser) {
  const users = readAll();
  users[user.accountId] = user;
  writeAll(users);
}

export function updateUser(accountId: string, change: (user: StoredUser) => StoredUser): StoredUser | null {
  const users = readAll();
  const current = users[accountId];
  if (!current) return null;
  users[accountId] = change(current);
  writeAll(users);
  return users[accountId];
}
