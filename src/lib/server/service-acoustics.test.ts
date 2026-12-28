import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTableMockClient, makeQueryBuilder } from "@/test/mockSupabase";

vi.mock("@/lib/db/supabase-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/supabase-server")>()),
  getServiceClient: vi.fn(),
}));

import { getServiceClient } from "@/lib/db/supabase-server";
import { getSongAcoustics } from "./service-acoustics";

const row = {
  bpm: 55,
  key_do: "F",
  key_mode: "minor",
  vocal_low_midi: 48,
  vocal_high_midi: 67,
  vocal_low_at: null,
  vocal_high_at: 72.4,
  energy_curve: [0, 100],
};

function mock(analysis: unknown, changes: unknown = [], error: unknown = null) {
  vi.mocked(getServiceClient).mockReturnValue(
    createTableMockClient({
      published_song_audio_analysis: makeQueryBuilder({
        data: analysis,
        error,
      }),
      published_song_key_changes: makeQueryBuilder({
        data: changes,
        error: null,
      }),
    }),
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("getSongAcoustics", () => {
  it("lists the opening key first, then the changes", async () => {
    mock(row, [{ start_at: 36.5, key_do: "Ab", key_mode: null }]);
    expect(await getSongAcoustics(1)).toEqual({
      bpm: 55,
      keys: [
        { at: 0, tonic: "F", mode: "minor" },
        { at: 36.5, tonic: "Ab", mode: null },
      ],
      range: { low: { midi: 48, at: null }, high: { midi: 67, at: 72.4 } },
      energy: [0, 100],
    });
  });

  it("leaves the range out when it was not measured", async () => {
    mock({ ...row, vocal_low_midi: null, vocal_high_midi: null });
    expect((await getSongAcoustics(1))?.range).toBeNull();
  });

  it("returns null when not measured, or when every value is blank", async () => {
    mock(null);
    expect(await getSongAcoustics(1)).toBeNull();
    mock(Object.fromEntries(Object.keys(row).map((k) => [k, null])));
    expect(await getSongAcoustics(1)).toBeNull();
  });

  it("returns null instead of throwing when the read fails", async () => {
    mock(null, [], { message: "boom" });
    expect(await getSongAcoustics(1)).toBeNull();
    vi.mocked(getServiceClient).mockReturnValue(null);
    expect(await getSongAcoustics(1)).toBeNull();
  });
});
