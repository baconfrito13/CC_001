"use client";

import { useSearchParams } from "next/navigation";

/** Stripe sends a customer who closed the payment page back with `?pagamento=cancelado`. */
export function CheckoutCancelled({ message }: { message: string }) {
  if (useSearchParams().get("pagamento") !== "cancelado") return null;
  return (
    <p
      role="status"
      className="mb-8 rounded-lg border border-muted-foreground/50 bg-card p-4 font-medium text-card-foreground"
    >
      {message}
    </p>
  );
}
