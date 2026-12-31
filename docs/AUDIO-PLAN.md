# 全曲扒谱：设计方案

把曲库里每首歌的人声、伴奏扒成音符和曲线，存进数据库，由服务器算好结果再给页面。本文是动手前的设计，供实施和检查时对照；做完后把定下来的内容并入 `AUDIO.md`、`DATABASE.md`，本文删除。

**状态（2027-01-01）：方法已在 7 首歌上试过，表结构已定稿并在本地验证，正式脚本已写好并重跑过 6 首，migration 还没写。** 标「待验证」的是还没有数据支持的设计。

## 一、目标与边界

- 全库 331 首都有：人声音符、人声连续音高、伴奏音符、鼓点、各声部响度。
- 原始数据只给服务器读。页面做成什么样、公开哪些，另行决定，不在本文范围内。
- 音频不上传，全部在本机分析。例外是用 Gemini 认乐器，见第六节。
- 分轨音频不进数据库，也不公开。

## 二、流程

```
整首歌
 └─ HyperACE ─┬─ 人声 ─┬─ GAME ─→ 人声音符
              │        └─ pYIN ─→ 连续音高（只留 GAME 认为在唱的地方）
              └─ 伴奏 ─┬─ dettato 第一遍 ─→ 伴奏音符、鼓点
                       ├─ BS-RoFormer SW ─→ 鼓、贝斯、吉他、钢琴、其他
                       └─ 去掉鼓，dettato 第二遍 ─→ 核对第一遍的音
```

| 步骤 | 做法 |
|---|---|
| 1. 分人声 | HyperACE 分出人声；伴奏 = 原曲 − 人声 |
| 2. 分伴奏 | BS-RoFormer SW 把伴奏拆成五条。它也会给出一条人声，这里几乎是空的，丢掉 |
| 3. 人声音符 | GAME，沿用现有脚本的参数 |
| 4. 连续音高 | pYIN，每 10 毫秒一点，范围 82~880 Hz。GAME 的音符前后各放宽 0.1 秒，之外的点留空（放宽多少待验证） |
| 5. 伴奏音符 | dettato 扒整条伴奏。不逐条分轨扒：《水上诗》上整条扒的旋律更全 |
| 6. 核对 | 伴奏去掉鼓再扒一遍。同音高、起点相差 50 毫秒以内的算「已确认」。没确认的照存，由读的一方决定用不用 |
| 7. 归组 | 每个伴奏音比较它的音高在贝斯、吉他、钢琴、其他四条分轨里的强度，归到最强的一条，存成 `bass_like`、`guitar_like`、`piano_like`、`other`（待验证） |
| 8. 测量 | 速度、调、音域沿用 `measure.py`；另算整首与各声部的响度，每 0.1 秒一点。曲势改由服务器现算 |

不做频谱筛选：要求频谱上有对应的峰，会误删约一成谱上确有的音。

### 模型

都放在 `samples/.models/`，不进仓库。

| 模型 | 来源与版本 | 授权 |
|---|---|---|
| HyperACE v2 | 见 `AUDIO.md` 第六节 | 作者没写 |
| GAME 1.0 large | 见 `AUDIO.md` 第六节 | 权重限非商业使用 |
| BS-RoFormer SW | Hugging Face `Blakus/bs_roformer_sw_6stem`，提交 `dd755f5f`，权重 SHA-256 以 `24e7d35e` 开头；模型代码用 `ZFTurbo/Music-Source-Separation-Training` 提交 `9c14e0b1` | 不清楚：原作者账号已不在，这份转存标 MIT，另一份标「未知」 |
| dettato 2.0.1 | PyPI 程序包；四份权重在 Hugging Face `kobimusic`，提交 `a0d1e354`、`5633f28e`（evidence）、`5a94cea2`（grouper）、`97801f23`（drums） | Apache-2.0 |

pYIN 是 librosa 自带的算法，不是模型。

### 耗时与本机文件

RTX 3070 上每首约 2 分 35 秒（分轨与扒谱各占一半），全库约 14 小时，可以中断续跑。分轨与扒谱先后跑，不同时占显存。

每首歌的分轨（FLAC）和中间结果留在 `samples/.analysis/`，全库约 30 GB。改动第 3~8 步都不用重新分轨。

## 三、数据库

三张表，机器的两张，人工的一张。不迁就旧表：`song_key_changes` 和旧的 `song_audio_analysis` 删掉重建，里面的 41 首是测试数据，不搬。

```
songs ─┬─ song_audio_analysis ── song_audio_parts   机器：结论 ── 原始数据
       └─ song_audio_corrections                    人工：偶尔更正
```

- **以机器为主。** 机器的两张表随时整首重跑覆盖，不给人改。
- **人工更正单独放。** 改过的歌才有一行，脚本从不写这张表，重跑冲不掉。
- **结论与原始数据分开。** 结论一首歌一份，很小，页面直接显示，也能用来筛选。原始数据一个声部一份，占了几乎全部体积，只给服务器计算用。

### `song_audio_analysis`：结论，一首歌一行

| 列 | 含义 |
|---|---|
| `song_id` | 主键 |
| `bpm` | 每分钟拍数，测不准留空 |
| `key_start_ms`、`key_do`、`key_mode` | 调，按段存：第几毫秒起、简谱「1=」的音名、大小调。第一段从 0 起，每转一次多一段。没把握时三列都空；`key_mode` 里单段可以空 |
| `vocal_low_midi`、`vocal_median_midi`、`vocal_high_midi` | 音域，MIDI 音号，三列同空或同有 |
| `vocal_low_ms`、`vocal_high_ms` | 最低、最高音出现的时刻 |
| `analyzer_version`、`analyzed_at`、`created_at` | 哪版脚本、何时测的、何时写入。同一次跑出的声部数据也以这里为准 |

现在的脚本不找转调，只填一段，是全曲占比最大的调，转调的歌里它未必是开头的调。以后脚本会找了，直接多填几段，不用改表。

### `song_audio_parts`：原始数据，一个声部一行

| 列 | 含义 |
|---|---|
| `song_id`、`part` | 主键。`part` 为 `mix`（整首混音）、`vocal`、`bass_like`、`guitar_like`、`piano_like`、`other`、`drums` |
| `loudness` | 响度，每 100 毫秒一点，单位十分之一 dB，0 为满刻度，最低 −1200 |
| `pitch_curve` | 连续音高，每 10 毫秒一点，单位同 `pitch`，没唱的地方为空。只有 `vocal` 有 |
| `start_ms`、`duration_ms` | 每个音的起点与长度，毫秒，按起点排序 |
| `pitch` | 音高，百分之一半音，6000 = C4。鼓存 General MIDI 鼓件编号 |
| `strength` | 伴奏与鼓是力度 1~127；人声是响度，dB（负数）。只能在同一声部里比 |
| `confirmed` | 第二遍是否也扒到。人声和鼓没有第二遍，整列为空 |
| `created_at` | 何时写入 |

- **`_like` 是「听着像」，不是乐器名。** 分轨模型只会分贝斯、吉他、钢琴、其他，别的乐器会落进听着最像的一条：琵琶常在 `guitar_like`，笛、二胡、弦乐在 `other`。所以不照模型的叫法存成 `guitar`，免得日后当成真的吉他。页面不能拿它当乐器写，乐器名见第六节。同样的话写进列注释，跟着表走。
- **没有的声部没有行：** 纯音乐没有 `vocal`，没有鼓的歌没有 `drums`。
- **没有音符的声部，音符各列为空：** `mix` 总是这样；某条伴奏分轨有声音、却没有音归给它时也是。不存空数组。

### `song_audio_corrections`：人工更正，改过的歌才有一行

列同 `song_audio_analysis` 的速度、调、音域。

- **填了的用人工的，空着的用机器的。** 速度、调、音域各算一项，调和音域整项替换：只改最高音，也要把整组音域填上。
- 只能改成别的值，不能改成「留空」。真遇到机器不该给值的歌再说。
- 直接在库里改，不做后台。

### 约定

- **读：** `published_song_audio_analysis` 给出在线的歌的结论，更正已经合并好，页面不用知道有更正表。`published_song_audio_parts` 给出在线的歌的原始数据。
- **写：** 一首歌调用一次 `replace_song_audio`，旧数据删掉、新数据写入在同一个事务里，要么全成功，要么不动。
- **权限：** 三张表开 RLS，不建策略。表、视图、函数都只授权 `service_role`。
- **不审计。** 机器的两张理由同现在的 `song_audio_analysis`；人工的改动很少。
- **原始数据不出服务器。** 接口和页面只能返回算好的结果。

### 为什么音符用数组

页面总是整首读。用 6 首歌实测，每首伴奏加鼓平均约 3700 个音：数组存法全库约 12 MB，一个音一行约 94 MB。代价是不能直接用 SQL 按音查歌。

### 建表草稿

已在本地 PGlite 验证。按正式脚本跑出的 6 首实测，全库约 31 MB。验证了：正常数据能写入并读回；38 种坏数据都被拒绝；写到一半出错时旧数据原样保留；重跑不影响更正；删歌时三张表级联删除。

```sql
drop view public.published_song_key_changes;
drop view public.published_song_audio_analysis;
drop table public.song_key_changes;
drop table public.song_audio_analysis;

-- Machine results, replaced as a whole on every run
create table public.song_audio_analysis (
  song_id bigint primary key references public.songs (id) on delete cascade,
  bpm numeric(5, 2) check (bpm between 30 and 300),
  key_start_ms integer[],
  key_do text[],
  key_mode text[],
  vocal_low_midi smallint check (vocal_low_midi between 21 and 108),
  vocal_median_midi smallint,
  vocal_high_midi smallint check (vocal_high_midi between 21 and 108),
  vocal_low_ms integer check (vocal_low_ms >= 0),
  vocal_high_ms integer check (vocal_high_ms >= 0),
  analyzer_version text not null check (analyzer_version = btrim(analyzer_version) and analyzer_version <> ''),
  analyzed_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (num_nulls(key_start_ms, key_do, key_mode) in (0, 3)),
  check (key_do is null or (array_ndims(key_do) = 1 and cardinality(key_do) > 0
    and cardinality(key_start_ms) = cardinality(key_do) and cardinality(key_mode) = cardinality(key_do))),
  check (key_start_ms[1] = 0 and array_position(key_start_ms, null) is null),
  check (key_do <@ array['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']),
  check (array_remove(key_mode, null) <@ array['major', 'minor']),
  check (num_nulls(vocal_low_midi, vocal_median_midi, vocal_high_midi) in (0, 3)),
  check (vocal_low_midi <= vocal_median_midi and vocal_median_midi <= vocal_high_midi),
  check (vocal_low_midi is not null or num_nonnulls(vocal_low_ms, vocal_high_ms) = 0)
);

create table public.song_audio_parts (
  song_id bigint not null references public.song_audio_analysis (song_id) on delete cascade,
  part text not null
    check (part in ('mix', 'vocal', 'bass_like', 'guitar_like', 'piano_like', 'other', 'drums')),
  loudness smallint[] not null,
  pitch_curve smallint[],
  start_ms integer[],
  duration_ms integer[],
  pitch smallint[],
  strength smallint[],
  confirmed boolean[],
  created_at timestamptz not null default now(),
  primary key (song_id, part),
  check (array_ndims(loudness) = 1 and cardinality(loudness) > 0 and array_position(loudness, null) is null
    and -1200 <= all (loudness) and 0 >= all (loudness)),
  check ((part = 'vocal') = (pitch_curve is not null)),
  check (array_ndims(pitch_curve) = 1 and cardinality(pitch_curve) > 0),
  check (0 <= all (array_remove(pitch_curve, null)) and 12700 >= all (array_remove(pitch_curve, null))),
  check (num_nulls(start_ms, duration_ms, pitch, strength) in (0, 4)),
  check (part <> 'mix' or start_ms is null),
  check (part not in ('vocal', 'drums') or start_ms is not null),
  check ((confirmed is not null) = (start_ms is not null and part not in ('vocal', 'drums'))),
  check (start_ms is null or (array_ndims(start_ms) = 1 and cardinality(start_ms) > 0
    and cardinality(duration_ms) = cardinality(start_ms)
    and cardinality(pitch) = cardinality(start_ms)
    and cardinality(strength) = cardinality(start_ms))),
  check (confirmed is null or cardinality(confirmed) = cardinality(start_ms)),
  check (array_position(start_ms, null) is null and array_position(duration_ms, null) is null
    and array_position(pitch, null) is null and array_position(strength, null) is null
    and array_position(confirmed, null) is null),
  check (0 <= all (start_ms) and 0 < all (duration_ms)),
  check (0 <= all (pitch) and 12700 >= all (pitch))
);

-- Hand corrections. Points at songs, not at the analysis row, so reruns leave it alone
create table public.song_audio_corrections (
  song_id bigint primary key references public.songs (id) on delete cascade,
  bpm numeric(5, 2) check (bpm between 30 and 300),
  key_start_ms integer[],
  key_do text[],
  key_mode text[],
  vocal_low_midi smallint check (vocal_low_midi between 21 and 108),
  vocal_median_midi smallint,
  vocal_high_midi smallint check (vocal_high_midi between 21 and 108),
  vocal_low_ms integer check (vocal_low_ms >= 0),
  vocal_high_ms integer check (vocal_high_ms >= 0),
  created_at timestamptz not null default now(),
  check (num_nonnulls(bpm, key_do, vocal_low_midi) > 0),
  check (num_nulls(key_start_ms, key_do, key_mode) in (0, 3)),
  check (key_do is null or (array_ndims(key_do) = 1 and cardinality(key_do) > 0
    and cardinality(key_start_ms) = cardinality(key_do) and cardinality(key_mode) = cardinality(key_do))),
  check (key_start_ms[1] = 0 and array_position(key_start_ms, null) is null),
  check (key_do <@ array['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']),
  check (array_remove(key_mode, null) <@ array['major', 'minor']),
  check (num_nulls(vocal_low_midi, vocal_median_midi, vocal_high_midi) in (0, 3)),
  check (vocal_low_midi <= vocal_median_midi and vocal_median_midi <= vocal_high_midi),
  check (vocal_low_midi is not null or num_nonnulls(vocal_low_ms, vocal_high_ms) = 0)
);

comment on table public.song_audio_analysis is
  '机器从音频测得的速度、调、音域，挂在歌上，不随发布。重跑时整首覆盖，不要手改，更正写进 song_audio_corrections';
comment on column public.song_audio_analysis.key_start_ms is
  '每段调从第几毫秒起，第一段为 0。只有一段时是全曲占比最大的调，不等于确认不转调';
comment on table public.song_audio_parts is
  '机器扒出的音符与曲线，一个声部一行。只给服务器计算用，不能原样返回给客户端';
comment on column public.song_audio_parts.part is
  '声部，不是乐器名。mix 是整首混音；_like 是分轨模型觉得像贝斯、吉他、钢琴的声音，琵琶常在 guitar_like；other 是都不像的，如笛、二胡、弦乐。不能拿来当乐器写，见 docs/AUDIO.md';
comment on column public.song_audio_parts.loudness is '响度，每 100 毫秒一点，十分之一 dB，0 为满刻度';
comment on column public.song_audio_parts.pitch_curve is
  '连续音高，每 10 毫秒一点，百分之一半音（6000 = C4），没唱的地方为空。只有 vocal 有';
comment on column public.song_audio_parts.pitch is '音高，百分之一半音（6000 = C4）；drums 为 General MIDI 鼓件编号';
comment on column public.song_audio_parts.strength is
  '伴奏与鼓是力度 1~127，人声是响度 dB。只能在同一声部里比';
comment on column public.song_audio_parts.confirmed is '去掉鼓再扒一遍时是否也扒到；人声和鼓没有第二遍，为空';
comment on table public.song_audio_corrections is
  '对 song_audio_analysis 的人工更正，改过的歌才有一行。速度、调、音域三项，填了的整项替换机器的值';

alter table public.song_audio_analysis enable row level security;
alter table public.song_audio_parts enable row level security;
alter table public.song_audio_corrections enable row level security;

create view public.published_song_audio_analysis with (security_invoker = true) as
select
  a.song_id,
  coalesce(c.bpm, a.bpm) as bpm,
  coalesce(c.key_start_ms, a.key_start_ms) as key_start_ms,
  coalesce(c.key_do, a.key_do) as key_do,
  coalesce(c.key_mode, a.key_mode) as key_mode,
  coalesce(c.vocal_low_midi, a.vocal_low_midi) as vocal_low_midi,
  coalesce(c.vocal_median_midi, a.vocal_median_midi) as vocal_median_midi,
  coalesce(c.vocal_high_midi, a.vocal_high_midi) as vocal_high_midi,
  -- A corrected range may leave the times blank: do not pair them with the machine's
  case when c.vocal_low_midi is null then a.vocal_low_ms else c.vocal_low_ms end as vocal_low_ms,
  case when c.vocal_low_midi is null then a.vocal_high_ms else c.vocal_high_ms end as vocal_high_ms,
  a.analyzer_version,
  a.analyzed_at
from public.songs s
join public.song_audio_analysis a on a.song_id = s.id
left join public.song_audio_corrections c on c.song_id = s.id
where s.live_version_id is not null;

create view public.published_song_audio_parts with (security_invoker = true) as
select p.song_id, p.part, p.loudness, p.pitch_curve, p.start_ms, p.duration_ms, p.pitch, p.strength, p.confirmed
from public.songs s
join public.song_audio_parts p on p.song_id = s.id
where s.live_version_id is not null;

comment on view public.published_song_audio_analysis is '在线的歌的速度、调、音域，已合并人工更正';
comment on view public.published_song_audio_parts is '在线的歌的音符与曲线，只给服务器计算用';

-- One call replaces one song, so a failure half way leaves the old data in place
create function public.replace_song_audio(p_analysis jsonb, p_parts jsonb)
returns void
language sql
set search_path = ''
as $$
  delete from public.song_audio_analysis where song_id = (p_analysis ->> 'song_id')::bigint;

  insert into public.song_audio_analysis (
    song_id, bpm, key_start_ms, key_do, key_mode, vocal_low_midi, vocal_median_midi, vocal_high_midi,
    vocal_low_ms, vocal_high_ms, analyzer_version, analyzed_at)
  select
    song_id, bpm, key_start_ms, key_do, key_mode, vocal_low_midi, vocal_median_midi, vocal_high_midi,
    vocal_low_ms, vocal_high_ms, analyzer_version, analyzed_at
  from jsonb_populate_record(null::public.song_audio_analysis, p_analysis);

  insert into public.song_audio_parts (
    song_id, part, loudness, pitch_curve, start_ms, duration_ms, pitch, strength, confirmed)
  select
    (p_analysis ->> 'song_id')::bigint, part, loudness, pitch_curve, start_ms, duration_ms, pitch, strength, confirmed
  from jsonb_populate_recordset(null::public.song_audio_parts, p_parts);
$$;

comment on function public.replace_song_audio(jsonb, jsonb) is
  '整首替换一首歌的机器测量与声部数据，不动人工更正';

revoke all on function public.replace_song_audio(jsonb, jsonb) from public;
grant execute on function public.replace_song_audio(jsonb, jsonb) to service_role;
grant all on public.song_audio_analysis, public.song_audio_parts, public.song_audio_corrections to service_role;
grant select on public.published_song_audio_analysis, public.published_song_audio_parts to service_role;
```

## 四、服务器算什么

| 结果 | 从哪来 |
|---|---|
| 速度、调、音域 | 读 `published_song_audio_analysis`。算法依赖 librosa，在本机算好存进去，不在服务器重算 |
| 曲势 | 由 `mix` 的响度现算，算法同现在的脚本。不再有 `energy_curve` 这一列 |
| 逐句旋律、声部进出、段落强弱等 | 由 `song_audio_parts` 现算，沿用现有页面缓存 |

## 五、试验结果

打分办法：把简谱抄成音符，按小节数推出每段的位置，只允许 ±0.4 秒微调；起点相差 0.15 秒以内、音高相同算对。随机基线是把谱子移调后同样打分。伴奏旋律只比音名，不管八度。不能让程序在整首歌里自由找位置，短旋律会匹配到别处。

| 歌 | 人声 | 前奏、间奏旋律 |
|---|---|---|
| 130 是风动（2017） | 30/30 | 99/99 |
| 223 未有相逢寄来时（2022） | 50/50 | 25/25 |
| 242 清醒梦（2023） | 43/44 | 118/120 |
| 354 风月叩关河（2026） | 45/46 | 46/50 |
| 352 却恨棠花（2026） | 50/50 | 75/82 |
| 361 过杜甫江阁（2026） | 68/71 | 64/70 |
| **合计** | **286/291（98%）** | **427/446（96%）** |
| 随机基线 | 9% | 27% |

- 人声每首只抽查一两段。
- 伴奏旋律连八度也对的只有 78%。
- 只留「已确认」的音：427 个对的音里少 5 个，全部伴奏音里去掉约 9%。去掉的是不是错音，没有办法证实。
- 178 水上诗：前奏、间奏的 61 个音全部找到（只比音名，容差 0.2 秒）。
- pYIN 只在《水上诗》上试过：与 GAME 的音符相差半个半音以内的占 83%，没有八度错误；但不加限制时，没唱的地方也会画线。

抄好的谱、打分脚本和原始结果在本机 `samples/.analysis/178-trial/`、`six-trial/`。

### 已知的不足

- 和弦里多扒了多少错音，没有标准答案，量不出来。鼓点也是。
- 2017 年以前的歌没有可用的谱（89、118、186 标了有谱，图片是 404），准不准不知道。
- 对唱、合唱分不出是谁唱的。
- 听感上的好坏没有人校过。

## 六、乐器名

**模型给的乐器名一律不存。** dettato 会把琵琶认成电吉他。乐器以歌词开头的乐手署名为准：331 首里有 134 首写了。署名只列额外请的乐手，编曲里的音源不在其中，所以它不是完整清单。

以后做重点歌曲的页面时，可以用 Gemini 补「在哪里响」：

- 只给它听分轨后的 8 秒片段。直接听混音，《水上诗》的琵琶每次都没认对；听分轨 4 次全对。
- 给候选名单，把吉他和其他两条分轨从头听到尾。223、361 两首这样做，署名的乐器都出现了，但也冒出没署名的（可能是音源，也可能听错）。
- 署名和 Gemini 都有的才显示。笛与箫、二胡与小提琴容易互相听错。
- 每首约 0.4 美元（`gemini-4-neon`，按每百万 token 输入 3、输出 15 美元算）。
- 上传哪些歌，每首都须先经站长同意。

让 Gemini 直接记音不可行：《水上诗》前奏对 0~14%，主歌人声对 16~19%。

## 七、实施与检查

每一步做完、检查通过再往下走。

- [x] **1. 脚本。** `scripts/audio/` 依次是 `separate.py`（分轨）、`extract.py`（扒谱、测特征）、`measure.py`（算出要存的数据）、`write.ts`（写库），更新 `requirements.txt`
  - [x] 重跑第五节的 6 首，不低于人声 286/291、伴奏旋律 427/446。结果 286/291、426/446：少的 1 个是 361 前奏里偏差正好卡在容差边上的音（0.146 秒变 0.222 秒），来自分轨文件的微小舍入，不是脚本写错；用试验时的音频能完全复现试验结果。速度和调 6 首都与谱一致
  - [x] 中断后重跑能接着做，一首出错不影响其他
  - [x] 6 首的结果经 `replace_song_audio` 写进本地 PGlite 再读回，逐项一致
  - [ ] `write.ts` 连真实数据库预览一次，要等第 5 步建好表
- [ ] **2. 验证归组。** 看贝斯是否归到 `bass_like`、重复段落里同一个音是否归到同一组。不可靠就取消分组：`part` 加一个 `accompaniment` 放全部伴奏音，四条分轨只存响度
- [ ] **3. 验证音高曲线。** 再试几首，定下放宽的秒数，确认没唱的地方不画线、滑音没被切掉
  - [ ] 352 却恨棠花在 61~74 秒、122~133 秒，曲线比 GAME 的音符高八度（6 首里差八度的时长占 2~11%，它最多），对谱看谁对
- [ ] **4. 改表与读取代码。** 写 migration，在 PGlite 里重放全部迁移
  - [ ] `service-acoustics.ts` 改读新视图，曲势由 `mix` 的响度现算，与旧算法的结果对得上
  - [ ] 清掉代码里对 `song_key_changes`、`energy_curve` 的引用
- [ ] **5. 站长审 migration，** 再走 PR 与 `db.yml` 上线
  - [ ] 删旧表前导出一份留在本机，里面有对着谱录的转调
  - [ ] 从改表到第 7 步写库之间，详情页的「声律」整节不显示，属正常
- [ ] **6. 跑全库，** 约 14 小时。先照 `requirements.txt` 建好正式环境，现在用的是临时环境。它不依赖第 5 步，可以先跑
  - [ ] 列出失败的、没有人声的、音数明显偏少或偏多的歌
- [ ] **7. 写库。** 先预览，站长同意后再写
  - [ ] 有谱的 41 首，速度和调与谱不符的列出来，由站长决定要不要写进更正表
  - [ ] 抽几首读回来，与本机结果一致
- [ ] **8. 文档。** 并入 `AUDIO.md`（表结构、更正的办法、转调；第六节「逐帧音高曲线、逐字的音高不入库」改为「入库，不公开」）和 `DATABASE.md`，删除本文

## 八、还没定的

| 问题 | 现在的打算 | 什么时候定 |
|---|---|---|
| 速度、调、音域写库后，详情页的「声律」会直接显示，2022 年以前的歌没核对过 | 以机器为主，全库一起写、一起显示，发现错的再更正 | 第 7 步看预览时 |
| 不可靠的歌怎么办 | 原始数据照存，页面不用 | 第 6 步看结果 |
| 公开哪些结果 | 未定；分轨音频倾向不公开 | 做页面时 |
| pYIN 要不要换成 SwiftF0 之类的模型 | 先用 pYIN，人声分轨留着，换了只需重算 | 第 3 步，或做页面时觉得不够好 |
