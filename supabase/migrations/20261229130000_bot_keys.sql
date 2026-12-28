-- bot 接口的密钥（见 docs/BOT.md）
--
-- 每个 bot 账号至多一把，由超级管理员在后台「用户」里生成、更换、吊销。
-- 只存 SHA-256，明文只在生成时返回一次。密钥是 256 位随机数，不需要加盐或慢哈希。
--
-- authenticated 读不到这张表：状态由服务端用 service role 读，写只经下面两个函数。

create table public.bot_keys (
  user_id uuid primary key references public.users (id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete set null,
  last_used_at timestamptz
);

comment on table public.bot_keys is 'bot 接口的密钥，每个 bot 账号至多一把。只存哈希；写只经 set_bot_key、revoke_bot_key';
comment on column public.bot_keys.last_used_at is '最近一次用这把密钥调接口的时间；空 = 还没用过';

alter table public.bot_keys enable row level security;
grant select, update on public.bot_keys to service_role;

-- 生成或更换。更换是删掉旧行再建：旧密钥立即失效，created_at、last_used_at 从头算
create function public.set_bot_key(p_user_id uuid, p_key_hash text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  target_role text;
  replaced boolean;
begin
  perform public.assert_role(array['super']);

  select role into target_role from public.users where id = p_user_id for update;
  if not found then
    raise exception '用户不存在' using errcode = 'P0002';
  end if;
  if target_role <> 'bot' then
    raise exception '只能给机器人账号生成密钥' using errcode = 'P0001';
  end if;

  delete from public.bot_keys where user_id = p_user_id;
  replaced := found;
  insert into public.bot_keys (user_id, key_hash, created_by)
  values (p_user_id, p_key_hash, auth.uid());

  -- 不用 record_audit_log：它会把哈希也写进日志
  insert into public.audit_logs (table_name, action_type, user_id, new_data)
  values ('bot_keys', case when replaced then 'UPDATE' else 'INSERT' end, auth.uid(),
          jsonb_build_object('user_id', p_user_id));
end;
$$;

create function public.revoke_bot_key(p_user_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform public.assert_role(array['super']);

  delete from public.bot_keys where user_id = p_user_id;
  if not found then
    raise exception '这个账号没有密钥' using errcode = 'P0002';
  end if;

  insert into public.audit_logs (table_name, action_type, user_id, old_data)
  values ('bot_keys', 'DELETE', auth.uid(), jsonb_build_object('user_id', p_user_id));
end;
$$;

revoke all on function public.set_bot_key(uuid, text) from public, anon;
revoke all on function public.revoke_bot_key(uuid) from public, anon;
grant execute on function public.set_bot_key(uuid, text) to authenticated;
grant execute on function public.revoke_bot_key(uuid) to authenticated;
