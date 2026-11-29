"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { button, input } from "@/components/ui";
import type { MapCopy } from "@/content/app/map";
import type { MapNodeRecord, MapUnit } from "@/lib/data/types";
import { fill } from "@/lib/format";
import {
  type ArticleSummary,
  type ChapterSummary,
  type MapSummary,
  UNIT_ORDER,
} from "@/lib/map/quantities";
import { createNode, type Failure, updateNode } from "./map-api";

type Copy = Omit<MapCopy, "workbook">;

/** The words for a change the server did not make. */
export function failureText(copy: Copy["errors"], failure: Failure): string {
  switch (failure.reason) {
    case "invalid":
      return failure.field === "thicknessM"
        ? copy.thickness
        : failure.field === "title"
          ? copy.chapterTitle
          : copy.generic;
    case "rate_limited":
      return copy.rateLimited;
    case "incompatible_groups":
      return copy.incompatibleGroups;
    case "incompatible_unit":
      return copy.incompatibleUnit;
    case "not_confirmed":
    case "not_assignable":
      return copy.notConfirmed;
    case "too_many":
      return copy.tooMany;
    case "not_found":
      return copy.notFound;
    default:
      return copy.generic;
  }
}

/** A thickness the way a person types it ("0,05" or "0.05"), or null when it is not one. */
export function parseThickness(text: string): number | null {
  const value = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const number = Number(value);
  return number >= 0.0005 && number <= 100 ? number : null;
}

const thicknessText = (value: number | null, intl: string): string =>
  value === null ? "" : String(value).replace(".", intl.startsWith("pt") ? "," : ".");

interface Draft {
  code: string;
  title: string;
  unit: MapUnit;
  thickness: string;
}

const draftOf = (node: MapNodeRecord, intl: string): Draft => ({
  code: node.code,
  title: node.title,
  unit: node.unit ?? "m2",
  thickness: thicknessText(node.thicknessM, intl),
});

type RowMessage = { kind: "saved" } | { kind: "error"; text: string } | null;

function RowMessageView({ message, saved }: { message: RowMessage; saved: string }) {
  return (
    <div className="min-h-5 text-sm" data-testid="row-message">
      {message?.kind === "saved" ? (
        <p role="status" className="font-medium text-green-900 dark:text-green-300">
          {saved}
        </p>
      ) : message?.kind === "error" ? (
        <p role="alert" className="font-medium text-red-800 dark:text-red-300">
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

const fieldLabel =
  "mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground";

function ArticleRow({
  projectId,
  summary,
  index,
  missing,
  focused,
  copy,
  intl,
  number,
  onSaved,
  onRemove,
}: {
  projectId: string;
  summary: ArticleSummary;
  index: number;
  missing: boolean;
  focused: boolean;
  copy: Copy;
  intl: string;
  number: Intl.NumberFormat;
  onSaved: (node: MapNodeRecord) => void;
  onRemove: (node: MapNodeRecord) => void;
}) {
  const { node } = summary;
  const [draft, setDraft] = useState(() => draftOf(node, intl));
  const [message, setMessage] = useState<RowMessage>(null);
  const [busy, setBusy] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const thicknessInput = useRef<HTMLInputElement>(null);
  const saved = useMemo(() => draftOf(node, intl), [node, intl]);
  const labels = copy.structure.article;
  const code = node.code.trim() || String(index);
  const id = `article-${node.id}`;
  const unit = node.unit ?? "m2";

  // The server's version of the article replaces what was typed (after a save).
  useEffect(() => setDraft(saved), [saved]);
  useEffect(() => {
    if (focused) titleInput.current?.focus();
  }, [focused]);

  async function save() {
    setMessage(null);
    const patch: {
      code?: string;
      title?: string;
      unit?: MapUnit;
      thicknessM?: number | null;
    } = {};
    if (draft.code !== saved.code) patch.code = draft.code;
    if (draft.title !== saved.title) patch.title = draft.title;
    if (draft.unit !== saved.unit) patch.unit = draft.unit;
    if (draft.unit === "m3") {
      const thickness = parseThickness(draft.thickness);
      if (thickness === null) {
        setMessage({ kind: "error", text: copy.errors.thickness });
        thicknessInput.current?.focus();
        return;
      }
      if (draft.thickness !== saved.thickness || draft.unit !== saved.unit) {
        patch.thicknessM = thickness;
      }
    }
    if (Object.keys(patch).length === 0) {
      setMessage({ kind: "saved" });
      return;
    }
    setBusy(true);
    const result = await updateNode(projectId, node.id, patch);
    setBusy(false);
    if (!result.ok) {
      setMessage({ kind: "error", text: failureText(copy.errors, result) });
      return;
    }
    setMessage({ kind: "saved" });
    onSaved(result.node);
  }

  const countedText =
    summary.counted === 0
      ? labels.noneCounted
      : summary.counted === 1
        ? labels.countedOne
        : fill(labels.counted, { n: summary.counted });
  const uncountedText =
    summary.uncounted === 0
      ? null
      : summary.uncounted === 1
        ? labels.uncountedOne
        : fill(labels.uncounted, { n: summary.uncounted });

  return (
    <li
      data-testid="article"
      data-node-id={node.id}
      data-missing-title={missing ? "true" : "false"}
      className={`space-y-3 rounded-lg border p-4 ${missing ? "border-red-700 bg-red-50 dark:bg-red-950" : "border-border bg-background"}`}
    >
      <form
        className="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)_12rem_9rem]"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save();
        }}
      >
        <div>
          <label htmlFor={`${id}-code`} className={fieldLabel}>
            {copy.structure.fields.code}
          </label>
          <input
            id={`${id}-code`}
            aria-label={fill(labels.codeLabel, { code })}
            value={draft.code}
            maxLength={24}
            onChange={(event) => setDraft({ ...draft, code: event.target.value })}
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${id}-title`} className={fieldLabel}>
            {copy.structure.fields.title}
          </label>
          <input
            id={`${id}-title`}
            ref={titleInput}
            aria-label={fill(labels.titleLabel, { code })}
            aria-invalid={missing ? "true" : undefined}
            aria-describedby={missing ? `${id}-missing` : undefined}
            placeholder={labels.titlePlaceholder}
            value={draft.title}
            maxLength={200}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            className={input}
          />
          {missing ? (
            <p
              id={`${id}-missing`}
              data-testid="missing-title"
              className="mt-1 text-sm font-semibold text-red-800 dark:text-red-300"
            >
              {labels.missingTitle}
            </p>
          ) : null}
        </div>
        <div>
          <label htmlFor={`${id}-unit`} className={fieldLabel}>
            {copy.structure.fields.unit}
          </label>
          <select
            id={`${id}-unit`}
            aria-label={fill(labels.unitLabel, { code })}
            value={draft.unit}
            onChange={(event) => {
              const value = event.target.value;
              const next = UNIT_ORDER.find((candidate) => candidate === value);
              if (next) setDraft({ ...draft, unit: next });
            }}
            className={input}
          >
            {UNIT_ORDER.map((candidate) => (
              <option key={candidate} value={candidate}>
                {copy.unitNames[candidate]}
              </option>
            ))}
          </select>
        </div>
        {draft.unit === "m3" ? (
          <div>
            <label htmlFor={`${id}-thickness`} className={fieldLabel}>
              {copy.structure.fields.thickness}
            </label>
            <input
              id={`${id}-thickness`}
              ref={thicknessInput}
              aria-label={fill(labels.thicknessLabel, { code })}
              aria-describedby={`${id}-thickness-hint`}
              inputMode="decimal"
              value={draft.thickness}
              onChange={(event) => setDraft({ ...draft, thickness: event.target.value })}
              className={input}
            />
            <p id={`${id}-thickness-hint`} className="mt-1 text-xs text-muted-foreground">
              {labels.thicknessHint}
            </p>
          </div>
        ) : (
          <div aria-hidden="true" />
        )}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-4">
          <button
            type="submit"
            disabled={busy}
            aria-label={fill(labels.save, { code })}
            className={button.secondary}
            data-action="save"
          >
            <span aria-hidden="true">{copy.structure.actions.save}</span>
          </button>
          <button
            type="button"
            aria-label={fill(labels.remove, { code })}
            onClick={() => onRemove(node)}
            className={button.secondary}
            data-action="remove"
          >
            <span aria-hidden="true">{copy.structure.actions.remove}</span>
          </button>
          <RowMessageView message={message} saved={copy.structure.saved} />
        </div>
      </form>

      <div className="space-y-1 border-t border-border pt-3 text-sm">
        <p
          className="text-base font-semibold"
          data-testid="article-quantity"
          data-cents={summary.cents}
        >
          {fill(labels.quantity, {
            value: number.format(summary.cents / 100),
            unit: copy.units[unit],
          })}
        </p>
        <p className="text-muted-foreground" data-testid="article-counted">
          {countedText}
          {uncountedText ? ` · ${uncountedText}` : ""}
        </p>
        {summary.lines.length > 0 ? (
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            {summary.lines.map((line) => (
              <li
                key={line.group.id}
                data-testid="article-line"
                data-status={line.status}
                data-group-id={line.group.id}
              >
                {fill(copy.measurements.sheetLabel, {
                  file: line.group.fileName,
                  page: line.group.pageNo,
                })}{" "}
                · {fill(copy.measurements.groupLabel, { n: line.group.groupNo })}:{" "}
                {line.cents === null ? "—" : number.format(line.cents / 100)}{" "}
                {copy.units[unit]}
                {line.status === "counts"
                  ? ""
                  : ` (${copy.measurements.lineStates[line.status]})`}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

function ChapterCard({
  projectId,
  chapter,
  missing,
  focusId,
  copy,
  intl,
  number,
  onSaved,
  onCreated,
  onRemove,
  onFocus,
}: {
  projectId: string;
  chapter: ChapterSummary;
  missing: ReadonlySet<string>;
  focusId: string | null;
  copy: Copy;
  intl: string;
  number: Intl.NumberFormat;
  onSaved: (node: MapNodeRecord) => void;
  onCreated: (node: MapNodeRecord) => void;
  onRemove: (node: MapNodeRecord) => void;
  onFocus: (id: string) => void;
}) {
  const { node } = chapter;
  const labels = copy.structure.chapter;
  const [draft, setDraft] = useState({ code: node.code, title: node.title });
  const [message, setMessage] = useState<RowMessage>(null);
  const [busy, setBusy] = useState(false);
  const code = node.code.trim() || node.title;
  const id = `chapter-${node.id}`;

  useEffect(() => setDraft({ code: node.code, title: node.title }), [node]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    const patch: { code?: string; title?: string } = {};
    if (draft.code !== node.code) patch.code = draft.code;
    if (draft.title !== node.title) patch.title = draft.title;
    if (Object.keys(patch).length === 0) {
      setMessage({ kind: "saved" });
      return;
    }
    setBusy(true);
    const result = await updateNode(projectId, node.id, patch);
    setBusy(false);
    if (!result.ok) {
      setMessage({ kind: "error", text: failureText(copy.errors, result) });
      return;
    }
    setMessage({ kind: "saved" });
    onSaved(result.node);
  }

  async function addArticle() {
    setMessage(null);
    const result = await createNode(projectId, { kind: "article", parentId: node.id });
    if (!result.ok) {
      setMessage({ kind: "error", text: failureText(copy.errors, result) });
      return;
    }
    onCreated(result.node);
    onFocus(result.node.id);
  }

  return (
    <li
      data-testid="chapter"
      data-node-id={node.id}
      className="space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <h3 className="font-display text-lg font-semibold">
        {copy.structure.heading} {node.code}
      </h3>
      <form className="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]" onSubmit={save}>
        <div>
          <label htmlFor={`${id}-code`} className={fieldLabel}>
            {copy.structure.fields.code}
          </label>
          <input
            id={`${id}-code`}
            aria-label={fill(labels.codeLabel, { code })}
            value={draft.code}
            maxLength={24}
            onChange={(event) => setDraft({ ...draft, code: event.target.value })}
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${id}-title`} className={fieldLabel}>
            {copy.structure.fields.title}
          </label>
          <input
            id={`${id}-title`}
            aria-label={fill(labels.titleLabel, { code })}
            value={draft.title}
            maxLength={200}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            className={input}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            aria-label={fill(labels.save, { code })}
            className={button.secondary}
            data-action="save"
          >
            <span aria-hidden="true">{copy.structure.actions.save}</span>
          </button>
          <button
            type="button"
            aria-label={fill(labels.remove, { code })}
            onClick={() => onRemove(node)}
            className={button.secondary}
            data-action="remove"
          >
            <span aria-hidden="true">{copy.structure.actions.remove}</span>
          </button>
          <RowMessageView message={message} saved={copy.structure.saved} />
        </div>
      </form>

      {chapter.articles.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.noArticles}</p>
      ) : (
        <ul className="space-y-3" aria-label={copy.structure.articleHeading}>
          {chapter.articles.map((article, position) => (
            <ArticleRow
              key={article.node.id}
              projectId={projectId}
              summary={article}
              index={position + 1}
              missing={missing.has(article.node.id)}
              focused={focusId === article.node.id}
              copy={copy}
              intl={intl}
              number={number}
              onSaved={onSaved}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => void addArticle()}
          aria-label={fill(copy.structure.article.add, { code })}
          className={button.secondary}
          data-action="add-article"
        >
          <span aria-hidden="true">{copy.structure.actions.addArticle}</span>
        </button>
        <p className="text-sm font-semibold" data-testid="chapter-total">
          {labels.total}:{" "}
          {chapter.totals.length === 0
            ? labels.noTotal
            : chapter.totals
                .map(
                  (total) =>
                    `${number.format(total.cents / 100)} ${copy.units[total.unit]}`,
                )
                .join(" · ")}
        </p>
      </div>
    </li>
  );
}

/**
 * The chapters and articles of the map (US-06 criteria 1, 2 and 5). Every article is a small
 * form: code, designation, unit and (for m³) thickness, with its own "Guardar". A new article
 * starts without a designation (the page says so and the export waits for it) and takes the focus.
 */
export function StructureEditor({
  projectId,
  summary,
  missing,
  copy,
  intl,
  number,
  onSaved,
  onCreated,
  onRemove,
}: {
  projectId: string;
  summary: MapSummary;
  missing: ReadonlySet<string>;
  copy: Copy;
  intl: string;
  number: Intl.NumberFormat;
  onSaved: (node: MapNodeRecord) => void;
  onCreated: (node: MapNodeRecord) => void;
  onRemove: (node: MapNodeRecord) => void;
}) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);

  async function addChapter(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (title.trim() === "") {
      setError(copy.errors.chapterTitle);
      titleInput.current?.focus();
      return;
    }
    setBusy(true);
    const result = await createNode(projectId, { kind: "chapter", title });
    setBusy(false);
    if (!result.ok) {
      setError(failureText(copy.errors, result));
      return;
    }
    setTitle("");
    onCreated(result.node);
  }

  return (
    <section aria-labelledby="structure-title" className="space-y-5">
      <h2 id="structure-title" className="font-display text-xl font-semibold">
        {copy.structure.title}
      </h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={addChapter}>
        <div className="min-w-0 grow sm:max-w-md">
          <label htmlFor="new-chapter" className="mb-1 block text-sm font-medium">
            {copy.structure.newChapter.label}
          </label>
          <input
            id="new-chapter"
            ref={titleInput}
            value={title}
            maxLength={200}
            placeholder={copy.structure.newChapter.placeholder}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? "new-chapter-error" : undefined}
            onChange={(event) => setTitle(event.target.value)}
            className={input}
          />
        </div>
        <button type="submit" disabled={busy} className={button.primary}>
          {copy.structure.newChapter.add}
        </button>
      </form>
      {error ? (
        <p
          id="new-chapter-error"
          role="alert"
          className="text-sm font-medium text-red-800 dark:text-red-300"
        >
          {error}
        </p>
      ) : null}

      {summary.chapters.length === 0 ? (
        <p className="text-muted-foreground" data-testid="map-empty">
          {copy.structure.empty}
        </p>
      ) : (
        <ul className="space-y-5" aria-label={copy.structure.title}>
          {summary.chapters.map((chapter) => (
            <ChapterCard
              key={chapter.node.id}
              projectId={projectId}
              chapter={chapter}
              missing={missing}
              focusId={focusId}
              copy={copy}
              intl={intl}
              number={number}
              onSaved={onSaved}
              onCreated={onCreated}
              onRemove={onRemove}
              onFocus={setFocusId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
