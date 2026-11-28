import type { MemoryWorkspace } from "./memory-workspace";
import type {
  AccountData,
  DeleteAccountResult,
  OpenSampleResult,
  SampleProjectInput,
} from "./types";

/**
 * The in-memory account half of the contract (US-11 and US-15), rule for rule the SQL functions
 * of supabase/migrations/20261204100000_account.sql; the contract suite proves it. Every method
 * runs to completion without awaiting, so it is as atomic as its SQL transaction.
 */
export interface MemoryAccountWorld {
  workspace: MemoryWorkspace;
  userExists(userId: string): boolean;
  /** Remove the account from every part of the store (each part knows its own rows). */
  deleteUser(userId: string): void;
}

export class MemoryAccount implements AccountData {
  /** Audit lines of erased accounts (`audit_log`); test support reads them. */
  readonly audit: { action: string; target: string; at: Date }[] = [];

  constructor(private readonly world: MemoryAccountWorld) {}

  async createSampleProject(input: SampleProjectInput): Promise<OpenSampleResult> {
    if (!this.world.userExists(input.userId)) return { ok: false, reason: "not_found" };
    return this.world.workspace.createSample(input);
  }

  async deleteAccount(input: {
    userId: string;
    auditRef: string;
    now: Date;
  }): Promise<DeleteAccountResult> {
    if (!this.world.userExists(input.userId)) return { ok: false, reason: "not_found" };
    this.world.deleteUser(input.userId);
    this.audit.push({ action: "account_deleted", target: input.auditRef, at: input.now });
    return { ok: true };
  }
}
