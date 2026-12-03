import { NextRequest, NextResponse } from 'next/server';

const emailLocks = new Map<string, Promise<unknown>>();

export const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
  'Surrogate-Control': 'no-store',
};

/**
 * Returns a JSON response with strict no-store headers so browsers/proxies never serve stale user state.
 */
export function noStoreJson(body: unknown, status: number = 200) {
  return NextResponse.json(body, {
    status,
    headers: NO_STORE_HEADERS,
  });
}

/**
 * Safely parses JSON values and unwraps accidentally double/multi-stringified JSON blobs.
 */
export function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined || val === '') return fallback;

  let current: unknown = val;
  for (let i = 0; i < 10 && typeof current === 'string'; i++) {
    const trimmed = current.trim();
    if (!trimmed) return fallback;
    try {
      current = JSON.parse(trimmed);
    } catch {
      return fallback;
    }
  }

  if (current === null || current === undefined || typeof current === 'string') {
    return fallback;
  }

  if (Array.isArray(fallback)) {
    return (Array.isArray(current) ? current : fallback) as T;
  }

  if (fallback && typeof fallback === 'object') {
    return (typeof current === 'object' && !Array.isArray(current) ? current : fallback) as T;
  }

  return current as T;
}

/**
 * Serializes read-modify-write DB operations per user email so concurrent saves/deletes never overwrite each other.
 */
export async function withUserDbLock<T>(email: string, fn: () => Promise<T>): Promise<T> {
  const key = email.toLowerCase().trim();
  const previous = emailLocks.get(key) || Promise.resolve();

  let resolveResult!: (value: T | PromiseLike<T>) => void;
  let rejectResult!: (reason?: unknown) => void;
  const resultPromise = new Promise<T>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });

  const nextTail = previous.then(
    async () => {
      try {
        const res = await fn();
        resolveResult(res);
      } catch (err) {
        rejectResult(err);
      }
    },
    async () => {
      try {
        const res = await fn();
        resolveResult(res);
      } catch (err) {
        rejectResult(err);
      }
    }
  );

  emailLocks.set(key, nextTail);
  nextTail.finally(() => {
    if (emailLocks.get(key) === nextTail) {
      emailLocks.delete(key);
    }
  });

  return resultPromise;
}

/**
 * Resolves the authenticated or explicitly specified user email from body, query string, or session cookies.
 */
export function resolveRequestEmail(request: NextRequest, bodyEmail?: string): string | null {
  if (bodyEmail && bodyEmail.includes('@')) {
    return bodyEmail.toLowerCase().trim();
  }

  const queryEmail = request.nextUrl.searchParams.get('email');
  if (queryEmail && queryEmail.includes('@')) {
    return queryEmail.toLowerCase().trim();
  }

  const userCookie =
    request.cookies.get('sap_user_session')?.value ||
    request.cookies.get('sap_google_user')?.value;

  if (userCookie) {
    try {
      let decoded = userCookie;
      try {
        decoded = decodeURIComponent(userCookie);
      } catch {}
      const parsed = JSON.parse(decoded);
      if (parsed?.email && String(parsed.email).includes('@')) {
        return String(parsed.email).toLowerCase().trim();
      }
    } catch {}
  }

  return null;
}

/**
 * Strips non-owner access to leaked legacy owner Meta App credentials.
 */
export function stripLeakedOwnerMetaApps(email: string, settings: any): any {
  if (!settings || typeof settings !== 'object') return settings;
  const cleanEmail = email.toLowerCase().trim();
  if (cleanEmail === 'suzaldhiman@gmail.com') return settings;

  const copy = { ...settings };
  if (Array.isArray(copy.metaApps)) {
    copy.metaApps = copy.metaApps.filter(
      (a: any) =>
        a &&
        a.appId !== '933161523075809' &&
        a.appId !== '853147413771186' &&
        a.name !== 'rahul  App' &&
        a.name !== 'suzal app'
    );
  }
  if (copy.metaAppId === '933161523075809' || copy.metaAppId === '853147413771186') {
    copy.metaAppId = '';
    copy.metaAppSecret = '';
  }
  return copy;
}
