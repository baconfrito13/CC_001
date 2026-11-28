import { randomUUID } from "node:crypto";
import { MemoryDataStore } from "@/lib/data/memory";
import { createRpcDataStore } from "@/lib/data/rpc";
import type { DataStore, SheetStatus } from "@/lib/data/types";
import { createMigratedDb } from "../support/pglite";
import { runnerRpc } from "../support/sql-rpc";
import type { SqlRunner } from "../support/sql-runner";

/**
 * What the contract suite needs besides the store itself: a way to create the rows the SQL
 * side requires (an account, a sheet that belongs to it, a purchase) and the memory side
 * mirrors with its registries. Users created here never carry the automatic trial lot of the
 * SQL trigger: tests grant trials explicitly, with their own clock.
 */
export interface Harness {
  readonly label: string;
  readonly store: DataStore;
  newUser(options?: { email?: string }): Promise<string>;
  /** Mark a sheet as processed, as slice S-04 will (the scale rules depend on it). */
  setSheetStatus(sheetId: string, status: SheetStatus): Promise<void>;
  newSheet(userId: string): Promise<string>;
  newPurchase(userId: string): Promise<string>;
  setFrozen(userId: string, frozen: boolean): Promise<void>;
  /** Make a project the sample one (what US-11 will do when it creates it). */
  markSample(projectId: string): Promise<void>;
  /** When the account was activated (`profiles.activated_at`), or null. */
  activatedAt(userId: string): Promise<Date | null>;
  deleteSheet(sheetId: string): Promise<void>;
  /** How many Excel exports of this project were recorded (`map_exports`). */
  exportCount(projectId: string): Promise<number>;
  close(): Promise<void>;
}

export function createMemoryHarness(): Harness {
  const store = new MemoryDataStore();
  return {
    label: "memory",
    store,
    async newUser(options) {
      const id = randomUUID();
      store.addUser(id, options?.email ? { email: options.email } : {});
      return id;
    },
    async setSheetStatus(sheetId, status) {
      store.workspace.setSheetStatus(sheetId, status);
    },
    async newSheet(userId) {
      const id = randomUUID();
      store.addSheet(id, userId);
      return id;
    },
    async newPurchase() {
      return randomUUID();
    },
    async setFrozen(userId, frozen) {
      store.setFrozen(userId, frozen);
    },
    async markSample(projectId) {
      store.workspace.markSample(projectId);
    },
    async activatedAt(userId) {
      return store.review.activatedAt(userId) ?? null;
    },
    async deleteSheet(sheetId) {
      store.removeSheet(sheetId);
    },
    async exportCount(projectId) {
      return store.map.exportCount(projectId);
    },
    async close() {},
  };
}

/** The SQL functions of the migration, run on PGlite as the service role. */
export async function createSqlHarness(
  existing?: SqlRunner & { close?: () => Promise<unknown> },
): Promise<Harness> {
  const db = existing ?? (await createMigratedDb());
  const store = createRpcDataStore(runnerRpc(db), "supabase");
  return {
    label: "sql",
    store,
    async newUser(options) {
      const id = randomUUID();
      await db.query("insert into auth.users (id, email) values ($1, $2)", [
        id,
        options?.email ?? `${id}@example.test`,
      ]);
      // The signup trigger granted a trial with the real clock: remove it, tests grant their own.
      await db.query("delete from public.sheet_lots where user_id = $1", [id]);
      await db.query("delete from public.trial_grants where user_id = $1", [id]);
      return id;
    },
    async setSheetStatus(sheetId, status) {
      await db.query("update public.sheets set status = $2 where id = $1", [
        sheetId,
        status,
      ]);
    },
    async newSheet(userId) {
      const projectId = randomUUID();
      const documentId = randomUUID();
      const sheetId = randomUUID();
      await db.query(
        "insert into public.projects (id, user_id, name) values ($1, $2, 'Contract')",
        [projectId, userId],
      );
      await db.query(
        `insert into public.documents (id, project_id, user_id, storage_path, file_name, size_bytes)
         values ($1, $2, $3, $4, 'contract.pdf', 1000)`,
        [documentId, projectId, userId, `${userId}/${projectId}/${documentId}.pdf`],
      );
      await db.query(
        `insert into public.sheets (id, document_id, project_id, user_id, page_no, width_pt, height_pt)
         values ($1, $2, $3, $4, 1, 1190.55, 841.89)`,
        [sheetId, documentId, projectId, userId],
      );
      return sheetId;
    },
    async newPurchase(userId) {
      const id = randomUUID();
      await db.query(
        `insert into public.purchases (id, user_id, kind, pass_size, amount_minor, stripe_ref)
         values ($1, $2, 'pass', 20, 5900, $3)`,
        [id, userId, `pi_${id}`],
      );
      return id;
    },
    async setFrozen(userId, frozen) {
      await db.query("update public.profiles set frozen = $2 where id = $1", [
        userId,
        frozen,
      ]);
    },
    async markSample(projectId) {
      await db.query("update public.projects set is_sample = true where id = $1", [
        projectId,
      ]);
    },
    async activatedAt(userId) {
      const result = await db.query<{ activated_at: Date | string | null }>(
        "select activated_at from public.profiles where id = $1",
        [userId],
      );
      const value = result.rows[0]?.activated_at;
      return value ? new Date(value) : null;
    },
    async deleteSheet(sheetId) {
      await db.query("delete from public.sheets where id = $1", [sheetId]);
    },
    async exportCount(projectId) {
      const result = await db.query<{ n: string }>(
        "select count(*) as n from public.map_exports where project_id = $1",
        [projectId],
      );
      return Number(result.rows[0]?.n ?? 0);
    },
    async close() {
      // A runner handed in by the caller is closed by the caller.
      if (!existing) await (db as { close: () => Promise<unknown> }).close();
    },
  };
}
