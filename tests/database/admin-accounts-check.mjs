// Migration 013 in PostgreSQL (PGlite). Auth and pgcrypto are simulated; no production/network.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
let checks = 0;
const uuid = n => `83000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ids = { admin: uuid(1), leader: uuid(2), musician: uuid(3), unconfirmed: uuid(4), pending: uuid(5) };

function equal(actual, expected, description) {
  assert.deepEqual(actual, expected, description);
  checks++;
}
async function rejected(sql, params, code) {
  let failure;
  try {
    await db.query(sql, params);
  } catch (cause) {
    failure = cause;
  }
  assert.ok(failure, `Operation must be rejected: ${sql}`);
  assert.equal(failure.code, code, failure.message);
  checks++;
}
async function as(actor, role = 'authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor ? ids[actor] : '']);
  await db.exec(`set role ${role}`);
}
async function asOwner(sql, params = []) {
  await db.exec('reset role');
  return (await db.query(sql, params)).rows;
}

try {
  await db.exec(await readFile(new URL('./auth-stub.sql', import.meta.url), 'utf8'));
  // Columns and tables of Supabase Auth that 013 touches, plus a fake crypt().
  await db.exec(`alter table auth.users add column encrypted_password text, add column created_at timestamptz default now(),
      add column updated_at timestamptz, add column last_sign_in_at timestamptz;
    create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id));
    create schema extensions;
    create function extensions.gen_salt(text, int) returns text language sql as $$ select '$2a$' || $2 || '$salt' $$;
    create function extensions.crypt(text, text) returns text language sql as $$ select $2 || ':' || md5($1) $$;
    create schema storage;
    create table storage.buckets(id text primary key, name text not null, public boolean not null default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text not null references storage.buckets(id),
      name text not null, owner_id text, unique(bucket_id,name));
    grant usage on schema storage to anon,authenticated;`);
  for (const migration of ['001_initial.sql', '004_profile_photos.sql', '013_admin_account_access.sql']) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${migration}`, import.meta.url), 'utf8'));
  }
  for (const [actor, role, approved, confirmed] of [
    ['admin', 'admin', true, true],
    ['leader', 'leader', true, true],
    ['musician', 'musician', true, true],
    ['unconfirmed', 'musician', true, false],
    ['pending', 'admin', false, true],
  ]) {
    await db.query(
      `insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,$2,$3,${confirmed ? 'now()' : 'null'})`,
      [ids[actor], `${actor}@private.invalid`, { name: actor }],
    );
    await db.query('update public.profiles set role=$1,approved=$2 where id=$3', [role, approved, ids[actor]]);
  }
  await asOwner('insert into auth.sessions(user_id) values($1),($1),($2)', [ids.unconfirmed, ids.musician]);

  // Only an approved admin sees the e-mails.
  for (const actor of ['leader', 'musician', 'pending']) {
    await as(actor);
    await rejected('select * from public.admin_list_accounts()', [], '42501');
    await rejected('select public.admin_confirm_email($1)', [ids.unconfirmed], '42501');
    await rejected('select public.admin_set_temporary_password($1,$2)', [ids.musician, 'Temporaria-123'], '42501');
  }
  await as(null, 'anon');
  await rejected('select * from public.admin_list_accounts()', [], '42501');
  await as('musician');
  await rejected('select email from auth.users', [], '42501');

  await as('admin');
  const accounts = (await db.query('select id,email,email_confirmed,must_change_password from public.admin_list_accounts()')).rows;
  equal(accounts.length, 5, 'admin lists every account');
  equal(
    accounts.find(row => row.id === ids.unconfirmed),
    { id: ids.unconfirmed, email: 'unconfirmed@private.invalid', email_confirmed: false, must_change_password: false },
    'unconfirmed e-mail is visible to the admin',
  );

  // Confirming an e-mail.
  await db.query('select public.admin_confirm_email($1)', [ids.unconfirmed]);
  equal(
    (await asOwner('select email_confirmed_at is not null ok from auth.users where id=$1', [ids.unconfirmed]))[0].ok,
    true,
    'confirmed',
  );
  await as('admin');
  await rejected('select public.admin_confirm_email($1)', [uuid(99)], 'P0002');

  // Temporary password: validation, own account, unknown account.
  await rejected('select public.admin_set_temporary_password($1,$2)', [ids.musician, 'curta'], '22023');
  await rejected('select public.admin_set_temporary_password($1,$2)', [ids.musician, ' espaço-na-ponta'], '22023');
  await rejected('select public.admin_set_temporary_password($1,$2)', [ids.musician, 'x'.repeat(73)], '22023');
  await rejected('select public.admin_set_temporary_password($1,$2)', [ids.admin, 'Temporaria-123'], '22023');
  await rejected('select public.admin_set_temporary_password($1,$2)', [uuid(99), 'Temporaria-123'], 'P0002');

  await asOwner('update auth.users set email_confirmed_at=null where id=$1', [ids.unconfirmed]);
  await as('admin');
  await db.query('select public.admin_set_temporary_password($1,$2)', [ids.unconfirmed, 'Temporaria-123']);
  const [user] = await asOwner('select encrypted_password, email_confirmed_at is not null confirmed from auth.users where id=$1', [
    ids.unconfirmed,
  ]);
  equal(user.encrypted_password.startsWith('$2a$10$salt:'), true, 'password stored with bcrypt salt');
  equal(user.confirmed, true, 'temporary password also confirms the e-mail');
  equal(
    (await asOwner('select user_id from auth.sessions order by user_id')).map(row => row.user_id),
    [ids.musician],
    'old sessions of that account are closed, others are kept',
  );
  equal(
    (await asOwner('select must_change_password from public.profiles where id=$1', [ids.unconfirmed]))[0].must_change_password,
    true,
    'member must choose a new password',
  );

  // The member clears only their own flag.
  await asOwner('update public.profiles set must_change_password=true where id=$1', [ids.musician]);
  await as('unconfirmed');
  await db.query('select public.clear_my_password_change()');
  equal(
    (
      await asOwner('select id, must_change_password from public.profiles where id in ($1,$2) order by id', [ids.musician, ids.unconfirmed])
    ).map(row => row.must_change_password),
    [true, false],
    'clear_my_password_change touches only the caller',
  );
  await as('musician');
  await rejected('update public.profiles set must_change_password=false where id=$1 returning id', [ids.musician], '42501');
  console.log(`admin-accounts-check: ${checks} checks passed`);
} finally {
  await db.close();
}
