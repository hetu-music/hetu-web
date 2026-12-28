-- Key changes within a song (see docs/AUDIO.md).
--
-- song_audio_analysis.key_do / key_mode now mean the key the song opens in, as at the head of a
-- score. Each later change is one row here, so songs that stay in one key have no rows.
--
-- Nothing reads these tables yet, so authenticated gets no grants, same as song_audio_analysis.

create table public.song_key_changes (
  -- Points at the analysis row, not at songs: a change means nothing without the opening key
  song_id bigint not null references public.song_audio_analysis (song_id) on delete cascade,
  start_at numeric(8, 3) not null check (start_at > 0),
  key_do text not null
    check (key_do in ('C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B')),
  key_mode text check (key_mode in ('major', 'minor')),
  created_at timestamptz not null default now(),
  primary key (song_id, start_at)
);

comment on table public.song_key_changes is
  '中途转调，一次一行；开头的调在 song_audio_analysis。没有行表示没有记录到转调，不等于确认不转调';
comment on column public.song_key_changes.start_at is '从第几秒起换成这个调，到下一次转调或曲终为止';
comment on column public.song_key_changes.key_do is '换成的调，简谱「1=」的音名';
comment on column public.song_key_changes.key_mode is '旋律以 1 为家是 major，以 6 为家是 minor；说不准（如只在间奏里）留空';

comment on table public.song_audio_analysis is
  '机器从音频测得的声律数据，挂在歌上，不随发布。测不准的列留空，人工更正直接改这里的值';
comment on column public.song_audio_analysis.key_do is
  '开头的调，简谱「1=」的音名；中途转调的见 song_key_changes';

alter table public.song_key_changes enable row level security;

grant all on public.song_key_changes to service_role;

create view public.published_song_key_changes with (security_invoker = true) as
select k.song_id, k.start_at, k.key_do, k.key_mode
from public.songs s
join public.song_key_changes k on k.song_id = s.id
where s.live_version_id is not null;

comment on view public.published_song_key_changes is '在线的歌的中途转调';

grant select on public.published_song_key_changes to service_role;
