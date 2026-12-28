import { describe, expect, it } from "vitest";
import { makePng, pngChunk } from "@/test/png";
import { checkPng } from "./utils-png";

describe("checkPng", () => {
  it("accepts a complete PNG", () => {
    expect(checkPng(makePng())).toBeNull();
  });

  it("accepts a long stitched score", () => {
    expect(checkPng(makePng(2000, 20_000))).toBeNull();
  });

  it.each([
    ["a renamed JPEG", Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "不是 PNG"],
    ["an empty file", Buffer.alloc(0), "不是 PNG"],
    ["only the signature", makePng().subarray(0, 8), "不完整"],
    ["a truncated download", makePng().subarray(0, -6), "不完整"],
    [
      "data appended after the image",
      Buffer.concat([makePng(), Buffer.from("<script>")]),
      "多余的数据",
    ],
    ["zero width", makePng(0, 10), "不是有效"],
    ["a side that is too long", makePng(10, 30_001), "尺寸太大"],
    ["too many pixels", makePng(20_000, 20_000), "尺寸太大"],
    [
      "no image data",
      Buffer.concat([
        makePng().subarray(0, 8 + 25),
        pngChunk("IEND", Buffer.alloc(0)),
      ]),
      "没有图像内容",
    ],
    [
      "a first chunk that is not IHDR",
      Buffer.concat([
        makePng().subarray(0, 8),
        pngChunk("tEXt", Buffer.alloc(13)),
      ]),
      "不是有效",
    ],
  ])("rejects %s", (_name, file, message) => {
    expect(checkPng(file)).toContain(message);
  });
});
