import type { PublicDocument } from "@/lib/documents/dto";

/**
 * The browser side of an upload (US-02): register, send the file to the signed URL, then ask
 * the server to check it and create the sheets. The file body goes only to the signed URL; the
 * requests to the application carry a few hundred bytes of JSON (criterion 1).
 *
 * Everything that talks to the network is injected, so the sequence (and what is cleaned up when
 * a step fails) is tested without a browser.
 */

export type UploadOutcome =
  | { status: "ready"; document: PublicDocument }
  | { status: "rejected" }
  | { status: "interrupted" }
  | { status: "rate_limited" }
  | { status: "error" };

export interface UploadTransport {
  /** JSON request to the application. */
  request(
    method: "POST",
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown }>;
  /** Send the file to the signed URL. `ok: false` means the transfer did not complete. */
  put(
    url: string,
    file: File,
    onProgress: (fraction: number) => void,
  ): Promise<{ ok: boolean }>;
}

function field(body: unknown, key: string): unknown {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[key] // reason: narrowed to a non-null object just above
    : undefined;
}

export async function runUpload(input: {
  projectId: string;
  file: File;
  transport: UploadTransport;
  onProgress: (fraction: number) => void;
  onChecking: () => void;
}): Promise<UploadOutcome> {
  const { projectId, file, transport } = input;

  const registered = await transport
    .request("POST", `/api/projects/${projectId}/documents`, {
      fileName: file.name,
      sizeBytes: file.size,
    })
    .catch(() => null);
  if (!registered) return { status: "error" };
  if (registered.status === 422) return { status: "rejected" };
  if (registered.status === 429) return { status: "rate_limited" };
  const documentId = field(registered.body, "documentId");
  const uploadUrl = field(registered.body, "uploadUrl");
  if (
    registered.status !== 201 ||
    typeof documentId !== "string" ||
    typeof uploadUrl !== "string"
  ) {
    return { status: "error" };
  }

  /** The upload cannot be used any more: drop whatever reached storage, right away. */
  const abort = () =>
    transport
      .request("POST", `/api/documents/${documentId}/abort`)
      .catch(() => undefined);

  const sent = await transport
    .put(uploadUrl, file, input.onProgress)
    .catch(() => ({ ok: false }));
  if (!sent.ok) {
    await abort();
    return { status: "interrupted" };
  }

  input.onChecking();
  const finalized = await transport
    .request("POST", `/api/documents/${documentId}/finalize`)
    .catch(() => null);
  if (!finalized) {
    await abort();
    return { status: "interrupted" };
  }
  if (finalized.status === 200) {
    const document = field(finalized.body, "document");
    return document
      ? { status: "ready", document: document as PublicDocument }
      : { status: "error" }; // reason: the server sends exactly this shape
  }
  if (finalized.status === 422) return { status: "rejected" };
  if (finalized.status === 409) return { status: "interrupted" };
  if (finalized.status === 429) return { status: "rate_limited" };
  await abort();
  return { status: "error" };
}

/** The real transport: `fetch` for JSON and `XMLHttpRequest` for the file (it reports progress). */
export const browserTransport: UploadTransport = {
  async request(method, path, body) {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const parsed: unknown = await response.json().catch(() => null);
    return { status: response.status, body: parsed };
  },
  put(url, file, onProgress) {
    return new Promise((resolve) => {
      // The same request the Supabase storage client makes for a signed upload URL.
      const form = new FormData();
      form.append("cacheControl", "3600");
      form.append("", file);
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0)
          onProgress(event.loaded / event.total);
      };
      xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300 });
      xhr.onerror = () => resolve({ ok: false });
      xhr.onabort = () => resolve({ ok: false });
      xhr.ontimeout = () => resolve({ ok: false });
      xhr.send(form);
    });
  },
};
