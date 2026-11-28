import { describe, expect, it } from "vitest";
import {
  effectiveStatus,
  eurOf,
  graceEnd,
  lotExpiry,
  refundedSheets,
} from "@/lib/billing/rules";

const T0 = new Date("2026-03-01T10:00:00.000Z");

describe("lot validity and grace (US-08 criteria 4, 8 and 10, US-12 criterion 6)", () => {
  it("a lot is valid for exactly N days from the instant of payment", () => {
    expect(lotExpiry(T0, 90).toISOString()).toBe("2026-05-30T10:00:00.000Z");
    expect(lotExpiry(T0, 1).toISOString()).toBe("2026-03-02T10:00:00.000Z");
  });

  it("the grace period ends N days after the first failed payment", () => {
    expect(graceEnd(T0, 7).toISOString()).toBe("2026-03-08T10:00:00.000Z");
    expect(graceEnd(T0, 0).getTime()).toBe(T0.getTime());
  });
});

describe("money in the events (US-08.1, US-12.1)", () => {
  it("shows euros with two decimals at most, never floating point noise", () => {
    expect(eurOf(12_900)).toBe(129);
    expect(eurOf(7_900)).toBe(79);
    expect(eurOf(10_750)).toBe(107.5);
    expect(eurOf(1)).toBe(0.01);
    expect(eurOf(29)).toBe(0.29);
  });
});

describe("how many sheets a refund takes back (US-12.4, US-08.11)", () => {
  const pass60 = { granted: 60, chargedMinor: 15_867, alreadyRevoked: 0 };

  it("US-12.4: a refund of 129 x 50/60 on a Pass 60 with 10 used takes the 50 unused sheets", () => {
    // Charged with VAT at 23 %: 158.67; the refund of 107.50 net is 132.23 gross. The ratio
    // is what counts, so the VAT does not change the answer.
    expect(
      refundedSheets({
        granted: 60,
        unused: 50,
        alreadyRevoked: 0,
        chargedMinor: 12_900,
        refundedMinor: 10_750,
      }),
    ).toBe(50);
    expect(
      refundedSheets({
        ...pass60,
        unused: 50,
        refundedMinor: Math.round(10_750 * 1.23),
      }),
    ).toBe(50);
  });

  it("US-08.11: a full refund takes every unused sheet and leaves the used ones", () => {
    expect(
      refundedSheets({
        granted: 50,
        unused: 20,
        alreadyRevoked: 0,
        chargedMinor: 9_900,
        refundedMinor: 9_900,
      }),
    ).toBe(20);
    expect(
      refundedSheets({
        granted: 50,
        unused: 50,
        alreadyRevoked: 0,
        chargedMinor: 9_900,
        refundedMinor: 9_900,
      }),
    ).toBe(50);
  });

  it("a small goodwill refund does not empty the balance", () => {
    expect(
      refundedSheets({
        granted: 60,
        unused: 60,
        alreadyRevoked: 0,
        chargedMinor: 12_900,
        refundedMinor: 2_000,
      }),
    ).toBe(9);
    expect(
      refundedSheets({
        granted: 60,
        unused: 60,
        alreadyRevoked: 0,
        chargedMinor: 12_900,
        refundedMinor: 100,
      }),
    ).toBe(0);
  });

  it("refunds are cumulative: a second event counts what the first already took", () => {
    // First 50 %, then 100 % in total: 30 sheets already gone, the other 30 unused go now.
    expect(
      refundedSheets({
        granted: 60,
        unused: 30,
        alreadyRevoked: 30,
        chargedMinor: 12_900,
        refundedMinor: 12_900,
      }),
    ).toBe(30);
    // The same cumulative amount again (a replayed or reordered event) takes nothing more.
    expect(
      refundedSheets({
        granted: 60,
        unused: 30,
        alreadyRevoked: 30,
        chargedMinor: 12_900,
        refundedMinor: 6_450,
      }),
    ).toBe(0);
  });

  it("never takes more than the unused sheets, so the balance cannot go negative", () => {
    expect(
      refundedSheets({
        granted: 60,
        unused: 5,
        alreadyRevoked: 0,
        chargedMinor: 12_900,
        refundedMinor: 12_900,
      }),
    ).toBe(5);
    expect(
      refundedSheets({
        granted: 60,
        unused: 0,
        alreadyRevoked: 0,
        chargedMinor: 12_900,
        refundedMinor: 12_900,
      }),
    ).toBe(0);
  });

  it("refuses nonsense amounts", () => {
    expect(() =>
      refundedSheets({
        granted: 60,
        unused: 10,
        alreadyRevoked: 0,
        chargedMinor: 0,
        refundedMinor: 10,
      }),
    ).toThrow(RangeError);
    expect(() =>
      refundedSheets({
        granted: 60,
        unused: 10,
        alreadyRevoked: 0,
        chargedMinor: 100,
        refundedMinor: -1,
      }),
    ).toThrow(RangeError);
  });
});

describe("the status to show (US-08 criterion 10)", () => {
  it("a past-due subscription is cancelled from the instant its grace ends, not before", () => {
    const sub = { status: "past_due" as const, graceUntil: graceEnd(T0, 7) };
    expect(effectiveStatus(sub, new Date(graceEnd(T0, 7).getTime() - 1))).toBe(
      "past_due",
    );
    expect(effectiveStatus(sub, graceEnd(T0, 7))).toBe("canceled");
    expect(effectiveStatus(sub, new Date(graceEnd(T0, 7).getTime() + 1))).toBe(
      "canceled",
    );
  });

  it("other statuses are shown as they are", () => {
    expect(effectiveStatus({ status: "active", graceUntil: null }, T0)).toBe("active");
    expect(effectiveStatus({ status: "canceled", graceUntil: null }, T0)).toBe(
      "canceled",
    );
    expect(effectiveStatus({ status: "past_due", graceUntil: null }, T0)).toBe(
      "past_due",
    );
  });
});
