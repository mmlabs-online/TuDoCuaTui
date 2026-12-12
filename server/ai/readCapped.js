// @ts-check
// Capped body reads: JSON for the provider adapters (readCapped), raw bytes for Drive files (readBytesCapped).

/**
 * Reads at most `maxBytes` of the body and parses it; null when over the cap (reader cancelled), not JSON or no body.
 * @param {Response} res
 * @param {number} maxBytes
 * @returns {Promise<unknown>}
 */
export async function readCapped(res, maxBytes) {
  const reader = res.body?.getReader();
  if (!reader) return null;
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Reads a web stream into bytes; null when it goes past `maxBytes` (the reader is cancelled). A stream that is
 * aborted mid-read rejects.
 * @param {ReadableStream<Uint8Array>} stream
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array | null>}
 */
export async function readBytesCapped(stream, maxBytes) {
  const reader = stream.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
