import { createHash, timingSafeEqual } from "node:crypto";

/** Constant-time comparison of two secrets of any length (T-16). */
export function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * True when the request carries `Authorization: Bearer $CRON_SECRET`. Without a configured
 * secret nothing is accepted, not even an empty or "undefined" header (T-16).
 */
export function hasCronSecret(request: Request, secret: string | undefined): boolean {
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  return given !== "" && sameSecret(given, secret);
}
