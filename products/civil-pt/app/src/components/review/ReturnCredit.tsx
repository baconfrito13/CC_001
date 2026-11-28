"use client";

import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui";
import type { ReviewCopy } from "@/content/app/review";
import type { PublicSheet } from "@/lib/documents/dto";
import { type ReturnFailure, sendReturnCredit } from "./review-api";

/**
 * "Esta folha não funcionou" (US-05 criterion 7): gives a processed sheet in which nothing was
 * confirmed back to the lot it was charged to. A confirmation dialog first, because the sheet
 * stops being reviewable; the server decides whether it may (a confirmed group, or three returns
 * to the lot already, say no) and the page shows what it answered.
 */
export function ReturnCredit({
  sheetId,
  allowed,
  copy,
  onReturned,
}: {
  sheetId: string;
  /** Nothing confirmed, processed and not given back yet. */
  allowed: boolean;
  copy: ReviewCopy["returnCredit"];
  onReturned: (sheet: PublicSheet) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ReturnFailure | null>(null);
  const hintId = "return-hint";

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  async function confirm() {
    setSending(true);
    setFailure(null);
    const result = await sendReturnCredit(sheetId);
    setSending(false);
    if (result.ok) {
      setOpen(false);
      onReturned(result.sheet);
      return;
    }
    setFailure(result.reason);
  }

  const failureText: Record<ReturnFailure, string> = {
    has_confirmed: copy.errors.hasConfirmed,
    return_limit: copy.errors.returnLimit,
    not_ready: copy.errors.notReady,
    rate_limited: copy.errors.rateLimited,
    error: copy.errors.generic,
  };

  return (
    <div className="space-y-2">
      <button
        ref={trigger}
        type="button"
        disabled={!allowed}
        aria-describedby={allowed ? undefined : hintId}
        onClick={() => {
          setFailure(null);
          setOpen(true);
        }}
        data-testid="return-credit"
        className={button.secondary}
      >
        {copy.button}
      </button>
      {allowed ? null : (
        <p id={hintId} className="text-xs text-muted-foreground">
          {copy.hint}
        </p>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="return-title"
        aria-describedby="return-body"
        onClose={() => setOpen(false)}
        data-testid="return-dialog"
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
      >
        <h2 id="return-title" className="font-display text-xl font-semibold">
          {copy.title}
        </h2>
        <p id="return-body" className="mt-2 text-muted-foreground">
          {copy.body}
        </p>
        <div
          role="alert"
          data-testid="return-error"
          className={
            failure
              ? "mt-3 text-sm font-medium text-red-800 dark:text-red-300"
              : "sr-only"
          }
        >
          {failure ? failureText[failure] : ""}
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className={button.secondary}
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={sending}
            data-testid="return-confirm"
            className={button.primary}
          >
            {sending ? copy.sending : copy.confirm}
          </button>
        </div>
      </dialog>
    </div>
  );
}
