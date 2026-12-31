# 全曲扒谱：设计方案

把曲库里每首歌的人声、伴奏扒成音符和曲线，存进数据库，由服务器算好结果再给页面。本文是动手前的设计，供实施和检查时对照；做完后把定下来的内容并入 `AUDIO.md`、`DATABASE.md`，本文删除。

**状态（2026-12-29）：方法已在 7 首歌上试过，正式脚本和表都还没写。** 标「待验证」的是还没有数据支持的设计。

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
| 8. 测量 | 速度、调、音域、曲势沿用 `measure.py`；另算整体与各分轨的响度，每 0.1 秒一点 |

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

RTX 3070 上每首约 2 分 10 秒，全库约 12 小时，可以中断续跑。分轨与扒谱先后跑，不同时占显存。

每首歌的分轨（FLAC）和中间结果留在 `samples/.analysis/`，全库约 30 GB。改动第 3~8 步都不用重新分轨。

## 三、数据库

原始数据与结论分开：

```
songs ─┬─ song_audio_analysis  结论：速度、调、音域，含人工更正（现有，不改结构）
       ├─ song_audio_notes     原始：音符（新）
       └─ song_audio_curves    原始：曲线（新）
```

### `song_audio_notes`：一首歌的一个声部一行

| 列 | 含义 |
|---|---|
| `song_id`、`part` | 主键。`part` 为 `vocal`、`bass_like`、`guitar_like`、`piano_like`、`other`、`drums` |
| `start_ms`、`duration_ms` | 每个音的起点与长度，毫秒，按起点排序 |
| `pitch` | 音高，百分之一半音，6000 = C4。鼓存 General MIDI 鼓件编号 |
| `strength` | 伴奏与鼓是力度 1~127；人声是响度，dB（负数）。只能在同一声部里比 |
| `confirmed` | 第二遍是否也扒到。人声和鼓没有第二遍，整列为空 |
| `analyzer_version`、`analyzed_at`、`created_at` | 同 `song_audio_analysis` |

### `song_audio_curves`：一首歌的一种曲线一行

| 列 | 含义 |
|---|---|
| `song_id`、`kind` | 主键。`kind` 为 `vocal_pitch`、`loudness`（整首）、`loudness_` 后接上表的任一 `part`，如 `loudness_guitar_like` |
| `step_ms` | 相邻两点的间隔：音高 10，响度 100 |
| `points` | 音高同上表的单位，没唱的地方为空；响度是十分之一 dB，0 为满刻度，最低 −1200，不能有空 |
| `analyzer_version`、`analyzed_at`、`created_at` | 同上 |

### 约定

- **`_like` 是「听着像」，不是乐器名。** 分轨模型只会分贝斯、吉他、钢琴、其他，别的乐器会落进听着最像的一条：琵琶常在 `guitar_like`，笛、二胡、弦乐在 `other`。所以不照模型的叫法存成 `guitar`，免得日后当成真的吉他。页面不能拿它当乐器写，乐器名见第六节。同样的话写进列注释，跟着表走。
- **没有就没有行：** 纯音乐没有 `vocal`，没有鼓的歌没有 `drums`。不存空数组。
- **不给人改。** 脚本随时整首覆盖：同一首歌先删后写，免得留下旧版本的声部。要更正结论，改 `song_audio_analysis`。
- **权限：** 开 RLS，不建策略，只授权 `service_role`。照约定各配一个 `published_` 视图，只含在线的歌，同样只有 `service_role` 能读。
- **不审计，** 理由同 `song_audio_analysis`。
- **原始数据不出服务器。** 接口和页面只能返回算好的结果。

### 为什么一个声部一行

页面总是整首读。用 6 首歌实测，每首伴奏加鼓平均约 3700 个音：数组存法全库约 12 MB，一个音一行约 94 MB。代价是不能直接用 SQL 按音查歌。

### 建表草稿

已在本地 PGlite 建成：正常数据能写入，长度不一、含空值、声部不在名单等 13 种坏数据都被拒绝，删歌时级联删除。按这个结构估算，全库约 42 MB。

```sql
create table public.song_audio_notes (
  song_id bigint not null references public.songs (id) on delete cascade,
  part text not null
    check (part in ('vocal', 'bass_like', 'guitar_like', 'piano_like', 'other', 'drums')),
  start_ms integer[] not null,
  duration_ms integer[] not null,
  pitch smallint[] not null,
  strength smallint[] not null,
  confirmed boolean[],
  analyzer_version text not null check (analyzer_version = btrim(analyzer_version) and analyzer_version <> ''),
  analyzed_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (song_id, part),
  check (array_ndims(start_ms) = 1 and cardinality(start_ms) > 0),
  check (cardinality(duration_ms) = cardinality(start_ms)
    and cardinality(pitch) = cardinality(start_ms)
    and cardinality(strength) = cardinality(start_ms)),
  check (array_position(start_ms, null) is null and array_position(duration_ms, null) is null
    and array_position(pitch, null) is null and array_position(strength, null) is null),
  check (0 <= all (start_ms) and 0 < all (duration_ms)),
  check (0 <= all (pitch) and 12700 >= all (pitch)),
  check ((part in ('vocal', 'drums')) = (confirmed is null)),
  check (confirmed is null or (cardinality(confirmed) = cardinality(start_ms)
    and array_position(confirmed, null) is null))
);

create table public.song_audio_curves (
  song_id bigint not null references public.songs (id) on delete cascade,
  kind text not null
    check (kind in ('vocal_pitch', 'loudness', 'loudness_vocal', 'loudness_bass_like',
      'loudness_guitar_like', 'loudness_piano_like', 'loudness_other', 'loudness_drums')),
  step_ms smallint not null check (step_ms > 0),
  points smallint[] not null check (array_ndims(points) = 1 and cardinality(points) > 0),
  analyzer_version text not null check (analyzer_version = btrim(analyzer_version) and analyzer_version <> ''),
  analyzed_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (song_id, kind),
  check (case when kind = 'vocal_pitch'
    then 0 <= all (array_remove(points, null)) and 12700 >= all (array_remove(points, null))
    else array_position(points, null) is null and -1200 <= all (points) and 0 >= all (points) end)
);

comment on column public.song_audio_notes.part is
  '声部，不是乐器名。_like 是分轨模型觉得像贝斯、吉他、钢琴的声音，琵琶常在 guitar_like；other 是都不像的，如笛、二胡、弦乐。不能拿来当乐器写，见 docs/AUDIO.md';
comment on column public.song_audio_curves.kind is
  'loudness 是整首，loudness_* 的后缀同 song_audio_notes.part，也不是乐器名';
```

## 四、服务器算什么

| 结果 | 从哪来 |
|---|---|
| 速度、调、转调 | 读 `song_audio_analysis`、`song_key_changes`。算法依赖 librosa，又有人工更正，不在服务器重算 |
| 音域 | 读 `song_audio_analysis`，有几首是人工更正过的 |
| 曲势 `energy_curve` | 现在照旧。它能由 `loudness` 算出，等全库写完、页面改用后删掉这一列 |
| 逐句旋律、声部进出、段落强弱等 | 由两张新表现算，沿用现有页面缓存 |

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

- [ ] **1. 脚本。** 扩充 `scripts/audio/` 的 `extract.py`、`measure.py`、`write.ts`，更新 `requirements.txt`
  - [ ] 重跑第五节的 6 首，不低于人声 286/291、伴奏旋律 427/446
  - [ ] 中断后重跑能接着做，一首出错不影响其他
- [ ] **2. 验证归组。** 看贝斯是否归到 `bass_like`、重复段落里同一个音是否归到同一组。不可靠就取消分组：`part` 改为 `vocal`、`accompaniment`、`drums`，各分轨的响度照存
- [ ] **3. 验证音高曲线。** 再试几首，定下放宽的秒数，确认没唱的地方不画线、滑音没被切掉
- [ ] **4. 改表文件。** 写 migration，在 PGlite 里重放全部迁移
- [ ] **5. 站长审表结构，** 再走 PR 与 `db.yml` 上线
- [ ] **6. 跑全库，** 约 12 小时。它不依赖第 5 步，可以先跑
  - [ ] 列出失败的、没有人声的、音数明显偏少或偏多的歌
- [ ] **7. 写库。** 先预览，站长同意后再写
  - [ ] 预览里 41 首已有的 `song_audio_analysis` 一行都不变
  - [ ] 抽几首读回来，与本机结果一致
- [ ] **8. 文档。** 并入 `AUDIO.md`（第六节「逐帧音高曲线、逐字的音高不入库」改为「入库，不公开」）和 `DATABASE.md`，删除本文

## 八、还没定的

| 问题 | 现在的打算 | 什么时候定 |
|---|---|---|
| 新测的速度、调、音域要不要一起写库 | `song_audio_analysis` 写入后，歌曲详情页的「声律」会直接显示出来，而 2022 年以前的歌没核对过。先只写两张新表 | 第 7 步前 |
| 不可靠的歌怎么办 | 原始数据照存，页面不用 | 第 6 步看结果 |
| 公开哪些结果 | 未定；分轨音频倾向不公开 | 做页面时 |
| pYIN 要不要换成 SwiftF0 之类的模型 | 先用 pYIN，人声分轨留着，换了只需重算 | 第 3 步，或做页面时觉得不够好 |
