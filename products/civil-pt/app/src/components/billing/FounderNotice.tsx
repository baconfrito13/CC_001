"use client";

import { useEffect, useState } from "react";

/**
 * "Launch price: €79/month for the first 10 companies", shown only while a place is free. The
 * page is built once and cached, so the answer comes from the server when the page opens
 * (GET /api/billing/founder). No struck-through price and no countdown, on purpose.
 */
export function FounderNotice({ text }: { text: string }) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/billing/founder")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { available?: unknown } | null) => {
        if (!cancelled) setAvailable(body?.available === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;
  return (
    <p data-testid="founder-notice" className="mt-2 text-sm font-medium text-accent">
      {text}
    </p>
  );
}
