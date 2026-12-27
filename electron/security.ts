import path from 'node:path';

const TRUSTED_DEV_HOSTS = new Set(['127.0.0.1', 'localhost']);
const PRINT_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; script-src \'none\';" />';

// Returns a validated localhost Vite dev server URL only when running unpackaged.
export function resolveTrustedDevServerUrl(
  rawUrl: string | undefined,
  isPackaged: boolean
): string | null {
  if (isPackaged || !rawUrl?.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!TRUSTED_DEV_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

// Checks whether a main-window navigation target stays within allowed local files or the dev server.
export function isAllowedNavigationUrl(
  targetUrl: string,
  trustedDevUrl: string | null,
  allowedDistDir?: string
): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'file:') {
      if (!allowedDistDir) return true;
      const distResolved = path.resolve(allowedDistDir).replace(/\\/g, '/').toLowerCase();
      let filePath = decodeURIComponent(parsed.pathname);
      if (/^\/[a-z]:/i.test(filePath)) filePath = filePath.slice(1);
      const targetResolved = path.resolve(filePath).replace(/\\/g, '/').toLowerCase();
      return targetResolved === distResolved || targetResolved.startsWith(`${distResolved}/`);
    }
    if (trustedDevUrl) {
      const devOrigin = new URL(trustedDevUrl).origin;
      return parsed.origin === devOrigin;
    }
    return false;
  } catch {
    return false;
  }
}

// Strips script tags and injects a strict offline CSP header into receipt HTML before printing.
export function injectStrictPrintCsp(rawHtml: string): string {
  const withoutScripts = rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  if (/<head\b[^>]*>/i.test(withoutScripts)) {
    return withoutScripts.replace(/<head\b[^>]*>/i, (match) => `${match}${PRINT_CSP_META}`);
  }
  return `<!doctype html><html><head>${PRINT_CSP_META}</head><body>${withoutScripts}</body></html>`;
}

// Validates and normalizes an optional backup directory path to block traversal or system roots.
export function sanitizeBackupDirectory(rawDir: string | undefined | null): string {
  const trimmed = String(rawDir ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('\0')) {
    throw new Error('Backup directory path contains invalid characters.');
  }
  const segments = trimmed.split(/[\\/]+/);
  if (segments.includes('..')) {
    throw new Error('Backup directory path cannot contain relative traversal segments.');
  }
  const resolved = path.resolve(trimmed);
  const root = path.parse(resolved).root;
  if (resolved.toLowerCase() === root.toLowerCase()) {
    throw new Error('Backup directory cannot be a drive root.');
  }
  const normalizedLower = resolved.replace(/\\/g, '/').toLowerCase();
  const envBlocked = [
    process.env.SystemRoot,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.ProgramData,
  ]
    .filter((entry): entry is string => Boolean(entry?.trim()))
    .map((entry) => path.resolve(entry).replace(/\\/g, '/').toLowerCase());
  const blockedPrefixes = [
    '/windows',
    'c:/windows',
    'c:/program files',
    'c:/program files (x86)',
    'c:/programdata',
    '/etc',
    '/usr',
    '/bin',
    '/sbin',
    ...envBlocked,
  ];
  if (
    blockedPrefixes.some(
      (prefix) => normalizedLower === prefix || normalizedLower.startsWith(`${prefix}/`)
    )
  ) {
    throw new Error('Backup directory cannot point to a protected system folder.');
  }
  return resolved;
}

interface FailureRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
  lockoutLevel: number;
}

// Tracks failed authentication or override attempts with progressive temporary lockouts.
export class AuthRateLimiter {
  private readonly records = new Map<string, FailureRecord>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly baseLockoutMs: number;
  private readonly maxLockoutMs: number;

  constructor(options?: {
    maxAttempts?: number;
    windowMs?: number;
    baseLockoutMs?: number;
    maxLockoutMs?: number;
  }) {
    this.maxAttempts = options?.maxAttempts ?? 5;
    this.windowMs = options?.windowMs ?? 5 * 60 * 1000;
    this.baseLockoutMs = options?.baseLockoutMs ?? 60 * 1000;
    this.maxLockoutMs = options?.maxLockoutMs ?? 15 * 60 * 1000;
  }

  // Throws an error if the identifier is currently locked out.
  assertAllowed(key: string, now = Date.now()): void {
    const rec = this.records.get(key);
    if (!rec) return;
    if (rec.lockedUntil > now) {
      const waitSeconds = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
      throw new Error(`Too many failed attempts. Please try again in ${waitSeconds} second(s).`);
    }
    if (now - rec.firstAttemptAt > this.windowMs && rec.lockedUntil <= now) {
      this.records.delete(key);
    }
  }

  // Records a failed attempt and activates lockout once the failure threshold is reached.
  recordFailure(key: string, now = Date.now()): void {
    const existing = this.records.get(key);
    if (!existing || (now - existing.firstAttemptAt > this.windowMs && existing.lockedUntil <= now)) {
      this.records.set(key, {
        count: 1,
        firstAttemptAt: now,
        lockedUntil: 0,
        lockoutLevel: 0,
      });
      return;
    }

    existing.count += 1;
    if (existing.count >= this.maxAttempts) {
      const lockoutMs = Math.min(
        this.maxLockoutMs,
        this.baseLockoutMs * Math.pow(2, existing.lockoutLevel)
      );
      existing.lockedUntil = now + lockoutMs;
      existing.lockoutLevel += 1;
      existing.count = 0;
      existing.firstAttemptAt = now;
    }
  }

  // Clears tracked failure state after a successful authentication.
  recordSuccess(key: string): void {
    this.records.delete(key);
  }
}
