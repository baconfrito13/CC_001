"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { button } from "@/components/ui";
import type { MapCopy } from "@/content/app/map";
import type { MapGroupRecord, MapNodeRecord } from "@/lib/data/types";
import { fill } from "@/lib/format";
import { exportBlockers, isBlocked, summarize } from "@/lib/map/quantities";
import { MeasurementsTable } from "./MeasurementsTable";
import { exportMap } from "./map-api";
import { RemoveDialog } from "./RemoveDialog";
import { StructureEditor } from "./StructureEditor";

/** What the page needs of the copy: the words of the Excel file stay on the server. */
export type MapPageCopy = Omit<MapCopy, "workbook">;

type ExportState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; fileName: string }
  | { kind: "error"; reason: "blocked" | "rate_limited" | "error" };

/** Saves the file the server produced, the way a link with `download` does. */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started by the time the task ends; the URL is no longer needed.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * The quantity map of one project (US-06): the export, the chapters and articles, and the groups
 * to put in them. The state lives here; every change is saved first and shown after, so what is
 * on screen is what the server holds. The quantities are never stored: they are summed from the
 * confirmed groups by the same function the export uses, so the screen and the Excel cannot
 * disagree.
 */
export function MapWorkspace({
  projectId,
  initialNodes,
  initialGroups,
  copy,
  intl,
  locale,
  projectHref,
  reviewBase,
}: {
  projectId: string;
  initialNodes: MapNodeRecord[];
  initialGroups: MapGroupRecord[];
  copy: MapPageCopy;
  intl: string;
  locale: "en" | "pt";
  projectHref: string;
  /** The review pages: `<base>/<sheet id>`. */
  reviewBase: string;
}) {
  const [nodes, setNodes] = useState(initialNodes);
  const [groups, setGroups] = useState(initialGroups);
  const [announcement, setAnnouncement] = useState("");
  const [removing, setRemoving] = useState<MapNodeRecord | null>(null);
  const [exporting, setExporting] = useState<ExportState>({ kind: "idle" });

  const summary = useMemo(() => summarize({ nodes, groups }), [nodes, groups]);
  const blockers = useMemo(() => exportBlockers(summary), [summary]);
  const blocked = isBlocked(blockers);
  const missing = useMemo(() => new Set(blockers.missingTitles), [blockers]);

  const number = useMemo(
    () =>
      new Intl.NumberFormat(intl, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    [intl],
  );
  const articles = summary.chapters.flatMap((chapter) => chapter.articles);

  const announce = useCallback((text: string) => setAnnouncement(text), []);

  const upsertNode = useCallback((node: MapNodeRecord) => {
    setNodes((current) =>
      current.some((candidate) => candidate.id === node.id)
        ? current.map((candidate) => (candidate.id === node.id ? node : candidate))
        : [...current, node],
    );
  }, []);

  const dropNode = useCallback(
    (node: MapNodeRecord) => {
      // A chapter takes its articles along, and every group in them is free again.
      const gone = new Set(
        nodes
          .filter(
            (candidate) => candidate.id === node.id || candidate.parentId === node.id,
          )
          .map((candidate) => candidate.id),
      );
      setNodes((current) => current.filter((candidate) => !gone.has(candidate.id)));
      setGroups((rows) =>
        rows.map((group) =>
          group.articleId !== null && gone.has(group.articleId)
            ? { ...group, articleId: null }
            : group,
        ),
      );
    },
    [nodes],
  );

  const placeGroup = useCallback((groupId: string, articleId: string | null) => {
    setGroups((rows) =>
      rows.map((group) => (group.id === groupId ? { ...group, articleId } : group)),
    );
  }, []);

  async function runExport() {
    if (blocked || exporting.kind === "busy") return;
    setExporting({ kind: "busy" });
    const result = await exportMap(projectId, locale);
    if (!result.ok) {
      setExporting({ kind: "error", reason: result.reason });
      return;
    }
    saveBlob(result.blob, result.fileName);
    setExporting({ kind: "done", fileName: result.fileName });
  }

  const reasons: string[] = [];
  if (blockers.nothingAssigned) reasons.push(copy.export.nothingAssigned);
  if (blockers.missingTitles.length > 0) {
    reasons.push(
      blockers.missingTitles.length === 1
        ? copy.export.missingTitlesOne
        : fill(copy.export.missingTitles, { n: blockers.missingTitles.length }),
    );
  }
  if (blockers.staleSheets > 0) {
    reasons.push(
      blockers.staleSheets === 1
        ? copy.export.staleSheetsOne
        : fill(copy.export.staleSheets, { n: blockers.staleSheets }),
    );
  }

  // What was said about the last export is about the map as it was: any change retires it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the map is the trigger, not an input
  useEffect(() => {
    setExporting((current) => (current.kind === "busy" ? current : { kind: "idle" }));
  }, [nodes, groups]);

  return (
    <div className="space-y-10">
      <section
        aria-labelledby="export-title"
        className="space-y-3 rounded-xl border border-border bg-card p-5"
      >
        <h2 id="export-title" className="font-display text-xl font-semibold">
          {copy.export.title}
        </h2>
        <div>
          <button
            type="button"
            // `aria-disabled` and not `disabled`: it stays in the tab order, so the reason below is
            // read when it is focused; the click does nothing while it is on.
            aria-disabled={blocked || exporting.kind === "busy"}
            aria-describedby="export-status"
            data-testid="export-button"
            onClick={() => void runExport()}
            className={`${button.primary} ${blocked ? "cursor-not-allowed opacity-70 hover:brightness-100" : ""}`}
          >
            {exporting.kind === "busy" ? copy.export.preparing : copy.export.button}
          </button>
        </div>
        <div
          id="export-status"
          role="status"
          aria-live="polite"
          data-testid="export-status"
          className="space-y-2 text-sm"
        >
          {blocked ? (
            <>
              <p className="font-medium">{copy.export.blockedTitle}</p>
              <ul className="list-disc space-y-1 pl-5" data-testid="export-blockers">
                {reasons.map((reason) => (
                  <li key={reason} data-testid="export-blocker">
                    {reason}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-muted-foreground">
              {fill(copy.export.ready, {
                articles: articles.length,
                chapters: summary.chapters.length,
              })}
            </p>
          )}
          {exporting.kind === "done" ? (
            <p data-testid="export-done" className="font-medium">
              {fill(copy.export.done, { name: exporting.fileName })}
            </p>
          ) : null}
          {exporting.kind === "error" ? (
            <p
              role="alert"
              data-testid="export-error"
              className="font-medium text-red-800 dark:text-red-300"
            >
              {exporting.reason === "blocked"
                ? copy.export.errors.blocked
                : exporting.reason === "rate_limited"
                  ? copy.export.errors.rateLimited
                  : copy.export.errors.generic}
            </p>
          ) : null}
        </div>
      </section>

      <StructureEditor
        projectId={projectId}
        summary={summary}
        missing={missing}
        copy={copy}
        intl={intl}
        number={number}
        onSaved={(node) => {
          upsertNode(node);
          announce(copy.structure.saved);
        }}
        onCreated={(node) => {
          upsertNode(node);
          announce(copy.structure.created);
        }}
        onRemove={setRemoving}
      />

      <MeasurementsTable
        groups={groups}
        articles={articles.map((article) => article.node)}
        copy={copy}
        number={number}
        projectHref={projectHref}
        reviewBase={reviewBase}
        onPlaced={(group, article) => {
          placeGroup(group.id, article ? article.id : null);
          const name = fill(copy.measurements.groupLabel, { n: group.groupNo });
          announce(
            article
              ? fill(copy.measurements.assigned, {
                  name,
                  article:
                    article.code || article.title || copy.measurements.selectNoTitle,
                })
              : fill(copy.measurements.unassigned, { name }),
          );
        }}
      />

      <RemoveDialog
        projectId={projectId}
        node={removing}
        copy={copy}
        onClose={() => setRemoving(null)}
        onRemoved={(node) => {
          dropNode(node);
          setRemoving(null);
          announce(copy.structure.removed);
        }}
      />

      <div
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="map-announcement"
      >
        {announcement}
      </div>
    </div>
  );
}
