# bot 接口

给 agent 用的写入接口：一首歌一个请求，写在草稿上，人审核、发布后才上线。改 `/api/bot/*` 或放开新的内容前先读本文件。

目前**只开放乐谱**。

## 用法

两个操作在同一个地址，都要带 `Authorization: Bearer <BOT_API_KEY>`。

### 查缺什么：`GET /api/bot/songs?missing=score`

返回 `{ "songs": [{ id, title, artist, lyricist, composer, album, date, length, nelink, qmlink, kugolink }] }`，草稿与线上都没有乐谱的歌才列出来。

### 提交一首歌：`POST /api/bot/songs`

```bash
curl -X POST https://hetu-music.com/api/bot/songs \
  -H "Authorization: Bearer $BOT_API_KEY" \
  -F 'data={"song_id":123};type=application/json' \
  -F 'score=@score.png;type=image/png'
```

- `data` 是 JSON，图片单独作为附件。内容长时用 `-F 'data=@song.json;type=application/json'`。
- 乐谱只收 PNG，一首歌一张，多页先拼成长图。上限 20MB、单边 30000 像素、共 1 亿像素。
- 没开放或写错名字的内容一律报错，不会忽略。

成功返回 `{ "song_id": 123, "results": { "score": "written" } }`；失败返回 `{ "error": "原因" }`：

| 状态码 | 意思 | agent 该怎么做 |
|---|---|---|
| 400、411、413 | 内容有误、缺少长度、太大 | 改了再发 |
| 401 | 密钥不对 | 停下，告诉人 |
| 404 | 没有这首歌 | 跳过 |
| 409 | 已有乐谱，或图床上有另一张 | 跳过，告诉人 |
| 500、503 | 服务器出错、资料刚被改动 | 稍后原样重发，仍失败就停下 |

原样重发是安全的。**发送成功后没收到响应**时重发会得到 409，说明上一次已经写入。

## 安全

- **密钥只认 `/api/bot/*`。** agent 拿不到 bot 账号的密码与 JWT，进不了 `/api/admin/*`。
- **以 bot 账号的身份写库。** 服务端登录 bot 账号，用它的 JWT 写，RLS、审计日志、「不能发布」照常生效。账号角色必须正好是 `bot`，配成 admin 或 super 会拒绝工作。
- **不覆盖。** 图片地址固定、不随版本，换图会绕过审核直接改线上，所以已有乐谱一律拒绝，要换由人在后台换。图床上有图而没标记的，只有与这次提交的一模一样才放行（上次传完图、没来得及标记）。
- **图床只认服务器的 IP**，图片必须经本接口中转。接口只收文件，不收图片网址，免得被用来探测内网。
- 图片按 PNG 的结构逐块检查，拦下改名的文件、没下载完的、末尾夹带数据的。
- 图传上去就有公开地址（页面上没有链接），审核前并非保密。

## 配置

| 环境变量 | 内容 |
|---|---|
| `BOT_API_KEY` | `openssl rand -hex 32` 生成，少于 32 个字符拒绝所有请求；泄漏了就换掉并重启 |
| `BOT_EMAIL`、`BOT_PASSWORD` | 角色为 bot 的账号 |

只配在服务器上，不加 `NEXT_PUBLIC_` 前缀，不进 git。agent 那边只给 `BOT_API_KEY`。

## 放开新的内容

1. 文字加进 `route.ts` 的 `DataSchema`，图片加进 `PARTS`，写入函数放 `service-bot.ts`，结果加进 `results`。
2. 先把整个请求校验完再写第一项，重发要得到同样的结果。
3. 随发布的写在草稿上；保存即生效的（链接、封面图）先想清楚能不能绕过审核。
4. `missing` 加上对应的取值，更新本文件。
