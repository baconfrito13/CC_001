/**
 * Hostile PDFs for the T-04 tests (docs/04-architecture.md section 11, security audit SEC-03): files
 * a customer's browser would never produce but an attacker with a trial account can upload. They
 * are written by hand, object by object, because the point is exactly what a normal exporter
 * never writes: a page tree that points back at itself, forms that paint each other thousands of
 * times, a content stream of a million operators.
 *
 * Every function returns the bytes of a small file (a few kilobytes at most, except the operator
 * flood, which is a few megabytes of repeated text); none of them contains anything real.
 */

interface RawObject {
  /** The object body, without the `n 0 obj` / `endobj` frame. */
  body: string;
}

/** Assemble numbered objects (1-based, in order) into a PDF with a correct cross-reference table. */
function assemble(objects: RawObject[], root = 1): Uint8Array {
  const encoder = new TextEncoder();
  const parts: string[] = ["%PDF-1.7\n"];
  const offsets: number[] = [];
  let length = parts[0]?.length ?? 0;
  objects.forEach((object, index) => {
    offsets.push(length);
    const chunk = `${index + 1} 0 obj\n${object.body}\nendobj\n`;
    parts.push(chunk);
    length += chunk.length;
  });
  const xrefAt = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${root} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  parts.push(xref);
  // All content is ASCII, so characters and bytes are the same thing and the offsets hold.
  return encoder.encode(parts.join(""));
}

const stream = (dictionary: string, content: string): string =>
  `<< ${dictionary} /Length ${content.length} >>\nstream\n${content}\nendstream`;

const A4 = "[0 0 595 842]";

/**
 * A page tree whose root lists itself among its children, next to one real page. A reader that
 * walks the tree without remembering where it has been never reaches the end of it.
 */
export function cyclicPageTree(): Uint8Array {
  return assemble([
    { body: "<< /Type /Catalog /Pages 2 0 R >>" },
    { body: "<< /Type /Pages /Kids [2 0 R 3 0 R 2 0 R] /Count 3 >>" },
    { body: `<< /Type /Page /Parent 2 0 R /MediaBox ${A4} /Contents 4 0 R >>` },
    { body: stream("", "0 0 m 100 100 l S") },
  ]);
}

/**
 * Forms that paint each other `fanout` times, `depth` levels deep: the page paints the first
 * once, so the drawing is `fanout ** depth` operations from a file of a few hundred bytes (the
 * "billion laughs" of PDF). Depth 40 with a fan-out of 2 is far more than any machine can draw.
 * `leaf` is what the innermost form draws (a line by default).
 */
export function formBomb(
  depth: number,
  fanout = 2,
  leaf: { content: string; resources?: string } = { content: "0 0 m 50 50 l S" },
): Uint8Array {
  const objects: RawObject[] = [
    { body: "<< /Type /Catalog /Pages 2 0 R >>" },
    { body: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>" },
  ];
  const firstForm = 5;
  const pageResources = `/Resources << /XObject << /F0 ${firstForm} 0 R >> >>`;
  objects.push({
    body: `<< /Type /Page /Parent 2 0 R /MediaBox ${A4} ${pageResources} /Contents 4 0 R >>`,
  });
  objects.push({ body: stream("", "/F0 Do") });
  for (let level = 0; level < depth; level += 1) {
    const last = level === depth - 1;
    const next = `/F${level + 1}`;
    const resources = last
      ? (leaf.resources ?? "")
      : `/Resources << /XObject << ${next} ${firstForm + level + 1} 0 R >> >>`;
    const content = last
      ? leaf.content
      : Array.from({ length: fanout }, () => `${next} Do`).join("\n");
    objects.push({
      body: stream(`/Type /XObject /Subtype /Form /BBox ${A4} ${resources}`, content),
    });
  }
  return assemble(objects);
}

/** The same bomb, but what the innermost form draws is text: a reader that skips forms without text cannot skip it. */
export function textBomb(depth: number, fanout = 2): Uint8Array {
  return formBomb(depth, fanout, {
    content: "BT /T1 12 Tf 10 10 Td (ESC. 1/100) Tj ET",
    resources:
      "/Resources << /Font << /T1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>",
  });
}

/**
 * A chain of `depth` forms, each painting only the next one (no multiplication): the depth of
 * the nesting is the whole attack, and a reader that recurses once per level meets its stack
 * limit.
 */
export function nestedForms(depth: number): Uint8Array {
  return formBomb(depth, 1);
}

/** One page whose content stream draws `operators` short lines: size, not cleverness. */
export function operatorFlood(operators: number): Uint8Array {
  const line = "10 10 m 20 20 l S\n";
  return assemble([
    { body: "<< /Type /Catalog /Pages 2 0 R >>" },
    { body: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>" },
    { body: `<< /Type /Page /Parent 2 0 R /MediaBox ${A4} /Contents 4 0 R >>` },
    { body: stream("", line.repeat(Math.ceil(operators / 3))) },
  ]);
}

/**
 * A cross-reference table that declares `entries` objects it does not have, in a file of a few
 * hundred bytes: the reader is told to expect a table the size of `entries` lines.
 */
export function crossReferenceBomb(entries: number): Uint8Array {
  const body = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const xrefAt = body.length;
  return new TextEncoder().encode(
    `${body}xref\n0 ${entries}\n0000000000 65535 f \ntrailer\n<< /Size ${entries} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`,
  );
}
