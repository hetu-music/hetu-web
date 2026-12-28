import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTableMockClient, makeQueryBuilder } from "@/test/mockSupabase";

vi.mock("@/lib/db/supabase-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/supabase-server")>()),
  getUserClient: vi.fn(),
}));
vi.mock("@/lib/server/service-songs", () => ({ updateSong: vi.fn() }));
vi.mock("@/lib/server/service-upload", () => ({
  readScoreFile: vi.fn(),
  uploadScoreFile: vi.fn(),
}));

import { getUserClient } from "@/lib/db/supabase-server";
import { updateSong } from "@/lib/server/service-songs";
import { readScoreFile, uploadScoreFile } from "@/lib/server/service-upload";
import { SongVersionError } from "@/lib/server/service-versions";
import { addScore, listSongsMissingScore } from "./service-bot";

const IMAGE = Buffer.from("image");

function mockSong(working: unknown, live: unknown = null) {
  vi.mocked(getUserClient).mockReturnValue(
    createTableMockClient({
      working_songs: makeQueryBuilder({ data: working, error: null }),
      published_songs: makeQueryBuilder({ data: live, error: null }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(readScoreFile).mockResolvedValue(null);
  vi.mocked(uploadScoreFile).mockResolvedValue({ success: true });
  vi.mocked(updateSong).mockResolvedValue({} as never);
});

describe("listSongsMissingScore", () => {
  it("leaves out songs with a score in the draft or on the live page", async () => {
    mockSong(
      [
        { id: 1, title: "缺", nmn_status: false },
        { id: 2, title: "未填", nmn_status: null },
        { id: 3, title: "草稿已有", nmn_status: true },
        { id: 4, title: "线上已有", nmn_status: false },
      ],
      [{ id: 4 }],
    );
    expect(await listSongsMissingScore("jwt")).toEqual([
      { id: 1, title: "缺" },
      { id: 2, title: "未填" },
    ]);
  });
});

describe("addScore", () => {
  it("uploads the image, then marks the draft", async () => {
    mockSong({ nmn_status: false }, { nmn_status: false });
    await addScore(7, IMAGE, "jwt");
    expect(uploadScoreFile).toHaveBeenCalledWith(IMAGE, "7");
    expect(updateSong).toHaveBeenCalledWith(7, { nmn_status: true }, "jwt");
  });

  it.each([
    ["the song does not exist", null, null, 404],
    ["the draft has a score", { nmn_status: true }, null, 409],
    [
      "only the live version has one",
      { nmn_status: false },
      { nmn_status: true },
      409,
    ],
  ])("writes nothing when %s", async (_name, working, live, status) => {
    mockSong(working, live);
    await expect(addScore(7, IMAGE, "jwt")).rejects.toMatchObject({ status });
    expect(uploadScoreFile).not.toHaveBeenCalled();
    expect(updateSong).not.toHaveBeenCalled();
  });

  it("never replaces a different image already on the image host", async () => {
    mockSong({ nmn_status: false });
    vi.mocked(readScoreFile).mockResolvedValue(Buffer.from("other"));
    await expect(addScore(7, IMAGE, "jwt")).rejects.toMatchObject({
      status: 409,
    });
    expect(uploadScoreFile).not.toHaveBeenCalled();
    expect(updateSong).not.toHaveBeenCalled();
  });

  it("finishes a request that failed after the upload", async () => {
    mockSong({ nmn_status: false });
    vi.mocked(readScoreFile).mockResolvedValue(Buffer.from("image"));
    await addScore(7, IMAGE, "jwt");
    expect(uploadScoreFile).not.toHaveBeenCalled();
    expect(updateSong).toHaveBeenCalledOnce();
  });

  it("does not upload when the image host cannot be checked", async () => {
    mockSong({ nmn_status: false });
    vi.mocked(readScoreFile).mockRejectedValue(new Error("502"));
    await expect(addScore(7, IMAGE, "jwt")).rejects.toThrow("502");
    expect(uploadScoreFile).not.toHaveBeenCalled();
  });

  it("does not mark the draft when the upload fails", async () => {
    mockSong({ nmn_status: false });
    vi.mocked(uploadScoreFile).mockResolvedValue({
      success: false,
      error: "R2",
    });
    await expect(addScore(7, IMAGE, "jwt")).rejects.toThrow("R2");
    expect(updateSong).not.toHaveBeenCalled();
  });

  it("tells a lost edit race apart from an existing score", async () => {
    mockSong({ nmn_status: false });
    vi.mocked(updateSong).mockRejectedValue(
      new SongVersionError("乐观锁冲突", 409),
    );
    await expect(addScore(7, IMAGE, "jwt")).rejects.toMatchObject({
      status: 503,
    });
  });
});
