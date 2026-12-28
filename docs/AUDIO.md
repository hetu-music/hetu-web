# 声律勘鉴：音频测量与配器、唱法标注

从音频得来的数据：速度、调、音域、曲势，以及配器和唱法。改动这些数据、乐器词表或唱法枚举之前读这份文档。

**状态：表已上线，测量脚本在 `scripts/audio/`，已写入 41 首与简谱核对过的歌。全库还没跑，后台与页面都还没做。** `/lab/analysis` 是单曲分析页的样品，数据写死，内容比这里的表细得多，与本文的表没有关系。

## 一、两类数据

| | 机器测量 | 人工标注 |
|---|---|---|
| 内容 | 速度、调、人声音域、曲势曲线 | 配器、唱法 |
| 表 | `song_audio_analysis` | `song_instruments`、`song_vocal_traits`（乐器选自 `instruments`） |
| 挂在哪 | 歌 `songs`，写入即生效 | 版本 `song_versions`，随歌发布 |
| 谁来写 | 本机的离线脚本，更正由人直接改库 | 人听了再标 |
| 审计 | 不记 | 记 |

分开的原因：脚本改进后要全库重跑，重跑不能动人标的东西；人标的要跟整首歌一起审核上线，不能写进去就公开。

测量挂在 `songs` 上，不挂在 `song_audio` 上：后者是 Navidrome 的播放文件，换文件、重传都不该牵动测量结果。

## 二、机器测量 `song_audio_analysis`

一首歌一行。**测不准就留空，不猜**：空是「没测出来」，页面上不显示，不要当成 0 或默认值。

| 列 | 含义 | 留空的情况 |
|---|---|---|
| `bpm` | 每分钟拍数，30~300 | 自由节奏、没有稳定的拍 |
| `key_do` | 简谱「1=」的音名 | 调性不明 |
| `key_mode` | 旋律以 1 为家是 `major`，以 6 为家是 `minor` | 两边都说得通；`key_do` 为空时必须空 |
| `vocal_low_midi`、`vocal_median_midi`、`vocal_high_midi` | 河图本人唱到的最低、居中、最高的音，MIDI 音号（60 = C4）。三列同空或同有 | 对唱、合唱等分不出是谁唱的；没有人声 |
| `vocal_low_at`、`vocal_high_at` | 最低音、最高音出现的秒数 | 可以单独留空 |
| `energy_curve` | 曲势：全曲等分后每段的强弱，0~100，至多 240 点 | — |
| `analyzer_version`、`analyzed_at` | 哪版脚本、何时测的 | 必填 |

口径：

- **音名统一写成** `C Db D Eb E F F# G Ab A Bb B`。谱上写 1=♭E 的存 `Eb`，写 1=♯C 的存 `Db`。
- **速度、调记全曲的主要值。** 中途变速、转调的，记占时间最长的段落。每段各记一个值要等段落表（见第八节）。
- **速度容易差一倍**：同一首歌数成 73 或 146 都说得通，以简谱的记法为准，没有简谱的取听感上点头的那个速度。
- **曲势是相对值**，只在一首歌里比强弱，不能拿来比较两首歌谁更响。现在的脚本等分 200 段，最响的一段为 100，比它低 30 dB 及以上为 0。

## 三、乐器词表 `instruments`

标注只能从词表里选，同一件乐器只有一个名字（「笛子」「竹笛」都标竹笛）。词表不分版本，缺了就加；用过的乐器删不掉。

| 类别 | 乐器 |
|---|---|
| 民乐 | 竹笛、洞箫、二胡、古筝、古琴、琵琶、中阮、唢呐、马头琴 |
| 西洋 | 钢琴、小提琴、大提琴、弦乐组 |
| 现代 | 木吉他、电吉他、贝斯、合成器 |
| 打击 | 架子鼓、戏鼓 |

每件听起来什么样，写在表的 `description` 里。容易混的几组：

- **弦乐组 / 小提琴、大提琴**：成片铺底的是弦乐组，单独一把拉旋律的才标后两者。
- **竹笛 / 洞箫**：竹笛亮而脆，洞箫低而柔，气息声重。
- **古筝 / 琵琶 / 木吉他**：古筝常有成串的刮奏，琵琶颗粒分明、常用轮指，木吉他多作分解和弦或扫弦。
- **架子鼓 / 戏鼓**：打着持续节拍的是架子鼓（含电子鼓），戏曲式的点缀是戏鼓。

词表说的是**听上去是什么乐器**。采样音源奏出的二胡也标二胡，不追究是不是真人演奏。

## 四、配器 `song_instruments`

一首歌一件乐器一行。

- `role`：奏过旋律的（前奏、间奏、与人声对答）标 `lead`，只作伴奏的标 `accompaniment`。
- `highlight_at`：最值得听的一处，秒，可空。
- `note`：1~200 字，可空。写听到了什么，不写「很好听」这类评价。

**听不准的不标。** 拿不定是古筝还是木吉他，就先空着。没标不等于没有：统计「哪些歌用了二胡」时，只能说「已标注的歌里」。

## 五、唱法 `song_vocal_traits`

一首歌一种唱法一行。只标有特点、值得说的，不是出现过一次就标。

| 唱法 | 怎么判断 |
|---|---|
| 戏腔 | 用戏曲的发声与咬字来唱，声音尖细或字头拖长 |
| 念白 | 说出来的，没有旋律 |
| 清唱 | 伴奏停下，只剩人声 |
| 吟唱 | 有旋律没有实词，如「啊」「呜」 |
| 气声 | 带着明显的呼吸声，轻而近 |
| 转音 | 一个字连唱好几个音，且成为这首歌的特点 |
| 假声 | 高音处换成轻而虚的声音 |
| 和声 | 主旋律之外还有别的声部同时唱 |
| 对唱 | 两人或多人轮流唱 |

童声、戏曲采样说的是声音从哪里来，不是唱法，不收；要记就写在相关一行的 `note` 里。增减唱法要改表上的 check，走 migration。

## 六、版权边界与回填

**只存不可逆的元数据。** 不存音频，不存能还原音频或旋律的数据：高精度频谱、逐帧音高曲线、逐字的音高都不入库。原始分析结果留在本机并备份。

**音频只在本机分析。** 要上传到云端模型的，每首都须先经站长同意。

### 规矩

1. **先核对，再铺开。** 用既有音频又有简谱的歌（约 94 首）比对，准确率写进本节，够准才跑全库。简谱是图片，只用来核对，不导入。
2. **按 `song_id` 写入**，用 service role。一列测不准就写空，不要猜。
3. **人工更正直接改库里的值。** 脚本默认只写库里还没有的歌，不碰已有的行；要用新结果覆盖，得用 `--ids` 点名，点名前看预览，别把更正过的值冲掉。更正不进仓库。
4. **配器、唱法不由脚本批量写入。** 写它们要先开草稿，批量写会给几百首歌都开出草稿，没校过的内容也可能随下次发布上线。

### 怎么跑

第一次先装环境，需要 Python 3.13 和 ffmpeg。环境放在仓库外，免得里面的文件被 lint 扫到：

```powershell
py -3.13 -m venv $HOME\.venvs\hetu-audio
& $HOME\.venvs\hetu-audio\Scripts\Activate.ps1
pip install -r scripts/audio/requirements.txt
```

再下载两个模型到 `samples/.models/`（不进仓库，共约 660 MB）：

| 模型 | 用途 | 来源与授权 |
|---|---|---|
| BS-RoFormer HyperACE v2 | 分离人声 | Hugging Face `pcunwa/BS-Roformer-HyperACE`，作者没写授权，所以模型代码也不收进仓库 |
| GAME 1.0 large | 把人声听成一个个音 | GitHub `openvpi/GAME`，代码 MIT；第三方项目注明权重限非商业使用 |

```powershell
$m = "samples/.models"
New-Item -ItemType Directory -Force "$m/hyperace/models/bs_roformer"
$h = "https://huggingface.co/pcunwa/BS-Roformer-HyperACE/resolve/5a4c1e4f62c6085fd794e614869d56d28082c8cb/v2_voc"
curl.exe -L "$h/bs_roformer_voc_hyperacev2.ckpt" -o "$m/hyperace/voc.ckpt"
curl.exe -L "$h/bs_roformer.py" -o "$m/hyperace/bs_roformer.py"
curl.exe -L "$h/config.yaml" -o "$m/hyperace/config.yaml"
curl.exe -L "https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/9c14e0b195cdea118413c89ee6d6a40253a870f9/models/bs_roformer/attend.py" -o "$m/hyperace/models/bs_roformer/attend.py"
git clone https://github.com/openvpi/GAME "$m/GAME"
git -C "$m/GAME" checkout 69ba01ded0ddda5495e51ba373685f1be1a67ea2
curl.exe -L "https://github.com/openvpi/GAME/releases/download/v1.0.0/GAME-1.0-large.zip" -o "$m/game.zip"
Expand-Archive "$m/game.zip" $m
Remove-Item "$m/game.zip"
```

音频放在 `samples/`（不进仓库），然后依次跑：

| 步骤 | 命令 | 做什么 |
|---|---|---|
| 1 | `pnpm audio:songs` | 把线上的歌与音频文件配对，配不准的列出来，不猜 |
| 2 | `python scripts/audio/extract.py` | 分离人声与伴奏，听出人声的每个音，取特征。RTX 3070 上每首约 1 分钟，中断后重跑会接着做 |
| 3 | `python scripts/audio/measure.py` | 由特征算出结果，几秒钟 |
| 4 | `pnpm audio:write` | 预览要改哪些行，确认后加 `--apply` 写库。默认只写新歌，`--ids 363,338` 只写这几首并覆盖已有的 |

中间结果都在 `samples/.analysis/`。改了计算方法只需重跑 3、4；会影响结果的改动要把 `measure.py` 的 `VERSION` 加一，并重新核对准确率。

### 准确率（版本 3，2026-12-29）

与简谱核对 41 首，都是 2022 年以后的歌，更早的还没测：

| 项目 | 结果 |
|---|---|
| 速度 | 39 首一致；2 首错，1 首差一倍，1 首是 6/8 拍，数错了拍子 |
| 调 | 不转调的 37 首全对；转调的 4 首，2 首测出最长的一段，2 首没把握而留空 |
| 大小调 | 37 首对，1 首错，1 首没测出；另 2 首随调留空 |
| 音域 | 独唱 36 首，33 首一致，3 首不对，**比其他几项更容易错**。筛选门槛就是用这 36 首调的，换成别的歌可能没这么准。对唱、合唱不测 |

库里这 41 首是版本 2 测的，与谱不符的已按谱更正，不必重写。版本 3 只放宽了音域的筛选：版本 2 要求一个音出现两次，或者又长又响，会漏掉只轻轻唱到一次的最低音，36 首里只对 30 首。

## 七、读取

公开端只读视图：`published_song_audio_analysis`、`published_song_instruments`、`published_song_vocal_traits`。

它们和其他 `published_song_*` 一样，只管是否在线，不排除有争议的歌。筛选、统计这类以曲库为整体的，再与 `catalog` 取交集。

现在只有 service role 能读写这些表。做后台时再给 `authenticated` 授权并写 RLS 策略。

## 八、以后再做

| 内容 | 什么时候做 |
|---|---|
| 段落表（主歌、副歌的起止，每段的调与速度） | 做单曲分析页时。人会改它，要挂在版本上，不放进 `song_audio_analysis` |
| 乐器进出的时间段 | 做单曲分析页时，在现有配器之外新增 |
| 简谱、和弦的结构化数据 | 要做旋律搜索、逐句显示乐谱时。只给人看，现有的简谱图片就够 |
| 听感相似的歌 | 先在本机试出效果，确认推荐得准再建表 |
| 听感明暗、扬抑 | 暂不做：准确度没验证，又与人工标的基调重复 |
