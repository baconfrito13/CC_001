"use client";

import { useEffect, useRef } from "react";
import { button } from "@/components/ui";
import type { ReviewCopy } from "@/content/app/review";
import type { TrustAnswer } from "@/lib/data/types";

/**
 * The trust question (US-05 criterion 3). A native modal dialog: focus goes to the first answer
 * ("Sim"), stays inside until it is closed, Escape leaves it ("Responder mais tarde") and the
 * focus goes back to where it was. The three answers are real buttons, so Enter and Space work.
 */
export function TrustDialog({
  open,
  sending,
  error,
  copy,
  onAnswer,
  onClose,
}: {
  open: boolean;
  sending: boolean;
  error: boolean;
  copy: ReviewCopy["trust"];
  onAnswer: (answer: TrustAnswer) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const choices: [TrustAnswer, string][] = [
    ["yes", copy.yes],
    ["almost", copy.almost],
    ["no", copy.no],
  ];

  return (
    <dialog
      ref={dialog}
      aria-labelledby="trust-title"
      onClose={onClose}
      data-testid="trust-dialog"
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
    >
      <h2 id="trust-title" className="font-display text-xl font-semibold">
        {copy.title}
      </h2>
      <div className="mt-5 flex flex-wrap gap-3">
        {choices.map(([answer, label]) => (
          <button
            key={answer}
            type="button"
            disabled={sending}
            onClick={() => onAnswer(answer)}
            data-answer={answer}
            className={answer === "yes" ? button.primary : button.secondary}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        role="alert"
        className={
          error ? "mt-3 text-sm font-medium text-red-800 dark:text-red-300" : "sr-only"
        }
      >
        {error ? copy.error : ""}
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {sending ? copy.sending : ""}
        </p>
        <button type="button" onClick={onClose} className={button.secondary}>
          {copy.later}
        </button>
      </div>
    </dialog>
  );
}
