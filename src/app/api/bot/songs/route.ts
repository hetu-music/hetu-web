import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withBot } from "@/lib/server/bot-auth";
import { addScore, listSongsMissingScore } from "@/lib/server/service-bot";
import { checkPng } from "@/lib/utils/utils-png";

/**
 * Agent endpoint (docs/BOT.md). One POST carries everything found for one song:
 * `data` is a JSON part, images are separate file parts.
 * Only the score is open for now. Anything else is rejected rather than ignored,
 * so the agent never mistakes a dropped field for a saved one.
 */

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** Images plus room for the JSON part and multipart overhead */
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 1024 * 1024;
const MAX_DATA_BYTES = 64 * 1024;

const DataSchema = z.strictObject(
  { song_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `没有开放这些内容：${issue.keys.join("、")}`
        : undefined,
  },
);

const PARTS = new Set(["data", "score"]);

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

/** Songs still missing something: GET /api/bot/songs?missing=score */
export const GET = withBot(
  "GET /api/bot/songs",
  async (request, { accessToken }) => {
    if (request.nextUrl.searchParams.get("missing") !== "score") {
      return fail("missing 目前只能是 score");
    }
    const songs = await listSongsMissingScore(accessToken);
    return NextResponse.json({ songs });
  },
);

async function readForm(
  request: NextRequest,
): Promise<{ form: FormData } | { response: NextResponse }> {
  // The whole body is buffered in memory, so its size has to be known up front
  const length = Number(request.headers.get("content-length"));
  if (!length) return { response: fail("缺少 Content-Length", 411) };
  if (length > MAX_BODY_BYTES) return { response: fail("请求体太大", 413) };
  try {
    return { form: await request.formData() };
  } catch {
    return { response: fail("请求体要用 multipart/form-data") };
  }
}

/** Submit one song: POST /api/bot/songs */
export const POST = withBot(
  "POST /api/bot/songs",
  async (request, { accessToken }) => {
    const read = await readForm(request);
    if ("response" in read) return read.response;
    const { form } = read;

    const names = [...form.keys()];
    const unknown = names.filter((name) => !PARTS.has(name));
    if (unknown.length > 0) {
      return fail(`没有开放这些内容：${unknown.join("、")}`);
    }
    if (new Set(names).size !== names.length) {
      return fail("data 与 score 各只能有一份");
    }

    const dataPart = form.get("data");
    if (dataPart === null) return fail("缺少 data");
    if (typeof dataPart !== "string" && dataPart.size > MAX_DATA_BYTES) {
      return fail("data 太大", 413);
    }
    let json: unknown;
    try {
      json = JSON.parse(
        typeof dataPart === "string" ? dataPart : await dataPart.text(),
      );
    } catch {
      return fail("data 不是有效的 JSON");
    }
    const parsed = DataSchema.safeParse(json);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "data 校验失败");
    }

    const score = form.get("score");
    if (score === null) return fail("没有要写入的内容，请附上 score");
    if (typeof score === "string") return fail("score 要作为文件上传");
    if (score.size > MAX_IMAGE_BYTES) return fail("乐谱不能超过 20MB", 413);
    const image = Buffer.from(await score.arrayBuffer());
    const invalid = checkPng(image);
    if (invalid) return fail(`乐谱${invalid}`);

    await addScore(parsed.data.song_id, image, accessToken);
    return NextResponse.json({
      song_id: parsed.data.song_id,
      results: { score: "written" },
    });
  },
);
