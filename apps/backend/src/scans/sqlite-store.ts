import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Scan, ScanStore } from "./store.ts";

/**
 * SQLite-backed scan store, so scans survive a backend restart. The whole Scan is kept as JSON in
 * one row; the columns alongside it (payer, target account, parent, created) are derived from that
 * JSON on every write and exist only to index the owner list query in `list`.
 *
 * It needs Node's built-in `node:sqlite`, which is behind `--experimental-sqlite`. The default
 * store is still `memoryStore`; this one is wired only when `SCAN_DB_PATH` is set, so a build
 * without the flag never loads this module.
 */
export function sqliteStore(path: string): ScanStore {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS scans (
      id TEXT PRIMARY KEY,
      payer TEXT,
      target_account TEXT,
      parent_id TEXT,
      created_at TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scans_payer ON scans (payer);
    CREATE INDEX IF NOT EXISTS idx_scans_target_account ON scans (target_account);
    CREATE INDEX IF NOT EXISTS idx_scans_created_at ON scans (created_at);
  `);

  const put = db.prepare(
    `INSERT INTO scans (id, payer, target_account, parent_id, created_at, data)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       payer = excluded.payer,
       target_account = excluded.target_account,
       parent_id = excluded.parent_id,
       created_at = excluded.created_at,
       data = excluded.data`,
  );
  const byId = db.prepare("SELECT data FROM scans WHERE id = ?");
  // The owner list: paid-for OR ran-against, newest first. Both arms use their own index.
  const byAccount = db.prepare(
    `SELECT data FROM scans
     WHERE payer = ? OR target_account = ?
     ORDER BY created_at DESC`,
  );

  const write = (scan: Scan) => {
    put.run(
      scan.id,
      scan.payment?.payer ?? null,
      scan.challenge.consent.target.hederaAccount,
      scan.parentId ?? null,
      scan.createdAt,
      JSON.stringify(scan),
    );
  };
  const read = (row: { data: string } | undefined): Scan | null =>
    row ? (JSON.parse(row.data) as Scan) : null;

  return {
    async create(fields) {
      const scan: Scan = {
        ...fields,
        findings: [],
        events: [],
        createdAt: new Date().toISOString(),
      };
      write(scan);
      return scan;
    },
    async get(id) {
      return read(byId.get(id) as { data: string } | undefined);
    },
    async update(id, patch) {
      const scan = read(byId.get(id) as { data: string } | undefined);
      if (!scan) throw new Error(`unknown scan ${id}`);
      Object.assign(scan, patch);
      write(scan);
      return scan;
    },
    async list(account) {
      const rows = byAccount.all(account, account) as { data: string }[];
      return rows.map((row) => JSON.parse(row.data) as Scan);
    },
  };
}
