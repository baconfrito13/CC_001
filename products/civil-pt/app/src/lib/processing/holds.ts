/**
 * Test mode only: lets the e2e suite stop a sheet right after it is claimed (so the page can be
 * seen saying "A processar"), or make it fail with an internal error (US-04 criterion 4), through
 * `/api/dev/processing`. The executor only receives this hook when the development routes exist,
 * that is, when every test adapter is active and production refuses to start (src/lib/dev.ts).
 */

export type Hold = "hold" | "fail";

interface Entry {
  mode: Hold;
  waiters: (() => void)[];
}

const SLOT = Symbol.for("rastoplan.processingHolds");
type Holder = { [SLOT]?: Map<string, Entry> };

function registry(): Map<string, Entry> {
  const holder = globalThis as unknown as Holder; // reason: attaching a private symbol slot
  holder[SLOT] ??= new Map();
  return holder[SLOT];
}

/** A test that forgets to release a sheet must not leave the executor waiting for ever. */
export const MAX_HOLD_MS = 60_000;

export function setHold(sheetId: string, mode: Hold): void {
  const entries = registry();
  const existing = entries.get(sheetId);
  if (existing) {
    existing.mode = mode;
  } else {
    entries.set(sheetId, { mode, waiters: [] });
  }
}

/** Lets every run waiting on the sheet go on, and forgets the hold. */
export function releaseHold(sheetId: string): void {
  const entries = registry();
  const entry = entries.get(sheetId);
  entries.delete(sheetId);
  for (const wake of entry?.waiters ?? []) wake();
}

/** The executor's hook: waits while the sheet is held, throws when it is set to fail. */
export async function applyHold(sheetId: string): Promise<void> {
  const entry = registry().get(sheetId);
  if (!entry) return;
  if (entry.mode === "fail") {
    registry().delete(sheetId);
    throw new Error("injected failure (test mode)");
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, MAX_HOLD_MS);
    entry.waiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
