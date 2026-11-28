import { randomUUID } from "node:crypto";
import { createAccountService } from "@/lib/account/service";
import { createLogger } from "@/lib/core/logger";
import { MemoryDataStore } from "@/lib/data/memory";
import { ConsoleEmailSender } from "@/lib/email/console";
import { createTracker, MemoryEventSink } from "@/lib/events";
import { MemoryObjectStorage } from "@/lib/storage/memory";

export const T0 = new Date("2026-12-01T10:00:00.000Z");

/** The account service on the memory adapters, a clock the test moves and a provider it can break. */
export function accountWorld(
  options: {
    limits?: Partial<{
      samplesPerHour: number;
      exportsPerHour: number;
      deletesPerHour: number;
    }>;
    failCancel?: boolean;
    failEmail?: boolean;
  } = {},
) {
  let clock = T0;
  const store = new MemoryDataStore();
  const storage = new MemoryObjectStorage("test-storage-secret-0123456789");
  const sink = new MemoryEventSink();
  const email = new ConsoleEmailSender(() => {});
  const cancelled: string[] = [];
  const state = {
    failCancel: options.failCancel ?? false,
    failEmail: options.failEmail ?? false,
  };
  if (state.failEmail) {
    email.send = async () => {
      throw new Error("mail down");
    };
  }
  const service = createAccountService({
    store,
    storage,
    billing: {
      name: "mock",
      async cancelSubscription(id: string) {
        if (state.failCancel) throw new Error("provider down");
        cancelled.push(id);
      },
    },
    email,
    events: createTracker([sink], { now: () => clock }),
    log: createLogger(() => {}),
    now: () => clock,
    newId: () => randomUUID(),
    salt: "test-salt-0123456789abcdef",
    limits: {
      samplesPerHour: 10,
      exportsPerHour: 10,
      deletesPerHour: 10,
      ...options.limits,
    },
  });

  /** An account with an email, a language and a 5 sheet trial, like a new sign-up. */
  async function newUser(
    address = `${randomUUID()}@empresa-exemplo.pt`,
    locale: "en" | "pt" = "pt",
  ) {
    const id = randomUUID();
    store.addUser(id, { email: address, locale });
    await store.ledger.grantTrial({
      userId: id,
      email: address,
      sheets: 5,
      days: 14,
      now: T0,
    });
    return { id, email: address, locale };
  }

  return {
    store,
    storage,
    email,
    service,
    cancelled,
    state,
    newUser,
    events: (name: Parameters<MemoryEventSink["named"]>[0]) => sink.named(name),
    advance(ms: number) {
      clock = new Date(clock.getTime() + ms);
    },
  };
}
