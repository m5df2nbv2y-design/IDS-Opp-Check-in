import { inflateSync } from "node:zlib";

/**
 * The text a pdf-lib PDF draws, in order. Each stream is sliced by its own /Length, not found by
 * pattern: compressed bytes can contain anything, and a pattern match once dropped a whole page.
 */
export function pdfText(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf).toString("latin1");
  const parts: string[] = [];
  for (const match of raw.matchAll(/\/Length (\d+)(?! \d+ R)[^>]*>>\s*stream\r?\n/g)) {
    const start = (match.index ?? 0) + match[0].length;
    const data = Buffer.from(raw.slice(start, start + Number(match[1])), "latin1");
    let body: string;
    try {
      body = inflateSync(data).toString("latin1");
    } catch {
      body = data.toString("latin1");
    }
    for (const hex of body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) parts.push(Buffer.from(hex[1], "hex").toString("latin1"));
  }
  return parts.join("\n");
}
