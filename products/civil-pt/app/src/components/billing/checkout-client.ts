import { localizedPath } from "@/lib/locale-path";

/**
 * The browser's side of POST /api/checkout, shared by the plan buttons and the page that resumes a
 * choice made before signing in (US-12 criterion 3). `signIn` means "go to the sign-in page, then
 * come back to the pricing page with this offer already chosen".
 */

export type CheckoutOutcome =
  | { kind: "redirect"; url: string }
  | { kind: "sign-in"; url: string }
  | { kind: "error"; reason: "generic" | "rateLimited" | "alreadySubscribed" };

/** Where to come back to after signing in: the pricing page with the offer in the address. */
export function resumePath(locale: string, offerId: string): string {
  return `${localizedPath(locale, "/pricing")}?escolha=${encodeURIComponent(offerId)}`;
}

export function signInPath(locale: string, offerId: string): string {
  return `${localizedPath(locale, "/entrar")}?next=${encodeURIComponent(resumePath(locale, offerId))}`;
}

export async function startCheckout(
  offerId: string,
  locale: string,
): Promise<CheckoutOutcome> {
  try {
    const response = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offer: offerId, locale }),
    });
    if (response.status === 401)
      return { kind: "sign-in", url: signInPath(locale, offerId) };
    if (response.status === 429) return { kind: "error", reason: "rateLimited" };
    if (response.status === 409) return { kind: "error", reason: "alreadySubscribed" };
    if (!response.ok) return { kind: "error", reason: "generic" };
    const body = (await response.json()) as { url?: unknown };
    return typeof body.url === "string"
      ? { kind: "redirect", url: body.url }
      : { kind: "error", reason: "generic" };
  } catch {
    return { kind: "error", reason: "generic" };
  }
}
