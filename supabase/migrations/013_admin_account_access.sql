-- 013: admin help with logins.
-- Administrators can see which e-mail each account signs in with, confirm an
-- e-mail that never got confirmed and give someone a temporary password.
-- Whoever receives a temporary password must choose a new one at the next login.
-- Everything runs on the database with the caller's own session: no service key
-- leaves Supabase and nothing is sent by e-mail.

alter table public.profiles add column if not exists must_change_password boolean not null default false;

create or replace function public.admin_list_accounts()
returns table(id uuid, email text, email_confirmed boolean, created_at timestamptz, last_sign_in_at timestamptz, must_change_password boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.approved and p.role = 'admin') then
    raise exception 'Somente administradores aprovados podem ver os e-mails de acesso.' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, u.email_confirmed_at is not null, u.created_at, u.last_sign_in_at, p.must_change_password
  from auth.users u join public.profiles p on p.id = u.id
  order by u.email;
end;
$$;

create or replace function public.admin_confirm_email(p_user_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.approved and p.role = 'admin') then
    raise exception 'Somente administradores aprovados podem confirmar e-mails.' using errcode = '42501';
  end if;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = p_user_id;
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.admin_set_temporary_password(p_user_id uuid, p_password text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.approved and p.role = 'admin') then
    raise exception 'Somente administradores aprovados podem definir senhas temporárias.' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Para trocar a sua própria senha, use Meu perfil › Ajustes.' using errcode = '22023';
  end if;
  if p_password is null or char_length(p_password) < 8 or octet_length(p_password) > 72 or p_password ~ '^[[:space:]]|[[:space:]]$' then
    raise exception 'A senha temporária precisa ter entre 8 e 72 caracteres, sem espaços nas pontas.' using errcode = '22023';
  end if;
  -- Same bcrypt format Supabase Auth uses. The e-mail is confirmed too, so the
  -- person can sign in right away even if the confirmation e-mail never arrived.
  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = p_user_id;
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  -- Devices still signed in with the old password are signed out.
  delete from auth.sessions where user_id = p_user_id;
  update public.profiles set must_change_password = true where id = p_user_id;
end;
$$;

-- Called by the member right after choosing a new password.
create or replace function public.clear_my_password_change()
returns void
language sql security definer set search_path = '' as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

revoke all on function public.admin_list_accounts() from public, anon, authenticated;
revoke all on function public.admin_confirm_email(uuid) from public, anon, authenticated;
revoke all on function public.admin_set_temporary_password(uuid, text) from public, anon, authenticated;
revoke all on function public.clear_my_password_change() from public, anon, authenticated;
grant execute on function public.admin_list_accounts() to authenticated;
grant execute on function public.admin_confirm_email(uuid) to authenticated;
grant execute on function public.admin_set_temporary_password(uuid, text) to authenticated;
grant execute on function public.clear_my_password_change() to authenticated;
