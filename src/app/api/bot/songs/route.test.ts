import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { makePng } from "@/test/png";

vi.mock("@/lib/db/supabase-auth", () => ({
  exchangeTokenHash: vi.fn(async () => ({
    accessToken: "jwt",
    role: "bot",
    expiresAt: Date.now() + 3_600_000,
  })),
}));
vi.mock("@/lib/db/supabase-server", () => ({
  TABLES: {},
  getServiceClient: () => ({
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { email: "bot@example.com" } },
          error: null,
        }),
        generateLink: async () => ({
          data: { properties: { hashed_token: "hash" } },
          error: null,
        }),
      },
    },
  }),
}));
vi.mock("@/lib/server/service-bot-keys", () => ({
  findBotByKey: vi.fn(async (key: string) => (key === KEY ? "bot-1" : null)),
}));
vi.mock("@/lib/server/service-bot", () => ({
  addScore: vi.fn(),
  listSongsMissingScore: vi.fn(async () => [{ id: 1, title: "歌" }]),
}));

import { addScore, listSongsMissingScore } from "@/lib/server/service-bot";
import { GET, POST } from "./route";

const KEY = vi.hoisted(() => "k".repeat(64));
const URL = "http://localhost/api/bot/songs";
const auth = { authorization: `Bearer ${KEY}` };

function scoreFile(content: Buffer = makePng()) {
  return new File([new Uint8Array(content)], "score.png", {
    type: "image/png",
  });
}

async function post(
  parts: [string, string | File][],
  headers: Record<string, string> = {},
) {
  const form = new FormData();
  for (const [name, value] of parts) form.append(name, value);
  // Serialise first, so the request carries a Content-Length as over the network
  const encoded = new Response(form);
  const body = await encoded.arrayBuffer();
  return POST(
    new NextRequest(URL, {
      method: "POST",
      body,
      headers: {
        ...auth,
        "content-type": encoded.headers.get("content-type") ?? "",
        "content-length": String(body.byteLength),
        ...headers,
      },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/bot/songs", () => {
  it("lists songs without a score", async () => {
    const res = await GET(
      new NextRequest(`${URL}?missing=score`, { headers: auth }),
    );
    expect(await res.json()).toEqual({ songs: [{ id: 1, title: "歌" }] });
    expect(listSongsMissingScore).toHaveBeenCalledWith("jwt");
  });

  it("requires the key and a known filter", async () => {
    expect((await GET(new NextRequest(`${URL}?missing=score`))).status).toBe(
      401,
    );
    const res = await GET(
      new NextRequest(`${URL}?missing=lyrics`, { headers: auth }),
    );
    expect(res.status).toBe(400);
  });
});

describe("POST /api/bot/songs", () => {
  it.each([
    ["a text part", '{"song_id":7}'],
    ["a file part", new File(['{"song_id":7}'], "song.json")],
  ])("accepts data as %s", async (_name, data) => {
    const res = await post([
      ["data", data],
      ["score", scoreFile()],
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      song_id: 7,
      results: { score: "written" },
    });
    expect(addScore).toHaveBeenCalledWith(7, makePng(), "jwt");
  });

  it("names the parts that are not open yet", async () => {
    const inJson = await post([
      ["data", '{"song_id":7,"supplements":[]}'],
      ["score", scoreFile()],
    ]);
    expect(inJson.status).toBe(400);
    expect((await inJson.json()).error).toContain("supplements");

    const asPart = await post([
      ["data", '{"song_id":7}'],
      ["score", scoreFile()],
      ["cover", scoreFile()],
    ]);
    expect(asPart.status).toBe(400);
    expect((await asPart.json()).error).toContain("cover");
    expect(addScore).not.toHaveBeenCalled();
  });

  it.each<[string, [string, string | File][]]>([
    ["no data", [["score", scoreFile()]]],
    [
      "broken JSON",
      [
        ["data", "{"],
        ["score", scoreFile()],
      ],
    ],
    [
      "a path as song_id",
      [
        ["data", '{"song_id":"../1"}'],
        ["score", scoreFile()],
      ],
    ],
    [
      "a negative song_id",
      [
        ["data", '{"song_id":-1}'],
        ["score", scoreFile()],
      ],
    ],
    ["nothing to write", [["data", '{"song_id":7}']]],
    [
      "score as text",
      [
        ["data", '{"song_id":7}'],
        ["score", "x"],
      ],
    ],
    [
      "score given twice",
      [
        ["data", '{"song_id":7}'],
        ["score", scoreFile()],
        ["score", scoreFile()],
      ],
    ],
    [
      "HTML named .png",
      [
        ["data", '{"song_id":7}'],
        ["score", scoreFile(Buffer.from("<html>"))],
      ],
    ],
  ])("rejects %s", async (_name, parts) => {
    expect((await post(parts)).status).toBe(400);
    expect(addScore).not.toHaveBeenCalled();
  });

  it("checks the key before anything else", async () => {
    const res = await post([["data", "{"]], { authorization: "Bearer nope" });
    expect(res.status).toBe(401);
  });

  it("refuses oversized or unsized bodies without reading them", async () => {
    const oversized = new NextRequest(URL, {
      method: "POST",
      headers: { ...auth, "content-length": String(50 * 1024 * 1024) },
    });
    const readBody = vi.spyOn(oversized, "formData");
    expect((await POST(oversized)).status).toBe(413);
    expect(readBody).not.toHaveBeenCalled();

    const unsized = new NextRequest(URL, { method: "POST", headers: auth });
    expect((await POST(unsized)).status).toBe(411);
  });

  it("rejects a body that is not multipart", async () => {
    const res = await POST(
      new NextRequest(URL, {
        method: "POST",
        body: "{}",
        headers: {
          ...auth,
          "content-type": "application/json",
          "content-length": "2",
        },
      }),
    );
    expect(res.status).toBe(400);
  });
});
