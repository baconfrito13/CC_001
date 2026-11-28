import type { MapNodeRecord, MapUnit } from "@/lib/data/types";

/**
 * The map page's calls to the server. Every answer is read by hand (no schema library in the
 * browser bundle) and reduced to what the page decides on; anything unexpected is a plain
 * "error", never something drawn on screen.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const json = (response: Response): Promise<unknown> => response.json().catch(() => null);

const headers = { "content-type": "application/json" };

const UNITS: readonly string[] = ["m", "m2", "m3"];

/** A node as the server sent it, or null when it is not one. */
export function parseNode(value: unknown): MapNodeRecord | null {
  if (!isRecord(value)) return null;
  const { id, parentId, kind, code, title, unit, thicknessM, sortOrder } = value;
  if (typeof id !== "string" || typeof code !== "string" || typeof title !== "string") {
    return null;
  }
  if (kind !== "chapter" && kind !== "article") return null;
  if (parentId !== null && typeof parentId !== "string") return null;
  if (unit !== null && !(typeof unit === "string" && UNITS.includes(unit))) return null;
  if (thicknessM !== null && typeof thicknessM !== "number") return null;
  if (typeof sortOrder !== "number") return null;
  return {
    id,
    parentId,
    kind,
    code,
    title,
    unit: unit as MapUnit | null, // reason: checked against the list just above
    thicknessM,
    sortOrder,
  };
}

/** Why a change was not made, in the words the page has a message for. */
export type Failure =
  | { reason: "invalid"; field: string }
  | {
      reason:
        | "rate_limited"
        | "incompatible_groups"
        | "incompatible_unit"
        | "not_confirmed"
        | "not_assignable"
        | "too_many"
        | "not_found"
        | "error";
    };

const CONFLICTS = [
  "incompatible_groups",
  "incompatible_unit",
  "not_confirmed",
  "not_assignable",
  "too_many",
] as const;

/** The failure a non-OK answer stands for. */
async function failureOf(response: Response): Promise<Failure> {
  if (response.status === 429) return { reason: "rate_limited" };
  if (response.status === 404) return { reason: "not_found" };
  const body = await json(response);
  if (response.status === 400 && isRecord(body) && Array.isArray(body.errors)) {
    const first: unknown = body.errors[0];
    if (isRecord(first) && typeof first.path === "string") {
      return { reason: "invalid", field: first.path };
    }
  }
  if (response.status === 409 && isRecord(body)) {
    const found = CONFLICTS.find((reason) => reason === body.reason);
    if (found) return { reason: found };
  }
  return { reason: "error" };
}

export async function createNode(
  projectId: string,
  body: {
    kind: "chapter" | "article";
    parentId?: string;
    title?: string;
    unit?: MapUnit;
  },
): Promise<{ ok: true; node: MapNodeRecord } | ({ ok: false } & Failure)> {
  const response = await fetch(`/api/projects/${projectId}/map/nodes`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  if (response.status === 201) {
    const answer = await json(response);
    const node = parseNode(isRecord(answer) ? answer.node : null);
    return node ? { ok: true, node } : { ok: false, reason: "error" };
  }
  return { ok: false, ...(await failureOf(response)) };
}

export async function updateNode(
  projectId: string,
  nodeId: string,
  patch: {
    code?: string;
    title?: string;
    unit?: MapUnit;
    thicknessM?: number | null;
  },
): Promise<{ ok: true; node: MapNodeRecord } | ({ ok: false } & Failure)> {
  const response = await fetch(`/api/projects/${projectId}/map/nodes/${nodeId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(patch),
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  if (response.ok) {
    const answer = await json(response);
    const node = parseNode(isRecord(answer) ? answer.node : null);
    return node ? { ok: true, node } : { ok: false, reason: "error" };
  }
  return { ok: false, ...(await failureOf(response)) };
}

export async function deleteNode(
  projectId: string,
  nodeId: string,
): Promise<{ ok: true } | ({ ok: false } & Failure)> {
  const response = await fetch(`/api/projects/${projectId}/map/nodes/${nodeId}`, {
    method: "DELETE",
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  // Already gone is as good as deleted.
  if (response.ok || response.status === 404) return { ok: true };
  return { ok: false, ...(await failureOf(response)) };
}

export async function assignGroup(
  sheetId: string,
  groupId: string,
  articleId: string | null,
): Promise<{ ok: true } | ({ ok: false } & Failure)> {
  const response = await fetch(`/api/sheets/${sheetId}/groups/${groupId}/article`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ articleId }),
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  if (response.ok) return { ok: true };
  return { ok: false, ...(await failureOf(response)) };
}

/** The file name the server chose (ASCII), or a plain one. */
const fileNameOf = (response: Response): string =>
  /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
  "mapa-de-quantidades.xlsx";

export async function exportMap(
  projectId: string,
  locale: "en" | "pt",
): Promise<
  | { ok: true; blob: Blob; fileName: string }
  | { ok: false; reason: "blocked" | "rate_limited" | "error" }
> {
  const response = await fetch(`/api/projects/${projectId}/export`, {
    method: "POST",
    headers,
    body: JSON.stringify({ locale }),
  }).catch(() => null);
  if (!response) return { ok: false, reason: "error" };
  if (response.ok) {
    return { ok: true, blob: await response.blob(), fileName: fileNameOf(response) };
  }
  if (response.status === 409) return { ok: false, reason: "blocked" };
  return { ok: false, reason: response.status === 429 ? "rate_limited" : "error" };
}
