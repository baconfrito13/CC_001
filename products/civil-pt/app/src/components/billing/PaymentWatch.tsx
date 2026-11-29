"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Stripe sends the customer back before its webhook has always arrived. While the account does
 * not show the purchase yet, ask the server again every two seconds, up to fifteen times
 * (US-08 criterion 1 allows the webhook ten seconds).
 */
export function PaymentWatch({ message }: { message: string }) {
  const router = useRouter();

  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      router.refresh();
      if (tries >= 15) clearInterval(timer);
    }, 2000);
    return () => clearInterval(timer);
  }, [router]);

  return (
    <p
      role="status"
      data-testid="payment-confirming"
      className="rounded-lg border border-muted-foreground/50 bg-card p-4 font-medium text-card-foreground"
    >
      {message}
    </p>
  );
}
