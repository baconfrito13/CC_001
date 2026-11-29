"use client";

import type { ReviewCopy } from "@/content/app/review";
import type { ReviewState } from "@/lib/data/types";
import { fill } from "@/lib/format";
import type { PublicGroup } from "@/lib/review/dto";
import { type Pen, penOf } from "./pen";

/** A small swatch of the pen a group was drawn with: its stroke around its fill. */
function Swatch({ group }: { group: PublicGroup }) {
  const stroke: Pen = penOf(group.stroke);
  const paint: Pen = penOf(group.fill);
  const style: React.CSSProperties = {
    borderColor: stroke.kind === "colour" ? stroke.value : "var(--border)",
    borderStyle: stroke.kind === "pattern" ? "dashed" : "solid",
    background:
      paint.kind === "colour"
        ? paint.value
        : paint.kind === "pattern"
          ? "repeating-linear-gradient(45deg, var(--border) 0 2px, transparent 2px 5px)"
          : "transparent",
  };
  return (
    <span
      aria-hidden="true"
      data-testid="group-swatch"
      className="mt-3 inline-block size-4 shrink-0 rounded-sm border-[3px]"
      style={style}
    />
  );
}

const stateTone: Record<ReviewState, string> = {
  pending: "border-border text-muted-foreground",
  confirmed: "border-green-800 text-green-900 dark:border-green-400 dark:text-green-300",
  rejected: "border-red-800 text-red-900 dark:border-red-400 dark:text-red-300",
};

/**
 * The table of groups (US-05 criteria 1, 2 and 5). Each row has three buttons in tab order: the
 * group's name (shows it on the sheet), "Aceitar" and "Rejeitar" (the pressed one shows the
 * state). Nothing happens on focus alone, and no button disables itself when it is pressed, so a
 * person who works with the keyboard never loses their place.
 */
export function GroupTable({
  groups,
  selectedId,
  locked,
  copy,
  intl,
  onShow,
  onSet,
}: {
  groups: PublicGroup[];
  selectedId: string | null;
  locked: boolean;
  copy: ReviewCopy["table"];
  intl: string;
  onShow: (id: string) => void;
  onSet: (id: string, state: ReviewState) => void;
}) {
  const number = new Intl.NumberFormat(intl, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const count = new Intl.NumberFormat(intl);

  if (groups.length === 0) {
    return <p className="text-sm text-muted-foreground">{copy.empty}</p>;
  }

  return (
    <section
      // A table wider than its column scrolls inside it, and a scrollable region must be reachable.
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region, see above
      tabIndex={0}
      aria-label={copy.tableLabel}
      className="overflow-x-auto rounded-lg border border-border"
    >
      <table
        className="w-full min-w-[19rem] border-collapse text-left text-sm"
        data-testid="group-table"
      >
        <caption className="sr-only">{copy.caption}</caption>
        <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              {copy.group}
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              {copy.quantity}
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              {copy.actions}
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group, index) => {
            const name = fill(copy.name, { n: index + 1 });
            const selected = group.id === selectedId;
            const quantity =
              group.kind === "area"
                ? fill(copy.area, { value: number.format(group.areaM2 ?? 0) })
                : fill(copy.length, { value: number.format(group.lengthM ?? 0) });
            const secondary =
              group.kind === "area" && group.perimeterM !== null
                ? fill(copy.perimeter, { value: number.format(group.perimeterM) })
                : null;
            const elements =
              group.elementCount === 1
                ? copy.elementsOne
                : fill(copy.elementsCount, { n: count.format(group.elementCount) });
            return (
              <tr
                key={group.id}
                data-testid="group-row"
                data-group-id={group.id}
                data-state={group.reviewState}
                data-selected={selected ? "true" : "false"}
                className={`border-t border-border align-top ${selected ? "bg-muted" : ""}`}
              >
                <th scope="row" className="px-3 py-2 font-normal">
                  <div className="flex items-start gap-2">
                    <Swatch group={group} />
                    <div className="min-w-0">
                      <button
                        type="button"
                        data-group-name={group.id}
                        aria-current={selected ? "true" : undefined}
                        aria-label={fill(copy.show, { name })}
                        onClick={() => onShow(group.id)}
                        className="inline-flex min-h-11 items-center text-left font-semibold underline decoration-dotted underline-offset-4"
                      >
                        <span aria-hidden="true">{name}</span>
                      </button>
                      <p className="text-xs text-muted-foreground">
                        {group.kind === "area" ? copy.kindArea : copy.kindLength} ·{" "}
                        {elements}
                      </p>
                      <span
                        data-testid="group-state"
                        className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${stateTone[group.reviewState]}`}
                      >
                        {copy.states[group.reviewState]}
                      </span>
                    </div>
                  </div>
                </th>
                <td className="px-3 py-2" data-testid="group-quantity">
                  <span className="font-medium">{quantity}</span>
                  {secondary ? (
                    <span className="block text-xs text-muted-foreground">
                      {secondary}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={locked}
                      aria-pressed={group.reviewState === "confirmed"}
                      aria-label={fill(copy.acceptLabel, { name })}
                      onClick={() => onSet(group.id, "confirmed")}
                      data-action="accept"
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-muted-foreground/60 bg-card px-3 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:border-green-800 aria-pressed:bg-green-50 aria-pressed:text-green-950 dark:aria-pressed:border-green-400 dark:aria-pressed:bg-green-950 dark:aria-pressed:text-green-100"
                    >
                      <span aria-hidden="true">{copy.accept}</span>
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-pressed={group.reviewState === "rejected"}
                      aria-label={fill(copy.rejectLabel, { name })}
                      onClick={() => onSet(group.id, "rejected")}
                      data-action="reject"
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-muted-foreground/60 bg-card px-3 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:border-red-800 aria-pressed:bg-red-50 aria-pressed:text-red-950 dark:aria-pressed:border-red-400 dark:aria-pressed:bg-red-950 dark:aria-pressed:text-red-100"
                    >
                      <span aria-hidden="true">{copy.reject}</span>
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
