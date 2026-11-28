"use client";

import { type FormEvent, useId, useState } from "react";
import { button, input } from "@/components/ui";
import type { ProjectsCopy } from "@/content/app/projects";
import type { PublicSheet } from "@/lib/documents/dto";
import { fill } from "@/lib/format";
import { formatScale, parseScaleRatio, SCALE_PRESETS } from "@/lib/scale";

type Status = "idle" | "saving" | "saved" | "invalid" | "error";

const CUSTOM = "custom";

function initialChoice(ratio: number | null): string {
  if (ratio === null) return "";
  return (SCALE_PRESETS as readonly number[]).includes(ratio) ? String(ratio) : CUSTOM;
}

/**
 * The scale of one sheet (US-03). It shows what is known (detected, or chosen by the person),
 * says plainly when nothing was detected, and lets the person pick 1:50, 1:100, 1:200, 1:500 or
 * any whole value from 1:1 to 1:10000. Nothing is saved until "Confirmar escala".
 */
export function ScaleControl({
  sheet,
  sheetNumber,
  copy,
  onSaved,
}: {
  sheet: PublicSheet;
  sheetNumber: number;
  copy: ProjectsCopy["scale"];
  onSaved: (sheet: PublicSheet) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState(initialChoice(sheet.scaleRatio));
  const [custom, setCustom] = useState(
    sheet.scaleRatio !== null && initialChoice(sheet.scaleRatio) === CUSTOM
      ? String(sheet.scaleRatio)
      : "",
  );
  const [status, setStatus] = useState<Status>("idle");
  const [savedLabel, setSavedLabel] = useState("");

  const selectedRatio =
    choice === CUSTOM ? parseScaleRatio(custom) : parseScaleRatio(choice);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedRatio === null) {
      setStatus("invalid");
      return;
    }
    setStatus("saving");
    try {
      const response = await fetch(`/api/sheets/${sheet.id}/scale`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ratio: selectedRatio }),
      });
      const body = (await response.json().catch(() => null)) as {
        sheet?: PublicSheet;
      } | null;
      if (!response.ok || !body?.sheet) {
        setStatus("error");
        return;
      }
      setSavedLabel(formatScale(selectedRatio));
      setStatus("saved");
      onSaved(body.sheet);
    } catch {
      setStatus("error");
    }
  }

  const message =
    status === "invalid"
      ? copy.invalid
      : status === "error"
        ? copy.error
        : status === "saved"
          ? fill(copy.saved, { scale: savedLabel })
          : null;

  return (
    <div className="space-y-2">
      <p className="text-sm" data-testid="scale-summary">
        {sheet.scaleRatio === null ? (
          <span className="font-medium">{copy.notDetected}</span>
        ) : (
          <>
            <span className="font-medium">
              {fill(copy.current, { scale: formatScale(sheet.scaleRatio) })}
            </span>{" "}
            <span className="rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
              {sheet.scaleSource === "detected" ? copy.detected : copy.manual}
            </span>
            {sheet.needsRecalc ? (
              <>
                {" "}
                <span className="rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
                  {copy.needsRecalc}
                </span>
              </>
            ) : null}
          </>
        )}
      </p>

      <form onSubmit={save} noValidate className="space-y-2">
        <fieldset className="space-y-2">
          <legend className="sr-only">{fill(copy.legend, { n: sheetNumber })}</legend>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor={`${id}-select`} className="mb-1 block text-xs font-medium">
                {copy.select}
              </label>
              <select
                id={`${id}-select`}
                value={choice}
                onChange={(event) => {
                  setChoice(event.target.value);
                  setStatus("idle");
                }}
                className={`${input} min-w-36`}
              >
                <option value="">{copy.choose}</option>
                {SCALE_PRESETS.map((ratio) => (
                  <option key={ratio} value={String(ratio)}>
                    {formatScale(ratio)}
                  </option>
                ))}
                <option value={CUSTOM}>{copy.custom}</option>
              </select>
            </div>
            {choice === CUSTOM ? (
              <div>
                <label
                  htmlFor={`${id}-custom`}
                  className="mb-1 block text-xs font-medium"
                >
                  {copy.customLabel}
                </label>
                <input
                  id={`${id}-custom`}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={custom}
                  onChange={(event) => {
                    setCustom(event.target.value);
                    setStatus("idle");
                  }}
                  aria-describedby={`${id}-custom-hint`}
                  aria-invalid={status === "invalid"}
                  className={`${input} w-28`}
                />
              </div>
            ) : null}
            <button
              type="submit"
              disabled={choice === "" || status === "saving"}
              className={button.secondary}
            >
              {status === "saving" ? copy.saving : copy.confirm}
            </button>
          </div>
          {choice === CUSTOM ? (
            <p id={`${id}-custom-hint`} className="text-xs text-muted-foreground">
              {copy.customHint}
            </p>
          ) : null}
        </fieldset>
        <div role="status" aria-live="polite" className="min-h-5 text-sm">
          {message ? (
            <span
              className={
                status === "saved" ? "" : "font-medium text-red-800 dark:text-red-300"
              }
            >
              {message}
            </span>
          ) : null}
        </div>
      </form>
    </div>
  );
}
