import { randomUUID } from "node:crypto";
import { graceEnd, refundedSheets } from "@/lib/billing/rules";
import type {
  Billing,
  BillingContact,
  BillingOverview,
  DisputeResult,
  ExpiredGrace,
  PaymentFailedResult,
  PlanKey,
  PurchaseKind,
  PurchaseRecord,
  PurchaseRefs,
  RecordPurchaseResult,
  RefundResult,
  SubscriptionChangeResult,
  SubscriptionRecord,
  UpsertSubscriptionResult,
} from "./billing-types";

/**
 * In-memory purchases, subscriptions and handled events, mirroring the SQL functions of
 * supabase/migrations/20261203100000_billing.sql rule for rule (tests/contract/billing.contract.ts
 * runs the same scenarios on both). Every method runs to completion without awaiting, so each
 * operation is atomic like its SQL counterpart.
 */

const OVERVIEW_PURCHASES = 20;

interface PurchaseRow extends PurchaseRecord {
  userId: string | null;
  stripeRef: string;
  paymentRef: string | null;
  revokedSheets: number;
  seq: number;
}

interface SubscriptionRow extends SubscriptionRecord {
  /** The newest Stripe snapshot applied: an older one is ignored. */
  syncedAt: Date;
}

/** What the billing needs from the ledger's lots (the memory ledger implements it). */
export interface BillingLedger {
  lotOfPurchase(
    purchaseId: string,
  ): { lotId: string; sheetsTotal: number; used: number } | undefined;
  shrinkLot(lotId: string, count: number, closedAt: Date | null): void;
}

export interface BillingWorld {
  ledger: BillingLedger;
  setFrozen(userId: string, frozen: boolean): void;
  contactOf(userId: string): BillingContact | undefined;
}

const copy = (row: SubscriptionRow): SubscriptionRecord => ({
  userId: row.userId,
  stripeSubscriptionId: row.stripeSubscriptionId,
  plan: row.plan,
  status: row.status,
  founderPrice: row.founderPrice,
  currentPeriodEnd: row.currentPeriodEnd,
  cancelAtPeriodEnd: row.cancelAtPeriodEnd,
  graceUntil: row.graceUntil,
});

export class MemoryBilling implements Billing {
  private readonly events = new Set<string>();
  /** Customers of erased accounts: remembered without the person (`deleted_customers`). */
  private readonly erasedCustomers = new Set<string>();
  private readonly customerByUser = new Map<string, string>();
  private readonly userByCustomer = new Map<string, string>();
  private readonly purchases = new Map<string, PurchaseRow>();
  private readonly subscriptions = new Map<string, SubscriptionRow>();
  private seq = 0;

  constructor(private readonly world: BillingWorld) {}

  async claimEvent(input: {
    eventId: string;
    type: string;
    now: Date;
  }): Promise<boolean> {
    if (this.events.has(input.eventId)) return false;
    this.events.add(input.eventId);
    return true;
  }

  async handledEvents(input: { eventIds: readonly string[] }): Promise<string[]> {
    return input.eventIds.filter((id) => this.events.has(id));
  }

  async releaseEvent(input: { eventId: string }): Promise<void> {
    this.events.delete(input.eventId);
  }

  async linkCustomer(input: { userId: string; customerId: string }): Promise<void> {
    if (this.customerByUser.has(input.userId)) return;
    if (this.userByCustomer.has(input.customerId)) return;
    this.customerByUser.set(input.userId, input.customerId);
    this.userByCustomer.set(input.customerId, input.userId);
  }

  async userOfCustomer(input: { customerId: string }): Promise<string | null> {
    return this.userByCustomer.get(input.customerId) ?? null;
  }

  async customerDeleted(input: { customerId: string }): Promise<boolean> {
    return this.erasedCustomers.has(input.customerId);
  }

  /**
   * US-15, like `delete_account`: the subscription and the customer link go, the purchases stay
   * for the fiscal retention but lose their owner, and the customer id is remembered.
   */
  deleteUser(userId: string): void {
    const customer = this.customerByUser.get(userId);
    if (customer) {
      this.erasedCustomers.add(customer);
      this.userByCustomer.delete(customer);
      this.customerByUser.delete(userId);
    }
    this.subscriptions.delete(userId);
    for (const row of this.purchases.values()) {
      if (row.userId === userId) row.userId = null;
    }
  }

  async customerOf(input: { userId: string }): Promise<string | null> {
    return this.customerByUser.get(input.userId) ?? null;
  }

  async contact(input: { userId: string }): Promise<BillingContact | null> {
    return this.world.contactOf(input.userId) ?? null;
  }

  async recordPurchase(input: {
    userId: string;
    kind: PurchaseKind;
    passSize: number | null;
    sheets: number;
    amountMinor: number;
    taxMinor: number;
    currency: string;
    stripeRef: string;
    paymentRef: string | null;
    now: Date;
  }): Promise<RecordPurchaseResult> {
    for (const row of this.purchases.values()) {
      if (row.stripeRef === input.stripeRef) {
        if (input.paymentRef && !row.paymentRef) row.paymentRef = input.paymentRef;
        return { purchaseId: row.id, created: false };
      }
    }
    if ((input.kind === "pass") !== (input.passSize !== null)) {
      throw new RangeError("invalid_purchase");
    }
    const row: PurchaseRow = {
      id: randomUUID(),
      userId: input.userId,
      kind: input.kind,
      passSize: input.passSize,
      sheets: input.sheets,
      amountMinor: input.amountMinor,
      taxMinor: input.taxMinor,
      currency: input.currency,
      status: "paid",
      refundedMinor: 0,
      createdAt: input.now,
      stripeRef: input.stripeRef,
      paymentRef: input.paymentRef,
      revokedSheets: 0,
      seq: ++this.seq,
    };
    this.purchases.set(row.id, row);
    return { purchaseId: row.id, created: true };
  }

  async upsertSubscription(input: {
    userId: string;
    subscriptionId: string;
    plan: PlanKey;
    founderPrice: boolean;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    eventAt: Date;
    now: Date;
  }): Promise<UpsertSubscriptionResult> {
    const previous = this.subscriptions.get(input.userId);
    if (previous && previous.stripeSubscriptionId === input.subscriptionId) {
      if (input.eventAt < previous.syncedAt) {
        return { applied: false, previous: copy(previous), current: copy(previous) };
      }
      const before = copy(previous);
      previous.plan = input.plan;
      previous.founderPrice = previous.founderPrice || input.founderPrice;
      previous.currentPeriodEnd = input.currentPeriodEnd ?? previous.currentPeriodEnd;
      previous.cancelAtPeriodEnd = input.cancelAtPeriodEnd;
      previous.syncedAt = input.eventAt;
      return { applied: true, previous: before, current: copy(previous) };
    }
    const row: SubscriptionRow = {
      userId: input.userId,
      stripeSubscriptionId: input.subscriptionId,
      plan: input.plan,
      status: "active",
      founderPrice: input.founderPrice,
      currentPeriodEnd: input.currentPeriodEnd,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd,
      graceUntil: null,
      syncedAt: input.eventAt,
    };
    this.subscriptions.set(input.userId, row);
    return {
      applied: true,
      previous: previous ? copy(previous) : null,
      current: copy(row),
    };
  }

  private subscriptionOf(
    userId: string,
    subscriptionId: string,
  ): SubscriptionRow | undefined {
    const row = this.subscriptions.get(userId);
    return row?.stripeSubscriptionId === subscriptionId ? row : undefined;
  }

  async paymentFailed(input: {
    userId: string;
    subscriptionId: string;
    graceDays: number;
    now: Date;
  }): Promise<PaymentFailedResult> {
    const row = this.subscriptionOf(input.userId, input.subscriptionId);
    if (!row) return { ok: false, reason: "not_found" };
    if (row.status === "active") {
      row.status = "past_due";
      row.graceUntil = graceEnd(input.now, input.graceDays);
      return { ok: true, changed: true, plan: row.plan, graceUntil: row.graceUntil };
    }
    return { ok: true, changed: false, plan: row.plan, graceUntil: row.graceUntil };
  }

  async paymentSucceeded(input: {
    userId: string;
    subscriptionId: string;
    now: Date;
  }): Promise<SubscriptionChangeResult> {
    const row = this.subscriptionOf(input.userId, input.subscriptionId);
    if (!row) return { ok: false, reason: "not_found" };
    if (row.status === "past_due") {
      row.status = "active";
      row.graceUntil = null;
      return { ok: true, changed: true, plan: row.plan };
    }
    return { ok: true, changed: false, plan: row.plan };
  }

  async cancelSubscription(input: {
    userId: string;
    subscriptionId: string;
    now: Date;
  }): Promise<SubscriptionChangeResult> {
    const row = this.subscriptionOf(input.userId, input.subscriptionId);
    if (!row) return { ok: false, reason: "not_found" };
    if (row.status === "canceled") return { ok: true, changed: false, plan: row.plan };
    row.status = "canceled";
    row.graceUntil = null;
    return { ok: true, changed: true, plan: row.plan };
  }

  async expireGraces(input: { now: Date; limit: number }): Promise<ExpiredGrace[]> {
    const due = [...this.subscriptions.values()]
      .filter(
        (row) =>
          row.status === "past_due" &&
          row.graceUntil !== null &&
          row.graceUntil <= input.now,
      )
      .sort((a, b) => (a.graceUntil?.getTime() ?? 0) - (b.graceUntil?.getTime() ?? 0))
      .slice(0, input.limit);
    for (const row of due) {
      row.status = "canceled";
      row.graceUntil = null;
    }
    return due.map((row) => ({
      userId: row.userId,
      stripeSubscriptionId: row.stripeSubscriptionId,
      plan: row.plan,
    }));
  }

  private find(refs: PurchaseRefs): PurchaseRow | undefined {
    const wanted = new Set(refs);
    return [...this.purchases.values()]
      .sort((a, b) => a.seq - b.seq)
      .find(
        (row) =>
          wanted.has(row.stripeRef) || (row.paymentRef && wanted.has(row.paymentRef)),
      );
  }

  async applyRefund(input: {
    refs: PurchaseRefs;
    chargedMinor: number;
    refundedMinor: number;
    now: Date;
  }): Promise<RefundResult> {
    if (!(input.chargedMinor > 0) || input.refundedMinor < 0) {
      throw new RangeError("invalid_amounts");
    }
    const row = this.find(input.refs);
    if (!row) return { found: false };
    const full = input.refundedMinor >= input.chargedMinor;
    const lot = this.world.ledger.lotOfPurchase(row.id);
    let revoked = 0;
    if (lot) {
      revoked = refundedSheets({
        granted: row.sheets,
        unused: lot.sheetsTotal - lot.used,
        alreadyRevoked: row.revokedSheets,
        chargedMinor: input.chargedMinor,
        refundedMinor: input.refundedMinor,
      });
      this.world.ledger.shrinkLot(lot.lotId, revoked, full ? input.now : null);
    }
    row.refundedMinor = Math.max(row.refundedMinor, input.refundedMinor);
    row.revokedSheets += revoked;
    if (full) row.status = "refunded";
    return {
      found: true,
      userId: row.userId,
      kind: row.kind,
      status: row.status,
      revoked,
      keptUsed: lot?.used ?? 0,
    };
  }

  private thaw(userId: string | null): void {
    if (userId === null) return;
    const stillDisputed = [...this.purchases.values()].some(
      (row) => row.userId === userId && row.status === "disputed",
    );
    this.world.setFrozen(userId, stillDisputed);
  }

  async disputeOpened(input: { refs: PurchaseRefs; now: Date }): Promise<DisputeResult> {
    const row = this.find(input.refs);
    if (!row) return { found: false };
    if (row.status !== "refunded") {
      row.status = "disputed";
      if (row.userId !== null) this.world.setFrozen(row.userId, true);
    }
    return { found: true, userId: row.userId, status: row.status };
  }

  async disputeClosed(input: {
    refs: PurchaseRefs;
    won: boolean;
    now: Date;
  }): Promise<DisputeResult> {
    const row = this.find(input.refs);
    if (!row) return { found: false };
    if (input.won) {
      if (row.status === "disputed") row.status = "paid";
    } else {
      const gross = row.amountMinor + row.taxMinor;
      if (gross > 0) {
        await this.applyRefund({
          refs: input.refs,
          chargedMinor: gross,
          refundedMinor: gross,
          now: input.now,
        });
      } else {
        row.status = "refunded";
      }
    }
    this.thaw(row.userId);
    return { found: true, userId: row.userId, status: row.status };
  }

  async overview(input: { userId: string; limit?: number }): Promise<BillingOverview> {
    const subscription = this.subscriptions.get(input.userId);
    const purchases = [...this.purchases.values()]
      .filter((row) => row.userId === input.userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.seq - a.seq)
      .slice(0, Math.max(input.limit ?? OVERVIEW_PURCHASES, 0))
      .map(
        (row): PurchaseRecord => ({
          id: row.id,
          kind: row.kind,
          passSize: row.passSize,
          sheets: row.sheets,
          amountMinor: row.amountMinor,
          taxMinor: row.taxMinor,
          currency: row.currency,
          status: row.status,
          refundedMinor: row.refundedMinor,
          createdAt: row.createdAt,
        }),
      );
    return {
      subscription: subscription ? copy(subscription) : null,
      purchases,
      hasCustomer: this.customerByUser.has(input.userId),
    };
  }

  // Test support (the e2e suite, through /api/dev/payments): age an account's billing as if the
  // events had happened `ms` earlier, instead of moving the clock of a shared server.

  /** Make a subscription's grace end `ms` earlier (US-08 criterion 10). */
  ageGrace(userId: string, ms: number): void {
    const row = this.subscriptions.get(userId);
    if (row?.graceUntil) row.graceUntil = new Date(row.graceUntil.getTime() - ms);
  }
}
