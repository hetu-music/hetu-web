/**
 * 📝 supabase-server.ts — 服务端 Supabase 数据客户端
 *
 * ⚠️ 警告：本文件只能在服务端使用（Server Component、API Route 等），
 *    包含密钥，绝对不得暴露给客户端浏览器。
 *
 * === 两种权限客户端 ===
 *
 * getServiceClient()
 *   使用 Service Role Key（SUPABASE_SECRET_API），绕过 RLS。
 *   适用于：公共展示数据的全量读取（published_songs、catalog、imagery 相关表）。
 *
 * getUserClient(accessToken?)
 *   使用 Anon Key（NEXT_PUBLIC_SUPABASE_ANON_KEY），受 RLS 约束。
 *   使用 accessToken 时以登录用户身份执行，适用于后台操作（working_songs、草稿、users 表）。
 *
 * === 表名常量 ===
 *
 * 歌曲的表与视图见 docs/DATABASE.md：公开端只读 PUBLISHED_* 与 CATALOG，后台读 WORKING_*，
 * 写草稿与生命周期操作见 service-versions。
 */

// 构建期护栏：任何客户端组件（含其依赖链）引用本模块都会直接构建失败。
// 下方的 assertServerOnly() 只能在运行时发现问题，这一行把它提前到构建期。
import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// ─── 表名常量 — 全站唯一数据源，禁止在业务代码中硬编码表名字符串 ──────────────
//
// 权限说明：
//   getServiceClient()  — 高权限 (绕过 RLS)，仅用于服务端公共数据的只读展示
//   getUserClient()     — 用户权限 (受 RLS 约束)，所有写操作和用户关联读操作
//
// 各表对应的默认访问权限：
//   PUBLISHED_* / CATALOG → getServiceClient (视图，公开只读)
//   WORKING_*          → getUserClient    (视图，后台读)
//   SONG_VERSIONS 等    → getUserClient    (后台写草稿，RLS + 冻结触发器把关)
//   CREDIT_ALIASES     → 公开读 getServiceClient；后台增删 getUserClient
//   IMAGERY / _CAT / _MOTIFS → 公开读 getServiceClient；后台读写 getUserClient
//
// 读者数据：本人的读用用户会话（RLS 隔离）；写一律经服务端接口用 getServiceClient，
// 库里不给 authenticated 写这些表（授权清单见 migration 20261117120000）
//   USERS / COLLECTIONS / QUIZ_RESULTS → 本人读：用户会话；写：getServiceClient
//   COMMENTS / _LIKES  → 读：getServiceClient（需连带作者名），本人的列表用用户会话；
//                        写：getServiceClient，改、删自己的经 RPC（edit_comment、delete_comment）
//   USER_REQUESTS      → 本人读：用户会话；管理员回复：getUserClient（RLS 按角色放行）
export const TABLES = {
  // 歌曲（docs/DATABASE.md 第三节）
  SONGS: "songs", // 歌的身份；live_version_id 指向线上版本
  SONG_VERSIONS: "song_versions", // 资料，一个版本一行；published_at 为空是草稿
  SONG_LINKS: "song_links", // 各平台链接，挂在歌上，保存即生效
  SONG_AUDIO: "song_audio", // Navidrome 音频（原 navid_song）
  // 视图：线上的歌，列与原 music 一致。单曲页、收藏等「指名一首歌」的读它
  PUBLISHED_SONGS: "published_songs",
  // 视图：计入曲库的歌（published_songs 去掉有争议的）。统计、推荐、寻曲等「以曲库为整体」的读它
  CATALOG: "catalog",
  // 视图：每首歌的工作版本（有草稿用草稿），带 version_id、is_live、has_draft、ever_published。后台读它
  WORKING_SONGS: "working_songs",
  CREDIT_ALIASES: "credit_aliases", // 署名别名 → 主名，公开读取时归并

  // 意象系统表
  IMAGERY: "imagery",
  IMAGERY_SUMMARY_ALL: "imagery_summary_all", // 视图：全部词及次数，含争议歌曲（后台词典）
  IMAGERY_CAT: "imagery_categories", // 十七个类别，带门类 domain；固定，后台只读
  MOTIFS: "motifs", // 母题：标注与词登记挂的那一层
  IMAGERY_MOTIFS: "imagery_motifs", // 词 → 可取的母题（见 IMAGERY.md）
  EMOTIONS: "emotions", // 基调词表（见 IMAGERY.md）
  // 编校数据挂在版本上（version_id），行的 id 在各版本间不变；只能写在草稿上
  SONG_IMAGERY: "song_imagery", // 意象标注（原 imagery_occurrences）
  // 两个视图一条标注一行，part_motif_ids 是读时展开的「同时算进」；时间标签由服务端按歌词算
  PUBLISHED_SONG_IMAGERY: "published_song_imagery", // 视图：线上版本的标注，带 song_id
  WORKING_SONG_IMAGERY: "working_song_imagery", // 视图：工作版本的标注，带 song_id、歌名、词名、母题名
  SONG_EMOTIONS: "song_emotions", // 每首歌的主、副基调
  PUBLISHED_SONG_EMOTIONS: "published_song_emotions", // 视图：线上版本的基调，带 song_id
  SONG_COLLATIONS: "song_collations", // 校记：管理员写在歌词上的勘误
  SONG_COLLATION_REVISERS: "song_collation_revisers", // 校记、补遗的订者名单

  // 声律勘鉴（见 AUDIO.md）
  SONG_AUDIO_ANALYSIS: "song_audio_analysis", // 机器测量（速度、调、音域），挂在歌上，不随发布
  PUBLISHED_SONG_AUDIO_ANALYSIS: "published_song_audio_analysis", // 视图：在线的歌的测量
  SONG_KEY_CHANGES: "song_key_changes", // key changes after the opening key, one row each
  PUBLISHED_SONG_KEY_CHANGES: "published_song_key_changes", // view: key changes of live songs
  INSTRUMENTS: "instruments", // 乐器词表，不分版本
  SONG_INSTRUMENTS: "song_instruments", // 配器标注，挂在版本上
  PUBLISHED_SONG_INSTRUMENTS: "published_song_instruments", // 视图：线上版本的配器，带 song_id、乐器名
  SONG_VOCAL_TRAITS: "song_vocal_traits", // 唱法标注，挂在版本上
  PUBLISHED_SONG_VOCAL_TRAITS: "published_song_vocal_traits", // 视图：线上版本的唱法，带 song_id

  // 用户与互动表
  USERS: "users",
  COLLECTIONS: "collections",
  COMMENTS: "comments",
  COMMENT_LIKES: "comment_likes",
  QUIZ_RESULTS: "quiz_results", // 寻曲结果的保存记录，每人最多 5 条

  // 故事页专用表
  STORY_QJTX: "story_qjtx",

  // 审计日志
  AUDIT_LOGS: "audit_logs",

  // bot 接口的密钥（只存哈希），只有 service role 能读
  BOT_KEYS: "bot_keys",

  // 用户请求/反馈表
  USER_REQUESTS: "user_requests",
} as const;

// ─── 服务端运行时检查 ──────────────────────────────────────────────────────

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error(
      "[supabase-server] 此模块只能在服务端使用，包含密钥，不得暴露给客户端。",
    );
  }
}

// ─── 客户端缓存（进程级单例）───────────────────────────────────────────────
//
// 只缓存不带用户身份的客户端（service / 匿名）。带 accessToken 的客户端一律
// 新建：此前是以 JWT 本身作为 Map 的 key，等于把一批用户令牌长期挂在进程全局
// 变量上；而且上限 20 的 FIFO 淘汰在并发管理员较多时会反复失效，缓存本身也没
// 起到作用。
//
// 新建客户端必须关掉 auth 的会话机制：supabase-js 默认 autoRefreshToken: true，
// 在 Node 里构造时就会起一个 30s 的 setInterval，闭包持有整个客户端且永不清除，
// 于是每个新建的客户端都无法被 GC（实测 ~13KB/个，线上表现为内存只涨不降）。
// 服务端只用 accessToken 发请求，不需要刷新、持久化或从 URL 恢复会话。
const SERVER_AUTH_OPTIONS = {
  autoRefreshToken: false,
  persistSession: false,
  detectSessionInUrl: false,
} as const;

const clientCache = new Map<string, SupabaseClient>();

function getCachedClient(url: string, key: string): SupabaseClient {
  const cacheKey = `${url}::${key}`;
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = createClient(url, key, { auth: SERVER_AUTH_OPTIONS });
    clientCache.set(cacheKey, client);
  }
  return client;
}

// ─── 公共 API ──────────────────────────────────────────────────────────────

let hasWarnedService = false;
let hasWarnedUser = false;

/**
 * 高权限客户端（Service Role Key）
 *
 * 绕过 RLS，可读取所有 data，仅用于公共展示数据的服务端全量读取。
 * 环境变量缺失时返回 null（构建时降级为空数据而不是抛异常）。
 */
export function getServiceClient(): SupabaseClient | null {
  assertServerOnly();

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_API;

  if (!url || !key || url === "placeholder" || key === "placeholder") {
    if (!hasWarnedService) {
      const isPlaceholder = url === "placeholder" || key === "placeholder";
      console.warn(
        `[supabase-server] SUPABASE_URL / SUPABASE_SECRET_API ${
          isPlaceholder ? "为占位符，已启用构建期降级模式" : "未配置"
        }`,
      );
      hasWarnedService = true;
    }
    return null;
  }

  return getCachedClient(url, key);
}

/**
 * 用户权限客户端（Anon Key + 可选 accessToken）
 *
 * 受 RLS 约束，用于后台操作（工作版本、草稿）和用户相关查询（users 表）。
 * 传入 accessToken 时以该登录用户身份执行请求。
 */
export function getUserClient(accessToken?: string): SupabaseClient | null {
  assertServerOnly();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key || url === "placeholder" || key === "placeholder") {
    if (!hasWarnedUser) {
      const isPlaceholder = url === "placeholder" || key === "placeholder";
      console.warn(
        `[supabase-server] NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY ${
          isPlaceholder ? "为占位符，已启用构建期降级模式" : "未配置"
        }`,
      );
      hasWarnedUser = true;
    }
    return null;
  }

  // 带用户身份的客户端不进缓存，避免把 JWT 挂在进程级 Map 上
  if (accessToken) {
    return createClient(url, key, {
      auth: SERVER_AUTH_OPTIONS,
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
  }

  return getCachedClient(url, key);
}

// ─── 分页工具 ──────────────────────────────────────────────────────────────

const PAGE_SIZE = 1000;

/**
 * 全量分页获取（Supabase/PostgREST 单次最多返回 1000 行）
 *
 * 循环 range 请求直到取完所有行，适用于超过 1000 行的大表。
 *
 * @param supabase     - Supabase 客户端实例
 * @param table        - 要查询的表名
 * @param selectFields - 查询字段（逗号分隔字符串）
 * @param extraFilter  - 可选的额外过滤/排序条件函数
 */
export async function fetchAll<T>(
  supabase: SupabaseClient,
  table: string,
  selectFields: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extraFilter?: (query: any) => any,
): Promise<T[]> {
  const results: T[] = [];
  let from = 0;

  while (true) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query: any = supabase
      .from(table)
      .select(selectFields)
      .range(from, from + PAGE_SIZE - 1);

    if (extraFilter) {
      query = extraFilter(query);
    }

    const { data, error } = await query;

    if (error) {
      console.error(
        `[fetchAll] 获取 "${table}" 失败 (range ${from}–${from + PAGE_SIZE - 1}):`,
        error,
      );
      break;
    }

    if (!data || data.length === 0) break;
    results.push(...(data as T[]));
    if (data.length < PAGE_SIZE) break; // 最后一页
    from += PAGE_SIZE;
  }

  return results;
}
