/**
 * Structural check for PNGs from outside: walks the chunks instead of trusting the
 * file name or the first bytes. Catches renamed files, truncated downloads, data
 * appended after the image, and dimensions that would blow up a browser's memory.
 * It does not decode the pixels.
 */

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Scores stitched from several pages are long, hence the generous height */
const MAX_SIDE = 30_000;
const MAX_PIXELS = 100_000_000;

/** Returns what is wrong (to follow the image's name in a sentence), or null when fine */
export function checkPng(file: Buffer): string | null {
  if (!file.subarray(0, 8).equals(SIGNATURE)) return "不是 PNG 图片";

  let offset = 8;
  let hasData = false;
  // Each chunk: 4 bytes length, 4 bytes type, data, 4 bytes CRC
  while (offset + 12 <= file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString("latin1", offset + 4, offset + 8);
    const next = offset + 12 + length;
    if (next > file.length) return "不完整，可能没下载完";

    if (offset === 8) {
      if (type !== "IHDR" || length !== 13) return "不是有效的 PNG 图片";
      const width = file.readUInt32BE(offset + 8);
      const height = file.readUInt32BE(offset + 12);
      if (width === 0 || height === 0) return "不是有效的 PNG 图片";
      if (
        width > MAX_SIDE ||
        height > MAX_SIDE ||
        width * height > MAX_PIXELS
      ) {
        return `尺寸太大（${width}×${height}）`;
      }
    }
    if (type === "IDAT") hasData = true;
    if (type === "IEND") {
      if (!hasData) return "没有图像内容";
      return next === file.length ? null : "末尾有多余的数据，请重新导出";
    }
    offset = next;
  }
  return "不完整，可能没下载完";
}
