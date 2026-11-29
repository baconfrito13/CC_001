import { randomUUID } from "node:crypto";
import { trialEmailHash } from "@/lib/core/email";
import { MemoryAccount } from "./memory-account";
import { MemoryBilling } from "./memory-billing";
import { MemoryMap } from "./memory-map";
import { MemoryProcessing } from "./memory-processing";
import { MemoryReview } from "./memory-review";
import { MemoryUserDirectory, MemoryWorkspace } from "./memory-workspace";
import {
  ATTEMPT_LOCK_SECONDS,
  ATTEMPT_MAX_FAILURES,
  type AttemptFailure,
  type AttemptStatus,
  type Balance,
  type CommitResult,
  type DataStore,
  type FounderResult,
  type GrantLotResult,
  type Ledger,
  type LotOrigin,
  type PaidLotOrigin,
  type PurgedCounters,
  type QuotaState,
  type RateLimitResult,
  type ReleaseReason,
  type ReleaseResult,
  type ReserveResult,
  type RevokeResult,
  type SecurityStore,
  TRIAL_GRANT_RETENTION_MONTHS,
  type TrialResult,
} from "./types";

/**
 * In-memory implementation of the data contract, for development, unit tests and the e2e
 * suite. It mirrors the SQL functions of supabase/migrations/*_init.sql rule for rule; the
 * contract suite (tests/contract) proves they agree. Every method runs to completion without
 * awaiting, so each operation is atomic exactly like the SQL functions (SR-02).
 */

const DAY_MS = 86_400_000;
const MAX_RETURNS_PER_LOT = 3;

/**
 * `date - interval 'N months'` as PostgreSQL computes it: the same day of the month N months
 * earlier (clamped to the last day of a shorter month), at the same time of day, in UTC.
 */
function monthsBefore(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() - months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

interface Lot {
  id: string;
  userId: string;
  purchaseId: string | null;
  origin: LotOrigin;
  sheetsTotal: number;
  returnsUsed: number;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  seq: number;
}

interface Reservation {
  sheetId: string;
  lotId: string;
  userId: string;
  state: "reserved" | "committed" | "released";
  reason: ReleaseReason | null;
}

interface AttemptRow {
  failed: number;
  lockedUntil: Date | null;
  /** `auth_attempts.updated_at`: when the count last changed. */
  updatedAt: Date;
}

export class MemoryLedger implements Ledger {
  private readonly lots = new Map<string, Lot>();
  private readonly reservations = new Map<string, Reservation>();
  /** `trial_grants`: the hash of the e-mail, when it was granted and whose it still is (D-002). */
  private readonly trialHashes = new Map<
    string,
    { userId: string | null; createdAt: Date }
  >();
  private readonly founders = new Set<string>();
  private seq = 0;

  constructor(
    private readonly world: {
      users: Map<string, { frozen: boolean }>;
      sheets: { get(sheetId: string): { userId: string } | undefined };
    },
  ) {}

  private used(lotId: string): number {
    let count = 0;
    for (const r of this.reservations.values()) {
      if (r.lotId === lotId && r.state !== "released") count += 1;
    }
    return count;
  }

  /** US-15: the lots, the reservations and the founder place go with the account. */
  deleteUser(userId: string): void {
    for (const lot of [...this.lots.values()]) {
      if (lot.userId === userId) this.lots.delete(lot.id);
    }
    for (const reservation of [...this.reservations.values()]) {
      if (reservation.userId === userId) this.reservations.delete(reservation.sheetId);
    }
    this.founders.delete(userId);
    // The hash stays (one trial per e-mail), but it no longer points at anybody (US-15.2).
    for (const grant of this.trialHashes.values()) {
      if (grant.userId === userId) grant.userId = null;
    }
  }

  /**
   * `purge_counters`, for the trial records: the hash of an erased account's e-mail is kept for
   * 12 months after the trial was granted and then forgotten (the privacy policy's promise); the
   * hash of an account that still exists stays as long as the account does.
   */
  purgeTrialGrants(now: Date): number {
    const cutoff = monthsBefore(now, TRIAL_GRANT_RETENTION_MONTHS);
    let purged = 0;
    for (const [hash, grant] of [...this.trialHashes]) {
      if (grant.userId === null && grant.createdAt < cutoff) {
        this.trialHashes.delete(hash);
        purged += 1;
      }
    }
    return purged;
  }

  private usableLots(userId: string, now: Date): { lot: Lot; remaining: number }[] {
    return [...this.lots.values()]
      .filter((l) => l.userId === userId && l.revokedAt === null && l.expiresAt > now)
      .map((lot) => ({ lot, remaining: lot.sheetsTotal - this.used(lot.id) }))
      .filter((entry) => entry.remaining > 0)
      .sort(
        (a, b) =>
          a.lot.expiresAt.getTime() - b.lot.expiresAt.getTime() ||
          a.lot.createdAt.getTime() - b.lot.createdAt.getTime() ||
          a.lot.seq - b.lot.seq,
      );
  }

  private addLot(input: {
    userId: string;
    origin: LotOrigin;
    sheets: number;
    expiresAt: Date;
    purchaseId?: string;
    now: Date;
  }): Lot {
    const lot: Lot = {
      id: randomUUID(),
      userId: input.userId,
      purchaseId: input.purchaseId ?? null,
      origin: input.origin,
      sheetsTotal: input.sheets,
      returnsUsed: 0,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: input.now,
      seq: ++this.seq,
    };
    this.lots.set(lot.id, lot);
    return lot;
  }

  async grantLot(input: {
    userId: string;
    origin: PaidLotOrigin;
    sheets: number;
    expiresAt: Date;
    purchaseId?: string;
    now: Date;
  }): Promise<GrantLotResult> {
    if (!Number.isInteger(input.sheets) || input.sheets <= 0) {
      throw new RangeError("invalid_lot_size");
    }
    if (input.purchaseId) {
      for (const lot of this.lots.values()) {
        if (lot.purchaseId === input.purchaseId) return { lotId: lot.id, created: false };
      }
    }
    return { lotId: this.addLot(input).id, created: true };
  }

  async grantTrial(input: {
    userId: string;
    email: string;
    sheets: number;
    days: number;
    now: Date;
  }): Promise<TrialResult> {
    const hash = trialEmailHash(input.email);
    if (this.trialHashes.has(hash)) return { granted: false, reason: "already_used" };
    this.trialHashes.set(hash, { userId: input.userId, createdAt: input.now });
    const lot = this.addLot({
      userId: input.userId,
      origin: "trial",
      sheets: input.sheets,
      expiresAt: new Date(input.now.getTime() + input.days * DAY_MS),
      now: input.now,
    });
    return { granted: true, lotId: lot.id };
  }

  async reserveSheet(input: {
    userId: string;
    sheetId: string;
    now: Date;
  }): Promise<ReserveResult> {
    return this.reserveNow(input);
  }

  /**
   * The synchronous bodies of reserve, commit and release. The processing queue calls them
   * inside its own steps: an `await` between "reserve" and "queue" would let another request
   * in, which the SQL transaction (submit_sheet, finish_sheet) does not allow either.
   */
  reserveNow(input: { userId: string; sheetId: string; now: Date }): ReserveResult {
    const user = this.world.users.get(input.userId);
    if (!user) return { ok: false, reason: "not_found" };
    if (this.world.sheets.get(input.sheetId)?.userId !== input.userId) {
      return { ok: false, reason: "not_found" };
    }
    const existing = this.reservations.get(input.sheetId);
    if (existing && existing.state !== "released") {
      return { ok: true, already: true, lotId: existing.lotId };
    }
    if (user.frozen) return { ok: false, reason: "frozen" };

    const first = this.usableLots(input.userId, input.now)[0];
    if (!first) return { ok: false, reason: "no_balance" };
    this.reservations.set(input.sheetId, {
      sheetId: input.sheetId,
      lotId: first.lot.id,
      userId: input.userId,
      state: "reserved",
      reason: null,
    });
    return { ok: true, already: false, lotId: first.lot.id };
  }

  async commitSheet(input: { sheetId: string; now: Date }): Promise<CommitResult> {
    return this.commitNow(input);
  }

  commitNow(input: { sheetId: string; now: Date }): CommitResult {
    const reservation = this.reservations.get(input.sheetId);
    if (reservation?.state === "reserved") {
      reservation.state = "committed";
      return { ok: true, already: false };
    }
    if (reservation?.state === "committed") return { ok: true, already: true };
    return { ok: false, reason: "not_reserved" };
  }

  async releaseSheet(input: {
    sheetId: string;
    reason: ReleaseReason;
    now: Date;
  }): Promise<ReleaseResult> {
    return this.releaseNow(input);
  }

  releaseNow(input: {
    sheetId: string;
    reason: ReleaseReason;
    now: Date;
  }): ReleaseResult {
    if (!["failed", "raster", "low_diversity", "returned"].includes(input.reason)) {
      throw new RangeError("invalid_release_reason");
    }
    const reservation = this.reservations.get(input.sheetId);
    if (!reservation) return { ok: false, reason: "not_reserved" };
    if (reservation.state === "released") return { ok: true, already: true };

    if (input.reason === "returned") {
      if (reservation.state !== "committed")
        return { ok: false, reason: "not_committed" };
      const lot = this.lots.get(reservation.lotId);
      if (!lot || lot.returnsUsed >= MAX_RETURNS_PER_LOT) {
        return { ok: false, reason: "return_limit" };
      }
      lot.returnsUsed += 1;
    } else if (reservation.state !== "reserved") {
      return { ok: false, reason: "already_committed" };
    }
    reservation.state = "released";
    reservation.reason = input.reason;
    return { ok: true, already: false };
  }

  async revokeLot(input: { lotId: string; now: Date }): Promise<RevokeResult> {
    const lot = this.lots.get(input.lotId);
    if (!lot) return { ok: false, reason: "not_found" };
    if (lot.revokedAt) return { ok: true, already: true, keptUsed: lot.sheetsTotal };
    const keptUsed = this.used(lot.id);
    lot.sheetsTotal = keptUsed;
    lot.revokedAt = input.now;
    return { ok: true, already: false, keptUsed };
  }

  async balance(input: { userId: string; now: Date }): Promise<Balance> {
    const usable = this.usableLots(input.userId, input.now);
    return {
      available: usable.reduce((sum, entry) => sum + entry.remaining, 0),
      frozen: this.world.users.get(input.userId)?.frozen ?? false,
      lots: usable.map(({ lot, remaining }) => ({
        lotId: lot.id,
        origin: lot.origin,
        remaining,
        expiresAt: lot.expiresAt,
      })),
    };
  }

  async quotaState(input: { userId: string; now: Date }): Promise<QuotaState> {
    const latest = [...this.lots.values()]
      .filter((lot) => lot.userId === input.userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.seq - a.seq)[0];
    if (!latest) return { kind: "trial", trialUsedUp: false };
    return {
      kind: latest.origin,
      trialUsedUp:
        latest.origin === "trial" &&
        latest.revokedAt === null &&
        latest.expiresAt > input.now,
    };
  }

  /** The state of a sheet's reservation, if it ever had one. */
  reservationState(sheetId: string): "reserved" | "committed" | "released" | undefined {
    return this.reservations.get(sheetId)?.state;
  }

  async founderPriceAvailable(input: {
    userId: string;
    slots: number;
  }): Promise<boolean> {
    return this.founders.has(input.userId) || this.founders.size < input.slots;
  }

  // Billing (slice S-07): what a refund needs from the lot a purchase paid for.

  lotOfPurchase(
    purchaseId: string,
  ): { lotId: string; sheetsTotal: number; used: number } | undefined {
    for (const lot of this.lots.values()) {
      if (lot.purchaseId === purchaseId) {
        return { lotId: lot.id, sheetsTotal: lot.sheetsTotal, used: this.used(lot.id) };
      }
    }
    return undefined;
  }

  /** Take `count` unused sheets out of a lot; `closedAt` ends the lot (everything refunded). */
  shrinkLot(lotId: string, count: number, closedAt: Date | null): void {
    const lot = this.lots.get(lotId);
    if (!lot) return;
    lot.sheetsTotal -= count;
    if (closedAt && lot.revokedAt === null) lot.revokedAt = closedAt;
  }

  /** Test support: make every lot of an account `ms` older, as if bought earlier (e2e only). */
  ageLots(userId: string, ms: number): void {
    for (const lot of this.lots.values()) {
      if (lot.userId !== userId) continue;
      lot.expiresAt = new Date(lot.expiresAt.getTime() - ms);
      lot.createdAt = new Date(lot.createdAt.getTime() - ms);
    }
  }

  /**
   * Test support (e2e only): give every launch place back. The places are global to the server,
   * so a test that needs them free (or all taken) sets that state itself instead of relying on
   * what an earlier test or an earlier run left behind.
   */
  clearFounders(): void {
    this.founders.clear();
  }

  async tryFounderPrice(input: {
    userId: string;
    slots: number;
  }): Promise<FounderResult> {
    if (this.founders.has(input.userId)) return { granted: true, already: true };
    if (this.founders.size >= input.slots) return { granted: false, already: false };
    this.founders.add(input.userId);
    return { granted: true, already: false };
  }
}

class MemorySecurity implements SecurityStore {
  private readonly windows = new Map<string, number>();
  private readonly attempts = new Map<string, AttemptRow>();

  /** `purgeTrialGrants` lives with the ledger, which owns the trial records. */
  constructor(private readonly purgeTrialGrants: (now: Date) => number) {}

  async rateLimitHit(input: {
    key: string;
    limit: number;
    windowSeconds: number;
    now: Date;
  }): Promise<RateLimitResult> {
    if (input.windowSeconds <= 0 || input.limit < 0) {
      throw new RangeError("invalid_rate_limit");
    }
    const windowMs = input.windowSeconds * 1000;
    const start = Math.floor(input.now.getTime() / windowMs) * windowMs;
    const id = `${input.key}\u0000${start}`;
    const count = (this.windows.get(id) ?? 0) + 1;
    this.windows.set(id, count);
    return {
      allowed: count <= input.limit,
      count,
      remaining: Math.max(input.limit - count, 0),
      resetAt: new Date(start + windowMs),
    };
  }

  async attemptStatus(input: { emailHash: string; now: Date }): Promise<AttemptStatus> {
    const row = this.attempts.get(input.emailHash);
    if (!row) return { locked: false, failed: 0, lockedUntil: null };
    if (row.lockedUntil && row.lockedUntil > input.now) {
      return { locked: true, failed: row.failed, lockedUntil: row.lockedUntil };
    }
    if (row.lockedUntil) return { locked: false, failed: 0, lockedUntil: null };
    return { locked: false, failed: row.failed, lockedUntil: null };
  }

  async attemptFailed(input: {
    emailHash: string;
    now: Date;
    maxFailures?: number;
    lockSeconds?: number;
  }): Promise<AttemptFailure> {
    const max = input.maxFailures ?? ATTEMPT_MAX_FAILURES;
    const lockSeconds = input.lockSeconds ?? ATTEMPT_LOCK_SECONDS;
    const row = this.attempts.get(input.emailHash) ?? {
      failed: 0,
      lockedUntil: null,
      updatedAt: input.now,
    };
    if (row.lockedUntil && row.lockedUntil > input.now) {
      return {
        locked: true,
        justLocked: false,
        failed: row.failed,
        lockedUntil: row.lockedUntil,
      };
    }
    const failed = row.lockedUntil ? 1 : row.failed + 1;
    const lockedUntil =
      failed >= max ? new Date(input.now.getTime() + lockSeconds * 1000) : null;
    this.attempts.set(input.emailHash, { failed, lockedUntil, updatedAt: input.now });
    return {
      locked: lockedUntil !== null,
      justLocked: lockedUntil !== null,
      failed,
      lockedUntil,
    };
  }

  async attemptReset(input: { emailHash: string }): Promise<void> {
    this.attempts.delete(input.emailHash);
  }

  async purgeCounters(input: { now: Date }): Promise<PurgedCounters> {
    const windowCutoff = input.now.getTime() - 25 * 3_600_000;
    const attemptCutoff = input.now.getTime() - 24 * 3_600_000;
    let rateLimits = 0;
    for (const id of [...this.windows.keys()]) {
      const start = Number(id.slice(id.indexOf("\u0000") + 1));
      if (start < windowCutoff) {
        this.windows.delete(id);
        rateLimits += 1;
      }
    }
    let attempts = 0;
    for (const [hash, row] of [...this.attempts]) {
      const locked = row.lockedUntil !== null && row.lockedUntil >= input.now;
      if (!locked && row.updatedAt.getTime() < attemptCutoff) {
        this.attempts.delete(hash);
        attempts += 1;
      }
    }
    return {
      rateLimits,
      attempts,
      trialGrants: this.purgeTrialGrants(input.now),
    };
  }
}

export class MemoryDataStore implements DataStore {
  readonly name = "memory" as const;
  readonly ledger: MemoryLedger;
  readonly security: MemorySecurity;
  readonly directory = new MemoryUserDirectory();
  readonly workspace: MemoryWorkspace = new MemoryWorkspace(this.directory);
  readonly processing: MemoryProcessing;
  readonly review: MemoryReview;
  readonly map: MemoryMap;
  readonly billing: MemoryBilling;
  readonly account: MemoryAccount;
  private readonly users = new Map<string, { frozen: boolean }>();
  /** Sheets registered only for the ledger tests (no project or document behind them). */
  private readonly registeredSheets = new Map<string, { userId: string }>();

  constructor() {
    this.ledger = new MemoryLedger({
      users: this.users,
      sheets: {
        get: (sheetId) => {
          const owner = this.workspace.sheetOwner(sheetId);
          return owner ? { userId: owner } : this.registeredSheets.get(sheetId);
        },
      },
    });
    this.security = new MemorySecurity((now) => this.ledger.purgeTrialGrants(now));
    this.processing = new MemoryProcessing(this.workspace, this.ledger);
    this.review = new MemoryReview(this.workspace, this.ledger);
    this.map = new MemoryMap(this.workspace);
    this.billing = new MemoryBilling({
      ledger: this.ledger,
      setFrozen: (userId, frozen) => this.setFrozen(userId, frozen),
      contactOf: (userId) => {
        const user = this.directory.findById(userId);
        return user ? { email: user.email, locale: user.locale } : undefined;
      },
    });
    this.account = new MemoryAccount({
      workspace: this.workspace,
      userExists: (userId) => this.users.has(userId),
      deleteUser: (userId) => {
        this.workspace.deleteAllOf(userId);
        this.ledger.deleteUser(userId);
        this.review.deleteUser(userId);
        this.map.deleteUser(userId);
        this.billing.deleteUser(userId);
        this.directory.remove(userId);
        this.users.delete(userId);
      },
    });
  }

  async ping(): Promise<void> {}

  // Test-support: what the SQL side gets from `auth.users`, `profiles` and `sheets`.

  addUser(
    userId: string,
    options: {
      frozen?: boolean;
      email?: string;
      locale?: "en" | "pt";
      role?: "user" | "admin";
    } = {},
  ): void {
    this.users.set(userId, { frozen: options.frozen ?? false });
    if (options.email) {
      this.directory.add({
        id: userId,
        email: options.email,
        locale: options.locale ?? "pt",
        role: options.role ?? "user",
      });
    }
  }

  setFrozen(userId: string, frozen: boolean): void {
    const user = this.users.get(userId);
    if (user) user.frozen = frozen;
  }

  addSheet(sheetId: string, userId: string): void {
    this.registeredSheets.set(sheetId, { userId });
  }

  removeSheet(sheetId: string): void {
    this.registeredSheets.delete(sheetId);
  }
}

/** Is this the memory store? By shape, not `instanceof` (see `isConsoleEmailSender`). */
export function isMemoryDataStore(store: DataStore): store is MemoryDataStore {
  return store.name === "memory" && "directory" in store;
}
