-- Machine-made song data, redesigned (see docs/AUDIO.md).
--
-- 1. song_audio_analysis: conclusions (tempo, keys, vocal range), one row per song.
-- 2. song_audio_parts: raw notes and curves, one row per part. For server code only.
-- 3. song_audio_corrections: the few values fixed by hand. The analysis script never writes here.
--
-- The old song_audio_analysis and song_key_changes held 41 songs of test data and are dropped
-- without copying anything. No code on main reads them.

drop view public.published_song_key_changes;
drop view public.published_song_audio_analysis;
drop table public.song_key_changes;
drop table public.song_audio_analysis;

-- Machine results, replaced as a whole on every run
create table public.song_audio_analysis (
  song_id bigint primary key references public.songs (id) on delete cascade,
  bpm numeric(5, 2) check (bpm between 30 and 300),
  -- One element per key segment. All three are null when the key is unclear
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
    check (part in ('mix', 'vocal', 'accompaniment', 'drums', 'bass_like', 'guitar_like', 'piano_like', 'other')),
  loudness smallint[] not null,
  pitch_curve smallint[],
  -- Notes as parallel arrays: songs are always read whole, and one row per note takes 8 times the space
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
  check ((part in ('vocal', 'accompaniment', 'drums')) = (start_ms is not null)),
  check ((part = 'accompaniment') = (confirmed is not null)),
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
  '声部，不是乐器名。mix 是整首混音；accompaniment 是全部伴奏音，不含鼓。其余四条是伴奏的分轨，只有响度：_like 是分轨模型觉得像贝斯、吉他、钢琴的声音，琵琶常在 guitar_like；other 是都不像的，如笛、二胡、弦乐。不能拿来当乐器写，见 docs/AUDIO.md';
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

-- Only the script on the owner's machine writes, and only server code reads, both as service_role
revoke all on function public.replace_song_audio(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.replace_song_audio(jsonb, jsonb) to service_role;
grant all on public.song_audio_analysis, public.song_audio_parts, public.song_audio_corrections to service_role;
grant select on public.published_song_audio_analysis, public.published_song_audio_parts to service_role;
