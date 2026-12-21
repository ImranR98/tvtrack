import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const databasePath = process.env.DATABASE_PATH || './data/tvtrack.db';
if (databasePath !== ':memory:') {
  mkdirSync(dirname(resolve(databasePath)), { recursive: true });
}

const JOURNAL_MODES = new Set(['DELETE', 'TRUNCATE', 'PERSIST', 'MEMORY', 'WAL', 'OFF']);
const journalMode = (process.env.SQLITE_JOURNAL_MODE || 'WAL').toUpperCase();
if (!JOURNAL_MODES.has(journalMode)) {
  console.error(`Invalid SQLITE_JOURNAL_MODE: ${process.env.SQLITE_JOURNAL_MODE}`);
  process.exit(1);
}

export const db = new DatabaseSync(databasePath);

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = ${journalMode};
  PRAGMA busy_timeout = 5000;
`);

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
const DATE_PATTERN = "'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'";

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    jellyfin_user_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );

  CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
    tmdb_id INTEGER NOT NULL CHECK (tmdb_id > 0),
    created_at TEXT NOT NULL DEFAULT ${NOW},
    UNIQUE (media_type, tmdb_id)
  );

  CREATE TABLE IF NOT EXISTS watch_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_id INTEGER NOT NULL REFERENCES media(id),
    created_by_user_id INTEGER NOT NULL REFERENCES users(id),
    planned_date TEXT CHECK (
      planned_date IS NULL OR (
        planned_date GLOB ${DATE_PATTERN} AND date(planned_date) IS planned_date
      )
    ),
    in_progress_date TEXT CHECK (
      in_progress_date IS NULL OR (
        in_progress_date GLOB ${DATE_PATTERN} AND date(in_progress_date) IS in_progress_date
      )
    ),
    finished_date TEXT CHECK (
      finished_date IS NULL OR (
        finished_date GLOB ${DATE_PATTERN} AND date(finished_date) IS finished_date
      )
    ),
    dropped_date TEXT CHECK (
      dropped_date IS NULL OR (
        dropped_date GLOB ${DATE_PATTERN} AND date(dropped_date) IS dropped_date
      )
    ),
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    CHECK (planned_date IS NOT NULL OR in_progress_date IS NOT NULL),
    CHECK (finished_date IS NULL OR dropped_date IS NULL),
    CHECK (planned_date IS NULL OR in_progress_date IS NULL OR planned_date <= in_progress_date),
    CHECK (
      finished_date IS NULL OR (
        (planned_date IS NULL OR planned_date <= finished_date) AND
        (in_progress_date IS NULL OR in_progress_date <= finished_date)
      )
    ),
    CHECK (
      dropped_date IS NULL OR (
        (planned_date IS NULL OR planned_date <= dropped_date) AND
        (in_progress_date IS NULL OR in_progress_date <= dropped_date)
      )
    )
  );

  CREATE TABLE IF NOT EXISTS watch_participants (
    watch_id INTEGER NOT NULL REFERENCES watch_records(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    rating NUMERIC CHECK (
      rating IS NULL OR (
        typeof(rating) IN ('integer', 'real') AND rating BETWEEN 1 AND 10
      )
    ),
    notes TEXT,
    added_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    PRIMARY KEY (watch_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_watch_participants_user
    ON watch_participants(user_id, watch_id);

  CREATE INDEX IF NOT EXISTS idx_watch_records_media
    ON watch_records(media_id);
`);

export function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}

export function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}

export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
