import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export interface SqlStatement {
  run: (...params: unknown[]) => { changes: number | bigint; lastInsertRowid: number | bigint };
  get: (...params: unknown[]) => Record<string, unknown> | undefined;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}

export interface SqlDatabase {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqlStatement;
  close: () => void;
}

interface NodeSqliteModule {
  DatabaseSync: new (location: string, options?: { readOnly?: boolean }) => SqlDatabase;
}

function isSameFilePath(a: string, b: string): boolean {
  if (!a || !b) return false;
  const resolvedA = path.resolve(a);
  const resolvedB = path.resolve(b);
  return process.platform === 'win32'
    ? resolvedA.toLowerCase() === resolvedB.toLowerCase()
    : resolvedA === resolvedB;
}

const nodeRequire = createRequire(__filename);

let activeDb: SqlDatabase | null = null;
let activeDbPath = '';
let transactionDepth = 0;

// Formats a local YYYY-MM-DD calendar date tag for backup filenames.
export function formatLocalDateTag(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Opens or returns the active SQLite database connection with WAL and foreign keys enabled.
export function openDatabase(dbPath: string): SqlDatabase {
  if (activeDb && activeDbPath === dbPath) return activeDb;
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqliteMod = nodeRequire('node:sqlite') as NodeSqliteModule;
  const db = new sqliteMod.DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  activeDb = db;
  activeDbPath = dbPath;
  return db;
}

// Returns the currently open SQLite database instance.
export function getDatabase(): SqlDatabase {
  if (!activeDb) {
    throw new Error('SQLite database has not been initialized.');
  }
  return activeDb;
}

// Returns the absolute filesystem path of the active SQLite file.
export function getDatabasePath(): string {
  return activeDbPath;
}

// Closes the active SQLite connection cleanly.
export function closeDatabase(): void {
  transactionDepth = 0;
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }
}

// Runs a synchronous SQLite mutation atomically with reentrant SAVEPOINT support.
export function runInTransaction<T>(fn: (db: SqlDatabase) => T): T {
  const db = getDatabase();
  const isOuter = transactionDepth === 0;
  const savepoint = `sp_${transactionDepth + 1}`;
  if (isOuter) {
    db.exec('BEGIN IMMEDIATE;');
  } else {
    db.exec(`SAVEPOINT ${savepoint};`);
  }
  transactionDepth += 1;
  try {
    const result = fn(db);
    if (isOuter) {
      db.exec('COMMIT;');
    } else {
      db.exec(`RELEASE SAVEPOINT ${savepoint};`);
    }
    return result;
  } catch (err) {
    try {
      if (isOuter) {
        db.exec('ROLLBACK;');
      } else {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint};`);
      }
    } catch {
      // Ignore rollback errors if connection already reset.
    }
    throw err;
  } finally {
    transactionDepth = Math.max(0, transactionDepth - 1);
  }
}

// Creates a safe consistent SQLite backup file atomically using VACUUM INTO.
export function backupDatabaseTo(destinationPath: string): void {
  const db = getDatabase();
  if (isSameFilePath(destinationPath, activeDbPath)) {
    throw new Error('Backup destination cannot overwrite the active database file.');
  }
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  const tempPath = `${destinationPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    db.prepare('VACUUM INTO ?;').run(tempPath);
    fs.renameSync(tempPath, destinationPath);
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // Ignore cleanup failure for temporary backup artifact.
      }
    }
    throw err;
  }
}

// Runs a daily rotating automatic backup and trims old snapshots beyond retentionCount.
export function runRotatingAutoBackup(
  backupDir: string,
  retentionCount = 7,
  force = false
): { skipped: boolean; filePath: string } {
  fs.mkdirSync(backupDir, { recursive: true });
  const dateTag = formatLocalDateTag();
  const fileName = `auto-backup-${dateTag}.db`;
  const targetPath = path.join(backupDir, fileName);

  if (!force && fs.existsSync(targetPath)) {
    return { skipped: true, filePath: targetPath };
  }

  backupDatabaseTo(targetPath);

  const maxKeep = Math.max(1, Math.floor(retentionCount));
  const existing = fs
    .readdirSync(backupDir)
    .filter((f) => /^auto-backup-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort()
    .reverse();

  for (const stale of existing.slice(maxKeep)) {
    try {
      fs.unlinkSync(path.join(backupDir, stale));
    } catch {
      // Ignore cleanup errors on locked stale backup files.
    }
  }

  return { skipped: false, filePath: targetPath };
}

// Validates a backup file, saves a pre-restore safety snapshot, and replaces the active database.
export function restoreDatabaseFrom(
  sourcePath: string,
  onReopened: () => void,
  options?: { safetyBackupDir?: string }
): { safetyBackupPath: string | null } {
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Selected backup file does not exist.');
  }
  if (isSameFilePath(sourcePath, activeDbPath)) {
    throw new Error('Cannot restore from the currently active database file.');
  }
  const sqliteMod = nodeRequire('node:sqlite') as NodeSqliteModule;
  const probe = new sqliteMod.DatabaseSync(sourcePath, { readOnly: true });
  try {
    const row = probe.prepare('PRAGMA integrity_check;').get();
    const status = row ? String(Object.values(row)[0]) : '';
    if (status.toLowerCase() !== 'ok') {
      throw new Error('Selected file failed SQLite integrity verification.');
    }
    const tables = probe
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','products','sales');")
      .all();
    if (tables.length < 3) {
      throw new Error('Selected SQLite file is not a valid store database backup.');
    }
    const fkErrors = probe.prepare('PRAGMA foreign_key_check;').all();
    if (fkErrors.length > 0) {
      throw new Error('Selected backup failed foreign-key consistency verification.');
    }
    const activeAdmins = probe
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE is_active = 1 AND role = 'admin';")
      .get();
    if (Number(activeAdmins?.cnt ?? 0) < 1) {
      throw new Error('Selected backup has no active admin account.');
    }
  } finally {
    probe.close();
  }

  let safetyBackupPath: string | null = null;
  if (options?.safetyBackupDir && activeDb) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    safetyBackupPath = path.join(options.safetyBackupDir, `pre-restore-${stamp}.db`);
    backupDatabaseTo(safetyBackupPath);
  }

  const targetPath = activeDbPath;
  const removeSidecars = () => {
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${targetPath}${suffix}`;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }
  };

  closeDatabase();
  try {
    removeSidecars();
    fs.copyFileSync(sourcePath, targetPath);
    openDatabase(targetPath);
    onReopened();
    return { safetyBackupPath };
  } catch (err) {
    closeDatabase();
    if (safetyBackupPath && fs.existsSync(safetyBackupPath)) {
      try {
        removeSidecars();
        fs.copyFileSync(safetyBackupPath, targetPath);
        openDatabase(targetPath);
      } catch {
        // Preserve original restore error when rollback also fails.
      }
    }
    throw err;
  }
}
