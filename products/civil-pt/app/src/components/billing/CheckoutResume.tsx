"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { startCheckout } from "./checkout-client";

/**
 * After signing in, the visitor lands on the pricing page with `?escolha=<offer>`: this opens the
 * payment page of that offer at once, so the choice made before the sign-in is the one paid for
 * (US-12 criterion 3). Nothing else on the page is disturbed when the parameter is absent or not
 * an offer, and a failure says so and leaves the buttons to choose again.
 */
export function CheckoutResume(props: {
  locale: string;
  offerIds: readonly string[];
  resuming: string;
  failed: string;
}) {
  const chosen = useSearchParams().get("escolha");
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const valid = chosen !== null && props.offerIds.includes(chosen);

  useEffect(() => {
    if (!valid || started.current || chosen === null) return;
    started.current = true;
    startCheckout(chosen, props.locale).then((outcome) => {
      if (outcome.kind === "redirect") window.location.assign(outcome.url);
      else setFailed(true);
    });
  }, [valid, chosen, props.locale]);

  if (!valid) return null;
  return (
    <p
      role="status"
      className="mb-8 rounded-lg border border-muted-foreground/50 bg-card p-4 font-medium text-card-foreground"
    >
      {failed ? props.failed : props.resuming}
    </p>
  );
}
