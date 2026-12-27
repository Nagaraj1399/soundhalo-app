import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let db: DatabaseSync | null = null;

/** The drill log. Falls back to memory where the disk is read-only. */
export function getDb(): DatabaseSync {
  if (db) return db;
  try {
    const dir = path.resolve(process.cwd(), 'data');
    fs.mkdirSync(dir, { recursive: true });
    db = new DatabaseSync(path.join(dir, 'soundhalo.db'));
    db.exec('PRAGMA journal_mode = WAL;');
  } catch (e) {
    console.warn('Using a log in memory:', e instanceof Error ? e.message : e);
    db = new DatabaseSync(':memory:');
  }
  return db;
}
