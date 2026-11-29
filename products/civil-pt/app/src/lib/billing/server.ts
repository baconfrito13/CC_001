import "server-only";
import { getBilling } from "./context";
import type { AccountView } from "./service";

/** What the account page reads: the balance, the subscription and the purchases of one account. */
export async function loadAccountView(userId: string): Promise<AccountView> {
  return (await getBilling()).service.account({ userId });
}

/** Whether the launch price of Company is still on offer (a yes or a no). */
export async function founderPriceAvailable(userId?: string): Promise<boolean> {
  return (await getBilling()).service.founderAvailable(userId);
}
