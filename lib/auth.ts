import { cookies } from 'next/headers';
import crypto from 'node:crypto';
import { getDb, nowIso } from '@/lib/db/index';
import { ApiError } from '@/lib/api/helpers';
import type { AuthUser } from '@/lib/types';

/**
 * Lightweight local accounts. Passwords are stored as scrypt hashes with a
 * per-user salt; sessions are random opaque tokens stored hashed in SQLite.
 * Login is optional so the studio stays accessible locally, but every project
 * and background task records the signed-in account that created it.
 */
const SESSION_COOKIE = 'storyloom_session';
const SESSION_TTL_DAYS = 30;

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  created_at: string;
}

function rowToUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    createdAt: row.created_at,
  };
}

function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return `${actualSalt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

function validateCredentials(username: string, password: string): { username: string; password: string } {
  const cleanUsername = normalizeUsername(username);
  if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
    throw new ApiError(400, 'Username must be 3–32 characters using letters, numbers, dots, hyphens, or underscores.');
  }
  if (password.length < 6 || password.length > 200) {
    throw new ApiError(400, 'Password must be at least 6 characters.');
  }
  return { username: cleanUsername, password };
}

export function registerUser(input: { username: string; password: string; displayName?: string }): AuthUser {
  const { username, password } = validateCredentials(input.username, input.password);
  const displayName = (input.displayName || input.username).trim().slice(0, 60) || username;
  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
  if (existing) throw new ApiError(409, 'That username is already taken. Try signing in instead.');
  const id = crypto.randomUUID();
  const now = nowIso();
  db.prepare(
    `INSERT INTO users (id, username, display_name, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, username, displayName, hashPassword(password), now, now);
  return { id, username, displayName, createdAt: now };
}

export function authenticateUser(username: string, password: string): AuthUser {
  const cleanUsername = normalizeUsername(username);
  const row = getDb()
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(cleanUsername) as unknown as UserRow | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new ApiError(401, 'Wrong username or password.');
  }
  return rowToUser(row);
}

export function createSession(userId: string): string {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('base64url');
  const now = nowIso();
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    hashToken(token),
    userId,
    expires,
    now,
  );
  return token;
}

export function getUserBySessionToken(token: string): AuthUser | null {
  if (!token) return null;
  const row = getDb()
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), nowIso()) as unknown as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function destroySessionToken(token: string): void {
  if (!token) return;
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const token = await getSessionToken();
  return token ? getUserBySessionToken(token) : null;
}

export async function getCurrentActor(): Promise<{ userId: string | null; displayName: string }> {
  const user = await getCurrentUser();
  return { userId: user?.id ?? null, displayName: user?.displayName ?? 'Guest' };
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
    secure: process.env.COOKIE_SECURE === 'true',
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) destroySessionToken(token);
  store.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    secure: process.env.COOKIE_SECURE === 'true',
  });
}
