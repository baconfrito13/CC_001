"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { button } from "@/components/ui";
import type { ReviewCopy } from "@/content/app/review";
import type { ReviewState, TrustAnswer } from "@/lib/data/types";
import type { PublicSheet } from "@/lib/documents/dto";
import { fill } from "@/lib/format";
import type { PublicGroup } from "@/lib/review/dto";
import { commandFor, type Scope } from "@/lib/viewer/keys";
import {
  canReturnSheet,
  moveSelection,
  opensTrustQuestion,
  owesTrustAnswer,
  popAction,
  progressOf,
  pushAction,
  type ReviewAction,
  totalsOf,
} from "@/lib/viewer/review";
import { GroupTable } from "./GroupTable";
import { ReturnCredit } from "./ReturnCredit";
import { saveGroupState, sendTrustAnswer } from "./review-api";
import type { Selection, SheetViewerHandle } from "./SheetViewer";
import { TrustDialog } from "./TrustDialog";

// Browser only: pdf.js and its worker are never part of the server bundle (the sheet is a
// picture drawn on canvases; the table beside it is what the server renders).
const SheetViewer = dynamic(() => import("./SheetViewer"), {
  ssr: false,
  loading: () => (
    <div className="h-[55vh] min-h-[20rem] rounded-xl border border-border bg-muted" />
  ),
});

const NO_SELECTION: Selection = { id: null, seq: 0, startedAt: 0 };

/**
 * The review of one processed sheet (US-05): the sheet with the chosen group highlighted, the
 * table of groups, the totals, the trust question and "Esta folha não funcionou". Every
 * change is applied on screen at once and saved in the order it was made; a change the server
 * refuses is taken back and said so.
 *
 * Keys work while focus is inside this page's review area only (WCAG 2.1.4): A and R accept and
 * reject the chosen group, ↑ ↓ (or J K) change it, Ctrl+Z undoes, + − 0 zoom. Everything a mouse
 * can do has a key or a button in tab order.
 */
export function ReviewWorkspace({
  sheet: initialSheet,
  groups: initialGroups,
  fileName,
  documentId,
  trustAnswer: initialAnswer,
  copy,
  intl,
}: {
  sheet: PublicSheet;
  groups: PublicGroup[];
  fileName: string;
  documentId: string;
  trustAnswer: TrustAnswer | null;
  copy: ReviewCopy;
  intl: string;
}) {
  const [sheet, setSheet] = useState(initialSheet);
  const [groups, setGroups] = useState(initialGroups);
  const groupsRef = useRef(initialGroups);
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const selectedId = selection.id;
  const [history, setHistory] = useState<ReviewAction[]>([]);
  const [answer, setAnswer] = useState<TrustAnswer | null>(initialAnswer);
  const [trustOpen, setTrustOpen] = useState(false);
  const [trustSending, setTrustSending] = useState(false);
  const [trustError, setTrustError] = useState(false);
  const [thanks, setThanks] = useState<TrustAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(initialSheet.creditReturned);
  const [returned, setReturned] = useState(initialSheet.creditReturned);
  const root = useRef<HTMLDivElement>(null);
  const viewer = useRef<SheetViewerHandle>(null);
  const returnedNotice = useRef<HTMLDivElement>(null);
  // Saves run one after the other, in the order the person made the changes.
  const saves = useRef<Promise<void>>(Promise.resolve());
  const answerRef = useRef(answer);
  answerRef.current = answer;

  const number = useMemo(
    () =>
      new Intl.NumberFormat(intl, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    [intl],
  );
  const progress = progressOf(groups);
  const { confirmed, pending } = totalsOf(groups);
  const ids = useMemo(() => groups.map((group) => group.id), [groups]);
  const nameOf = useCallback(
    (id: string) => fill(copy.table.name, { n: ids.indexOf(id) + 1 }),
    [copy.table.name, ids],
  );

  const commit = useCallback((next: PublicGroup[]) => {
    groupsRef.current = next;
    setGroups(next);
  }, []);

  const withState = useCallback(
    (id: string, state: ReviewState) =>
      groupsRef.current.map((group) =>
        group.id === id ? { ...group, reviewState: state } : group,
      ),
    [],
  );

  /** Choose a group: highlight it and, when asked, bring it into view. */
  const select = useCallback((id: string | null, recenter = true) => {
    setSelection((current) =>
      id === current.id && !recenter
        ? current
        : { id, seq: current.seq + 1, startedAt: performance.now() },
    );
  }, []);

  /** Change a group's state: on screen now, on the server in order. `record` false for undo. */
  const setState = useCallback(
    (id: string, to: ReviewState, record = true) => {
      const group = groupsRef.current.find((candidate) => candidate.id === id);
      if (!group || group.reviewState === to || locked) return;
      const from = group.reviewState;
      const before = groupsRef.current.filter(
        (g) => g.reviewState === "confirmed",
      ).length;
      const action: ReviewAction = { groupId: id, from, to };
      setError(null);
      commit(withState(id, to));
      if (record) setHistory((stack) => pushAction(stack, action));
      if (
        to === "confirmed" &&
        opensTrustQuestion({
          before,
          after: before + 1,
          total: groupsRef.current.length,
          answered: answerRef.current !== null,
        })
      ) {
        setTrustOpen(true);
      }
      saves.current = saves.current.then(async () => {
        const result = await saveGroupState(sheet.id, id, to);
        if (result.ok) return;
        // The server did not take it: put the group back as it was and say why.
        commit(withState(id, from));
        setHistory((stack) => stack.filter((entry) => entry !== action));
        if (result.reason === "not_reviewable") {
          setLocked(true);
          setError(copy.errors.locked);
        } else {
          setError(
            result.reason === "rate_limited"
              ? copy.errors.rateLimited
              : copy.errors.action,
          );
        }
      });
    },
    [commit, copy.errors, locked, sheet.id, withState],
  );

  /** Accept or reject from a button: the group is shown on the sheet as well. */
  const act = useCallback(
    (id: string, to: ReviewState) => {
      select(id, id !== selectedId);
      setState(id, to);
    },
    [select, selectedId, setState],
  );

  const undo = useCallback(() => {
    const last = popAction(history);
    if (!last) return;
    setHistory(last.rest);
    select(last.action.groupId, last.action.groupId !== selectedId);
    setState(last.action.groupId, last.action.from, false);
  }, [history, select, selectedId, setState]);

  async function answerTrust(value: TrustAnswer) {
    setTrustSending(true);
    setTrustError(false);
    const result = await sendTrustAnswer(sheet.id, value);
    setTrustSending(false);
    if (result.ok) {
      setAnswer(value);
      setThanks(value);
      setTrustOpen(false);
    } else if (result.reason === "already_answered") {
      // Another tab got there first: the page shows that answer and stops asking.
      setAnswer(result.answer);
      setTrustOpen(false);
    } else {
      setTrustError(true);
    }
  }

  function onReturned(next: PublicSheet) {
    setSheet(next);
    setReturned(true);
    setLocked(true);
    commit(
      groupsRef.current.map((group) =>
        group.reviewState === "pending" ? { ...group, reviewState: "rejected" } : group,
      ),
    );
    setHistory([]);
    // The button that opened the dialog is gone: leave the focus on the news instead.
    requestAnimationFrame(() => returnedNotice.current?.focus());
  }

  useEffect(() => {
    // A returned sheet keeps its page; its notice is what the keyboard lands on.
    if (returned) returnedNotice.current?.focus();
  }, [returned]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    // Dialogs have their own keys (Escape, Tab, Enter).
    if (event.defaultPrevented || target.closest("dialog")) return;
    const scope: Scope = target.closest("[data-testid='sheet-viewer']")
      ? "viewer"
      : "table";
    const command = commandFor(event.nativeEvent, scope);
    if (!command) return;
    switch (command.type) {
      case "undo":
        event.preventDefault();
        undo();
        return;
      case "accept":
      case "reject":
        if (selectedId) {
          event.preventDefault();
          setState(selectedId, command.type === "accept" ? "confirmed" : "rejected");
        }
        return;
      case "next":
      case "previous": {
        event.preventDefault();
        const id = moveSelection(ids, selectedId, command.type === "next" ? 1 : -1);
        if (!id) return;
        select(id);
        if (scope === "table") {
          root.current
            ?.querySelector<HTMLElement>(`[data-group-name="${CSS.escape(id)}"]`)
            ?.focus();
        }
        return;
      }
      case "zoomIn":
        event.preventDefault();
        viewer.current?.zoomIn();
        return;
      case "zoomOut":
        event.preventDefault();
        viewer.current?.zoomOut();
        return;
      case "fit":
        event.preventDefault();
        viewer.current?.fit();
        return;
      case "pan":
        event.preventDefault();
        viewer.current?.pan(command.dx, command.dy);
        return;
    }
  }

  const selectedGroup = groups.find((group) => group.id === selectedId);
  const announcement = selectedGroup
    ? fill(copy.viewer.highlighted, {
        name: nameOf(selectedGroup.id),
        elements:
          selectedGroup.elementCount === 1
            ? copy.table.elementsOne
            : fill(copy.table.elementsCount, { n: selectedGroup.elementCount }),
      })
    : copy.viewer.nothingHighlighted;

  const quantity = (area: number, length: number) =>
    [
      area > 0 ? fill(copy.totals.area, { value: number.format(area) }) : null,
      length > 0 ? fill(copy.totals.length, { value: number.format(length) }) : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" · ") || copy.totals.none;

  const owed = owesTrustAnswer({
    confirmed: progress.confirmed,
    total: progress.total,
    answered: answer !== null,
  });
  const canReturn = canReturnSheet({
    status: sheet.status,
    confirmed: progress.confirmed,
    creditReturned: returned,
  });

  return (
    // The keys are for the whole review area: the handler lives on its root, and only acts on
    // keys pressed while focus is inside it.
    // biome-ignore lint/a11y/noStaticElementInteractions: delegated keyboard shortcuts, scoped to this area
    <div
      ref={root}
      onKeyDown={onKeyDown}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_34rem]"
      data-testid="review-workspace"
    >
      <div className="min-w-0 space-y-3 lg:sticky lg:top-20 lg:self-start">
        <SheetViewer
          handle={viewer}
          sheetId={sheet.id}
          documentId={documentId}
          pageNo={sheet.pageNo}
          fallback={{
            widthPt: sheet.widthPt,
            heightPt: sheet.heightPt,
            rotate: 0,
            userUnit: 1,
          }}
          groups={groups}
          selection={selection}
          label={fill(copy.viewer.label, { n: sheet.pageNo, file: fileName })}
          copy={copy.viewer}
        />
        <p aria-live="polite" data-testid="highlight-announcement" className="text-sm">
          {announcement}
        </p>
      </div>

      <div className="min-w-0 space-y-5">
        {sheet.needsRecalc ? (
          <p
            role="note"
            data-testid="recalc-note"
            className="rounded-lg border border-border p-3 text-sm"
          >
            {copy.recalc}
          </p>
        ) : null}

        {returned ? (
          <div
            ref={returnedNotice}
            tabIndex={-1}
            data-testid="returned-notice"
            className="space-y-1 rounded-lg border border-border bg-muted p-3 text-sm"
          >
            <p data-testid="returned-badge" className="font-semibold">
              {copy.returned.badge}
            </p>
            <p>{copy.returned.body}</p>
          </div>
        ) : null}

        <section aria-labelledby="review-progress-title" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="review-progress-title" className="font-display text-lg font-semibold">
              {copy.table.title}
            </h2>
            <button
              type="button"
              onClick={undo}
              disabled={history.length === 0 || locked}
              aria-label={copy.undo.label}
              data-testid="undo"
              className={button.secondary}
            >
              {copy.undo.button}
            </button>
          </div>
          <p
            role="status"
            data-testid="review-progress"
            className="text-sm font-semibold"
          >
            {fill(copy.progress, {
              confirmed: progress.confirmed,
              total: progress.total,
            })}
          </p>

          <dl
            data-testid="totals"
            className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-border p-3 text-sm"
          >
            <dt className="font-semibold">{copy.totals.confirmed}</dt>
            <dd data-testid="totals-confirmed">
              {quantity(confirmed.areaM2, confirmed.lengthM)}
            </dd>
            <dt className="text-muted-foreground">{copy.totals.pending}</dt>
            <dd data-testid="totals-pending" className="text-muted-foreground">
              {quantity(pending.areaM2, pending.lengthM)}
            </dd>
            <dd className="col-span-2 text-xs text-muted-foreground">
              {copy.totals.note}
            </dd>
          </dl>

          {error ? (
            <p
              role="alert"
              data-testid="review-error"
              className="text-sm font-medium text-red-800 dark:text-red-300"
            >
              {error}
            </p>
          ) : null}

          <GroupTable
            groups={groups}
            selectedId={selectedId}
            locked={locked}
            copy={copy.table}
            intl={intl}
            onShow={(id) => select(id)}
            onSet={act}
          />
        </section>

        {owed ? (
          <button
            type="button"
            onClick={() => setTrustOpen(true)}
            data-testid="trust-ask"
            className={button.primary}
          >
            {copy.trust.ask}
          </button>
        ) : null}
        {answer ? (
          <div data-testid="trust-answered" className="space-y-1 text-sm">
            <p className="font-medium">
              {fill(copy.trust.answered, { answer: copy.trust.answers[answer] })}
            </p>
            {thanks ? (
              <p
                role="status"
                data-testid="trust-thanks"
                className="text-muted-foreground"
              >
                {copy.trust.thanks[thanks]}
              </p>
            ) : null}
          </div>
        ) : null}

        <ReturnCredit
          sheetId={sheet.id}
          allowed={canReturn}
          copy={copy.returnCredit}
          onReturned={onReturned}
        />

        <details className="rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            {copy.shortcuts.title}
          </summary>
          <ul className="mt-2 space-y-1">
            {copy.shortcuts.items.map((item) => (
              <li key={item.keys}>
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-xs">
                  {item.keys}
                </kbd>{" "}
                {item.action}
              </li>
            ))}
          </ul>
        </details>
      </div>

      <TrustDialog
        open={trustOpen}
        sending={trustSending}
        error={trustError}
        copy={copy.trust}
        onAnswer={answerTrust}
        onClose={() => {
          setTrustOpen(false);
          setTrustError(false);
        }}
      />
    </div>
  );
}
