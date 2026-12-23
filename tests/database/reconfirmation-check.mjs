// Migration 014 in PostgreSQL (PGlite). Auth is simulated; no production/network.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
let checks = 0;
const uuid = n => `82000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const ids = {
  admin: uuid(1),
  leader: uuid(2),
  musician: uuid(3),
  other: uuid(4),
  pending: uuid(5),
  person: uuid(11),
  otherPerson: uuid(12),
  thirdPerson: uuid(13),
  service: uuid(15),
  pastService: uuid(16),
  a1: uuid(21),
  a2: uuid(22),
  a3: uuid(23),
  a4: uuid(24),
  past: uuid(25),
  song: uuid(31),
  otherSong: uuid(32),
};
const service = {
  id: ids.service,
  date: '2099-02-28',
  time: '19:30',
  type: 'Santa Ceia',
  notes: '',
  isEvent: false,
  assignments: [
    { id: ids.a1, personId: ids.person, function: 'Voz' },
    { id: ids.a2, personId: ids.otherPerson, function: 'Voz' },
  ],
  repertoire: [],
};
const endpoint = n => `https://push.example.invalid/device-${n}`;
const key = 'B'.repeat(87);

function equal(actual, expected, description) {
  assert.deepEqual(actual, expected, description);
  checks++;
}
async function denied(sql, params = [], code = '42501') {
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
const claim = async id =>
  (await db.query('select person_name,rescheduled from public.claim_assignment_notifications($1) order by person_name', [id])).rows;

try {
  await db.exec(await readFile(new URL('./auth-stub.sql', import.meta.url), 'utf8'));
  await db.exec(`create schema storage;
    create table storage.buckets(id text primary key, name text not null, public boolean not null default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text not null references storage.buckets(id),
      name text not null, owner_id text, unique(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;`);
  for (const migration of [
    '001_initial.sql',
    '002_public_consultation.sql',
    '003_custom_service_types.sql',
    '004_profile_photos.sql',
    '005_linked_profile_photos.sql',
    '006_calendar_videos_private_access.sql',
    '007_archive_team_people.sql',
    '008_presence_and_unavailability.sql',
  ]) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${migration}`, import.meta.url), 'utf8'));
  }
  for (const [actor, role, approved] of [
    ['admin', 'admin', true],
    ['leader', 'leader', true],
    ['musician', 'musician', true],
    ['other', 'musician', true],
    ['pending', 'musician', false],
  ]) {
    await db.query('insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,$2,$3,now())', [
      ids[actor],
      `${actor}@private.invalid`,
      { name: actor },
    ]);
    await db.query('update public.profiles set role=$1,approved=$2 where id=$3', [role, approved, ids[actor]]);
  }
  await as('admin');
  await db.query('insert into public.people(id,name,email,functions) values($1,$2,$3,$4),($5,$6,$7,$8),($9,$10,$11,$12)', [
    ids.person,
    'Ana',
    '',
    ['Voz', 'Teclado'],
    ids.otherPerson,
    'Bruno',
    'bruno@private.invalid',
    ['Voz'],
    ids.thirdPerson,
    'Carla',
    '',
    ['Bateria'],
  ]);
  await db.query('select public.update_profile($1)', [
    { id: ids.musician, name: 'musician', role: 'musician', approved: true, personId: ids.person },
  ]);
  await db.query('select public.save_service($1)', [service]);
  await db.query('select public.save_service($1)', [
    {
      ...service,
      id: ids.pastService,
      date: '2020-01-05',
      assignments: [{ id: ids.past, personId: ids.thirdPerson, function: 'Bateria' }],
    },
  ]);
  await db.exec('reset role');
  await db.exec(await readFile(new URL('../../supabase/migrations/009_assignment_notifications.sql', import.meta.url), 'utf8'));
  await as('admin');
  await db.query('select public.respond_assignment($1,$2)', [ids.a1, 'confirmed']);
  await db.query('select public.respond_assignment($1,$2,$3)', [ids.a2, 'declined', 'Viagem']);
  await db.query('select public.respond_assignment($1,$2)', [ids.past, 'confirmed']);
  await db.exec('reset role');
  await db.exec(await readFile(new URL('../../supabase/migrations/014_leader_songs_and_reconfirmation.sql', import.meta.url), 'utf8'));
  const answers = async id =>
    (
      await db.query(
        'select status,status_note,rescheduled,notified_at is null as unnotified from public.assignments where service_id=$1 order by position',
        [id],
      )
    ).rows;
  const confirmed = { status: 'confirmed', status_note: '', rescheduled: false, unnotified: false };
  const declined = { status: 'declined', status_note: 'Viagem', rescheduled: false, unnotified: false };
  const asked = { status: 'pending', status_note: '', rescheduled: true, unnotified: true };
  equal(await answers(ids.service), [confirmed, declined], 'installing keeps every answer');

  // Songs: leaders add and edit, but do not delete; musicians do neither.
  const song = {
    id: ids.song,
    title: 'Do líder',
    artist: 'Equipe',
    originalKey: 'G',
    churchKey: 'G',
    content: '[G]Letra',
    youtubeUrl: '',
    notes: '',
    tagIds: [],
  };
  await as('leader');
  await db.query('select public.save_song($1)', [song]);
  await db.query('select public.save_song($1)', [{ ...song, title: 'Editada' }]);
  equal((await db.query('select title from public.songs where id=$1', [ids.song])).rows, [{ title: 'Editada' }], 'a leader edits a song');
  await db.query('delete from public.songs where id=$1', [ids.song]);
  equal((await db.query('select count(*)::int as n from public.songs')).rows[0].n, 1, 'a leader does not delete songs');
  await denied('insert into public.people(name,email,functions) values($1,$2,$3)', ['X', '', ['Voz']]);
  for (const actor of ['musician', 'pending']) {
    await as(actor);
    await denied('select public.save_song($1)', [{ ...song, id: ids.otherSong }]);
  }
  await as(null, 'anon');
  await denied('select public.save_song($1)', [{ ...song, id: ids.otherSong }]);

  // Other edits keep the answers; a new time or date asks again.
  await as('leader');
  await db.query('select public.save_service($1)', [{ ...service, notes: 'Novo recado', type: 'Culto' }]);
  equal(await answers(ids.service), [confirmed, declined], 'notes and type do not ask again');
  equal(await claim(ids.service), [], 'and announce nothing');
  await db.query('select public.save_service($1)', [{ ...service, time: '18:00' }]);
  equal(await answers(ids.service), [asked, asked], 'a new time asks everyone again');
  equal(
    await claim(ids.service),
    [
      { person_name: 'Ana', rescheduled: true },
      { person_name: 'Bruno', rescheduled: true },
    ],
    'the notice says the service changed',
  );
  equal(await claim(ids.service), [], 'and goes out once');
  await db.query('select public.respond_assignment($1,$2)', [ids.a1, 'confirmed']);
  await db.query('select public.save_service($1)', [{ ...service, time: '18:00', date: '2099-03-01' }]);
  equal((await answers(ids.service))[0], asked, 'a new date asks again');
  // Somebody replaced in the same edit gets a plain invitation.
  await claim(ids.service);
  await db.query('select public.save_service($1)', [
    {
      ...service,
      date: '2099-03-08',
      assignments: [service.assignments[0], { id: ids.a2, personId: ids.thirdPerson, function: 'Bateria' }],
    },
  ]);
  equal(
    await claim(ids.service),
    [
      { person_name: 'Ana', rescheduled: true },
      { person_name: 'Carla', rescheduled: false },
    ],
    'a new person is invited, not told about a change',
  );
  // Correcting a service that already happened asks nobody.
  await db.query('select public.save_service($1)', [
    {
      ...service,
      id: ids.pastService,
      date: '2020-01-12',
      assignments: [{ id: ids.past, personId: ids.thirdPerson, function: 'Bateria' }],
    },
  ]);
  equal(await answers(ids.pastService), [confirmed], 'past services keep their answers');
  await as('musician');
  await denied('select * from public.claim_assignment_notifications($1)', [ids.service]);
  await denied('select public.ask_confirmation_again()');
  console.log(`reconfirmation and leader song database checks passed (${checks})`);
} finally {
  await db.close();
}
