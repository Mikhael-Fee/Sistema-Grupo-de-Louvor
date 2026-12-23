import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AccountInfo, AssignmentStatus, MinistryData, Person, Profile, Service, Song, SongSuggestion, Tag } from '../types';
import { isConnectionFailure } from './offline-snapshot';
import { settledStatus } from './presence';
import { ministryToday } from './service-calendar';

/** What a member may change in the team record linked to their account. */
export interface MyPersonUpdate {
  name: string;
  functions: string[];
  birthMonth: number | null;
  birthDay: number | null;
  whatsapp: string;
}

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonymousKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

/** Only the public project URL and public anonymous key belong in the browser. */
export const supabase: SupabaseClient | null =
  url && anonymousKey
    ? createClient(url, anonymousKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

function client(): SupabaseClient {
  if (!supabase) throw new Error('Configure a URL e a chave pública do Supabase para usar os dados compartilhados.');
  return supabase;
}

function check(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === '23503') throw new Error('Este registro está vinculado a outros dados. Remova os vínculos antes de excluí-lo.');
  if (error.code === '23505') throw new Error('Já existe um registro com esses dados. Revise os nomes, funções e vínculos.');
  if (error.code === '42501') throw new Error('Seu perfil não tem permissão para esta operação ou ainda aguarda aprovação.');
  if (error.code === 'PGRST116') throw new Error('Registro não encontrado ou acesso não permitido.');
  throw new Error(error.message);
}

type ProfileRow = {
  id: string;
  name: string;
  role: Profile['role'];
  approved: boolean;
  person_id: string | null;
  photo_url?: string;
  must_change_password?: boolean;
};
function profileFromRow(row: ProfileRow): Profile {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    approved: row.approved,
    personId: row.person_id ?? undefined,
    photoUrl: row.photo_url || undefined,
    ...(row.must_change_password ? { mustChangePassword: true } : {}),
  };
}

type AccountRow = {
  id: string;
  email: string | null;
  email_confirmed: boolean;
  created_at: string | null;
  last_sign_in_at: string | null;
  must_change_password: boolean;
};

/** True when the database does not have this function yet (migration not applied). */
function missingFunction(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || ''));
}
export const ACCOUNTS_NOT_READY = 'accounts-not-ready';

const AVATAR_LIMIT = 2 * 1024 * 1024;
const AVATAR_TYPES: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpeg' };
const AVATAR_PATH =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|png|jpeg)$/;

function avatarPath(photoUrl: string): string {
  if (!url) throw new Error('Configure o armazenamento do ministério.');
  const origin = new URL(url).origin;
  const parsed = new URL(photoUrl);
  const prefix = '/storage/v1/object/public/avatars/';
  const path = parsed.pathname.slice(prefix.length);
  if (
    parsed.origin !== origin ||
    parsed.protocol !== 'https:' ||
    !parsed.pathname.startsWith(prefix) ||
    parsed.search ||
    parsed.hash ||
    !AVATAR_PATH.test(path)
  ) {
    throw new Error('A foto precisa usar o armazenamento deste ministério.');
  }
  return path;
}

export type DataPart = 'songs' | 'tags' | 'people' | 'services' | 'unavailability' | 'songKeys' | 'suggestions';
const ALL_PARTS: DataPart[] = ['songs', 'tags', 'people', 'services', 'unavailability', 'songKeys', 'suggestions'];

/** What a member sends when suggesting a song (migration 011). */
export interface NewSuggestion {
  title: string;
  artist: string;
  videoId: string;
  videoTitle: string;
  channel: string;
  tagIds: string[];
}
// Before migration 008 the table does not exist: the app works without these features.
const featureMissing = (error: { code?: string } | null) =>
  Boolean(error && ['42P01', '42883', 'PGRST205', 'PGRST200', 'PGRST202'].includes(error.code || ''));

const text = (value: unknown, max = 500) => (typeof value === 'string' ? value.slice(0, max) : '');
function suggestionFromRow(row: Record<string, unknown>): SongSuggestion {
  const status = ['suggested', 'reviewing', 'approved', 'declined'].includes(String(row.status))
    ? (row.status as SongSuggestion['status'])
    : 'suggested';
  return {
    id: text(row.id, 64),
    title: text(row.title, 160),
    artist: text(row.artist, 160),
    videoId: text(row.videoId, 11),
    videoTitle: text(row.videoTitle, 200),
    channel: text(row.channel, 200),
    status,
    statusNote: text(row.statusNote, 300),
    ...(typeof row.songId === 'string' ? { songId: row.songId } : {}),
    mine: row.mine === true,
    ...(typeof row.authorPersonId === 'string' ? { authorPersonId: row.authorPersonId } : {}),
    authorName: text(row.authorName, 160),
    createdAt: text(row.createdAt, 40),
    statusChangedAt: text(row.statusChangedAt, 40),
    lastActivityAt: text(row.lastActivityAt, 40) || text(row.createdAt, 40),
    tagIds: Array.isArray(row.tagIds) ? row.tagIds.filter((id): id is string => typeof id === 'string') : [],
    votes: typeof row.votes === 'number' ? row.votes : 0,
    votedByMe: row.votedByMe === true,
    comments: Array.isArray(row.comments)
      ? row.comments.map((comment: Record<string, unknown>) => ({
          id: text(comment.id, 64),
          ...(typeof comment.authorPersonId === 'string' ? { authorPersonId: comment.authorPersonId } : {}),
          authorName: text(comment.authorName, 160),
          body: text(comment.body, 500),
          createdAt: text(comment.createdAt, 40),
          mine: comment.mine === true,
        }))
      : [],
  };
}

const PAGE_ROWS = 1000;
type PagedResult = { data: unknown; error: { message: string; code?: string } | null; count: number | null };
/**
 * Supabase silently cuts a query at its row limit (1000 by default). A service shown with
 * missing people or songs would lose them for good on the next save, so read every page
 * and refuse an incomplete list. `query` must have a unique order, or pages could overlap.
 */
export async function readAllRows<T>(query: (from: number, to: number) => PromiseLike<PagedResult>): Promise<{
  data: T[];
  error: { message: string; code?: string } | null;
}> {
  const rows: T[] = [];
  for (;;) {
    const page = await query(rows.length, rows.length + PAGE_ROWS - 1);
    if (page.error) return { data: [], error: page.error };
    const received = Array.isArray(page.data) ? (page.data as T[]) : [];
    rows.push(...received);
    if (page.count === null ? received.length < PAGE_ROWS : rows.length >= page.count) return { data: rows, error: null };
    if (!received.length)
      return { data: [], error: { message: 'A lista chegou incompleta do servidor. Tente atualizar a página antes de editar.' } };
  }
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

// Rows arrive untyped: the client has no generated database types.
type Row = Record<string, any>;

function serviceFromRows(row: Row, team: Row[], songs: Row[], today: string): Service {
  return {
    id: row.id,
    date: row.date,
    time: row.time.slice(0, 5),
    type: row.type,
    notes: row.notes,
    isEvent: row.is_event === true,
    assignments: team.map(link => ({
      id: link.id,
      personId: link.person_id,
      function: link.function,
      ...(typeof link.status === 'string'
        ? { status: settledStatus(link.status as AssignmentStatus, row.date, today), statusNote: link.status_note || '' }
        : {}),
      ...(typeof link.rescheduled === 'boolean' ? { rescheduled: link.rescheduled } : {}),
    })),
    repertoire: songs.map(link => ({
      id: link.id,
      songId: link.song_id,
      key: link.key,
      notes: link.notes,
      youtubeUrl: link.youtube_url || '',
    })),
  };
}

async function loadParts(db: SupabaseClient, parts: DataPart[]): Promise<Partial<MinistryData>> {
  const want = new Set(parts);
  const loaders: Record<DataPart, () => Promise<Partial<MinistryData>>> = {
    async tags() {
      const tags = await db.from('tags').select('*').order('name');
      check(tags.error);
      return { tags: (tags.data ?? []).map(row => ({ id: row.id, name: row.name, color: row.color })) };
    },
    async people() {
      const [people, teamPhotos] = await Promise.all([
        db.from('people').select('*').order('name'),
        db.rpc('read_team_profile_photos', {}, { get: true }),
      ]);
      check(people.error);
      check(teamPhotos.error);
      if (!Array.isArray(teamPhotos.data)) throw new Error('Não foi possível consultar as fotos vinculadas à equipe.');
      const accountPhotos = new Map<string, string>(
        teamPhotos.data.map((row: { personId: string; photoUrl: string }) => [row.personId, row.photoUrl]),
      );
      return {
        people: (people.data ?? []).map(row => ({
          id: row.id,
          name: row.name,
          email: row.email,
          functions: row.functions,
          active: row.active !== false,
          photoUrl: row.photo_url || undefined,
          accountPhotoUrl: accountPhotos.get(row.id) || undefined,
          ...(typeof row.birth_month === 'number' && typeof row.birth_day === 'number'
            ? { birthMonth: row.birth_month, birthDay: row.birth_day }
            : {}),
          ...(row.whatsapp ? { whatsapp: row.whatsapp } : {}),
        })),
      };
    },
    async songs() {
      const [songs, songTags] = await Promise.all([
        readAllRows<Row>((from, to) => db.from('songs').select('*', { count: 'exact' }).order('title').order('id').range(from, to)),
        readAllRows<Row>((from, to) =>
          db.from('song_tags').select('song_id, tag_id', { count: 'exact' }).order('song_id').order('tag_id').range(from, to),
        ),
      ]);
      check(songs.error);
      check(songTags.error);
      const tagsBySong = groupBy(songTags.data, link => link.song_id);
      return {
        songs: songs.data.map(row => ({
          id: row.id,
          title: row.title,
          artist: row.artist,
          originalKey: row.original_key,
          churchKey: row.church_key,
          content: row.content,
          youtubeUrl: row.youtube_url,
          notes: row.notes,
          tagIds: (tagsBySong.get(row.id) ?? []).map(link => link.tag_id),
        })),
      };
    },
    async services() {
      const [services, assignments, repertoire] = await Promise.all([
        readAllRows<Row>((from, to) =>
          db.from('services').select('*', { count: 'exact' }).order('date').order('time').order('id').range(from, to),
        ),
        readAllRows<Row>((from, to) =>
          db.from('assignments').select('*', { count: 'exact' }).order('position').order('id').range(from, to),
        ),
        readAllRows<Row>((from, to) => db.from('repertoire').select('*', { count: 'exact' }).order('position').order('id').range(from, to)),
      ]);
      check(services.error);
      check(assignments.error);
      check(repertoire.error);
      const teamByService = groupBy(assignments.data, link => link.service_id);
      const songsByService = groupBy(repertoire.data, link => link.service_id);
      const today = ministryToday();
      return {
        services: services.data.map(row => serviceFromRows(row, teamByService.get(row.id) ?? [], songsByService.get(row.id) ?? [], today)),
      };
    },
    async unavailability() {
      const result = await readAllRows<Row>((from, to) =>
        db.from('unavailability').select('id, person_id, date, note', { count: 'exact' }).order('date').order('id').range(from, to),
      );
      if (featureMissing(result.error)) return {};
      check(result.error);
      return { unavailability: result.data.map(row => ({ id: row.id, personId: row.person_id, date: row.date, note: row.note })) };
    },
    async songKeys() {
      const result = await readAllRows<Row>((from, to) =>
        db
          .from('person_song_keys')
          .select('person_id, song_id, key', { count: 'exact' })
          .order('person_id')
          .order('song_id')
          .range(from, to),
      );
      if (featureMissing(result.error)) return {};
      check(result.error);
      return { songKeys: result.data.map(row => ({ personId: row.person_id, songId: row.song_id, key: row.key })) };
    },
    async suggestions() {
      const result = await db.rpc('read_song_suggestions', {}, { get: true });
      if (featureMissing(result.error)) return {};
      check(result.error);
      if (!Array.isArray(result.data)) throw new Error('Não foi possível consultar as sugestões.');
      return { suggestions: (result.data as Record<string, unknown>[]).map(suggestionFromRow) };
    },
  };
  const results = await Promise.all(ALL_PARTS.filter(part => want.has(part)).map(part => loaders[part]()));
  return Object.assign({}, ...results);
}

export const repository = {
  async loadData(): Promise<MinistryData> {
    const db = client();
    // Unapproved users may read only their own profile. Do not turn RLS-filtered
    // empty rows into an apparently ready application with no ministry data.
    const { data: auth, error: authError } = await db.auth.getUser();
    check(authError);
    if (!auth.user) throw new Error('Entre na sua conta para consultar o ministério.');
    const profile = await repository.getProfile(auth.user.id);
    if (!profile.approved) throw new Error('Seu cadastro aguarda aprovação de um administrador.');

    return { ...(await loadParts(db, ALL_PARTS)) } as MinistryData;
  },

  /** Reloads only the lists a change can touch, instead of the whole ministry. */
  async loadParts(parts: DataPart[]): Promise<Partial<MinistryData>> {
    return loadParts(client(), parts);
  },

  async getProfile(userId: string): Promise<Profile> {
    const { data, error } = await client()
      .from('profiles')
      // '*' also brings must_change_password once migration 013 exists.
      .select('*')
      .eq('id', userId)
      .single();
    check(error);
    return profileFromRow(data as ProfileRow);
  },

  async saveSong(song: Song): Promise<void> {
    const { error } = await client().rpc('save_song', { p_song: song });
    check(error);
  },
  async deleteSong(id: string): Promise<void> {
    const { error } = await client().from('songs').delete().eq('id', id).select('id').single();
    check(error);
  },
  async savePerson(person: Person): Promise<void> {
    // Membership status is changed separately, so saving a stale editor can
    // never reactivate someone removed from the active team in another tab.
    const { error } = await client().rpc('save_person', {
      p_person: {
        id: person.id,
        name: person.name.trim(),
        email: person.email.trim(),
        functions: person.functions,
        ...(person.photoUrl === undefined ? {} : { photoUrl: person.photoUrl }),
      },
    });
    check(error);
  },
  async archivePerson(id: string): Promise<void> {
    const { error } = await client().rpc('set_person_active', { p_person_id: id, p_active: false });
    check(error);
  },
  async restorePerson(id: string): Promise<void> {
    const { error } = await client().rpc('set_person_active', { p_person_id: id, p_active: true });
    check(error);
  },
  async uploadAvatar(photo: Blob): Promise<string> {
    const extension = AVATAR_TYPES[photo.type];
    if (!extension || photo.size === 0 || photo.size > AVATAR_LIMIT) {
      throw new Error('Escolha uma foto PNG, JPEG ou WebP com até 2 MB.');
    }
    const { data: auth, error: authError } = await client().auth.getUser();
    check(authError);
    if (!auth.user) throw new Error('Entre na sua conta para enviar uma foto.');
    const path = `${auth.user.id}/${crypto.randomUUID()}.${extension}`;
    const { error } = await client().storage.from('avatars').upload(path, photo, {
      upsert: false,
      contentType: photo.type,
      cacheControl: '31536000',
    });
    check(error);
    const publicUrl = client().storage.from('avatars').getPublicUrl(path).data.publicUrl;
    avatarPath(publicUrl);
    return publicUrl;
  },
  async deleteAvatar(photoUrl: string): Promise<void> {
    const path = avatarPath(photoUrl);
    const { error } = await client().storage.from('avatars').remove([path]);
    check(error);
  },
  async updateMyProfilePhoto(photoUrl: string): Promise<void> {
    if (photoUrl) avatarPath(photoUrl);
    const { error } = await client().rpc('update_my_profile_photo', { p_photo_url: photoUrl });
    check(error);
  },
  async deletePerson(id: string): Promise<void> {
    const { error } = await client().from('people').delete().eq('id', id).select('id').single();
    check(error);
  },
  async saveTag(tag: Tag): Promise<void> {
    const { error } = await client().from('tags').upsert({ id: tag.id, name: tag.name.trim(), color: tag.color }).select('id').single();
    check(error);
  },
  async deleteTag(id: string): Promise<void> {
    const { error } = await client().from('tags').delete().eq('id', id).select('id').single();
    check(error);
  },
  async saveService(service: Service): Promise<void> {
    const { error } = await client().rpc('save_service', { p_service: service });
    check(error);
  },
  /** One service as it is in the database now, or null when it does not exist. */
  async readService(id: string): Promise<Service | null> {
    const [service, team, songs] = await Promise.all([
      client().from('services').select('*').eq('id', id),
      client().from('assignments').select('*').eq('service_id', id).order('position').order('id'),
      client().from('repertoire').select('*').eq('service_id', id).order('position').order('id'),
    ]);
    check(service.error);
    check(team.error);
    check(songs.error);
    const row = service.data?.[0];
    return row ? serviceFromRows(row, team.data ?? [], songs.data ?? [], ministryToday()) : null;
  },
  async deleteService(id: string): Promise<void> {
    const { error } = await client().from('services').delete().eq('id', id).select('id').single();
    check(error);
  },
  async respondAssignment(id: string, status: 'pending' | 'confirmed' | 'declined', note = ''): Promise<void> {
    const { error } = await client().rpc('respond_assignment', { p_assignment_id: id, p_status: status, p_note: note });
    check(error);
  },
  async setUnavailability(personId: string, date: string, unavailable: boolean, note = ''): Promise<void> {
    const { error } = await client().rpc('set_unavailability', {
      p_person_id: personId,
      p_date: date,
      p_unavailable: unavailable,
      p_note: note,
    });
    check(error);
  },
  async updateMyPerson(person: MyPersonUpdate): Promise<void> {
    const { error } = await client().rpc('update_my_person', { p_person: person });
    check(error);
  },
  async setSongKey(personId: string, songId: string, key: string): Promise<void> {
    const { error } = await client().rpc('set_song_key', { p_person_id: personId, p_song_id: songId, p_key: key });
    check(error);
  },
  async createSuggestion(suggestion: NewSuggestion): Promise<void> {
    const { error } = await client().rpc('create_song_suggestion', { p_suggestion: suggestion });
    if (error?.code === '23505') throw new Error('Este vídeo já foi sugerido. Curta a sugestão que já existe.');
    check(error);
  },
  async voteSuggestion(id: string, vote: boolean): Promise<void> {
    const { error } = await client().rpc('set_song_suggestion_vote', { p_suggestion_id: id, p_vote: vote });
    check(error);
  },
  async commentSuggestion(id: string, body: string): Promise<void> {
    const { error } = await client().rpc('add_song_suggestion_comment', { p_suggestion_id: id, p_body: body });
    check(error);
  },
  async deleteSuggestionComment(id: string): Promise<void> {
    const { error } = await client().rpc('delete_song_suggestion_comment', { p_comment_id: id });
    check(error);
  },
  async setSuggestionStatus(id: string, status: 'suggested' | 'reviewing' | 'declined', note: string): Promise<void> {
    const { error } = await client().rpc('set_song_suggestion_status', { p_suggestion_id: id, p_status: status, p_note: note });
    check(error);
  },
  async approveSuggestion(id: string, key: string | null, songId: string | null): Promise<string> {
    const { data, error } = await client().rpc('approve_song_suggestion', { p_suggestion_id: id, p_key: key, p_song_id: songId });
    if (error?.code === '23505') throw new Error('Esta sugestão já foi aprovada.');
    check(error);
    return String(data);
  },
  async deleteSuggestion(id: string): Promise<void> {
    const { error } = await client().rpc('delete_song_suggestion', { p_suggestion_id: id });
    check(error);
  },
  async listProfiles(): Promise<Profile[]> {
    const { data: auth, error: authError } = await client().auth.getUser();
    check(authError);
    if (!auth.user) throw new Error('Entre na sua conta para consultar os perfis.');
    const actor = await repository.getProfile(auth.user.id);
    if (!actor.approved || actor.role !== 'admin') throw new Error('Somente administradores aprovados podem consultar todos os perfis.');
    const { data, error } = await client().from('profiles').select('id, name, role, approved, person_id, photo_url').order('name');
    check(error);
    return (data as ProfileRow[]).map(profileFromRow);
  },
  /** How many sign-ups wait for approval (row security lets only admins see them). */
  async countPendingProfiles(): Promise<number> {
    const { data, error } = await client().from('profiles').select('id').eq('approved', false);
    check(error);
    return (data ?? []).length;
  },
  async updateProfile(profile: Profile): Promise<void> {
    const { error } = await client().rpc('update_profile', { p_profile: { ...profile, personId: profile.personId ?? null } });
    if (error?.code === '23505')
      throw new Error('Esta pessoa já está vinculada a outra conta. Desvincule a conta anterior ou escolha outra pessoa.');
    check(error);
  },
  /** E-mail and login state of every account (admins only, migration 013). */
  async listAccounts(): Promise<AccountInfo[]> {
    const { data, error } = await client().rpc('admin_list_accounts');
    if (missingFunction(error)) throw new Error(ACCOUNTS_NOT_READY);
    check(error);
    return ((data as AccountRow[] | null) || []).map(row => ({
      id: row.id,
      email: row.email || '',
      emailConfirmed: row.email_confirmed,
      createdAt: row.created_at || undefined,
      lastSignInAt: row.last_sign_in_at || undefined,
      mustChangePassword: row.must_change_password,
    }));
  },
  async confirmAccountEmail(userId: string): Promise<void> {
    const { error } = await client().rpc('admin_confirm_email', { p_user_id: userId });
    check(error);
  },
  async setTemporaryPassword(userId: string, password: string): Promise<void> {
    const { error } = await client().rpc('admin_set_temporary_password', { p_user_id: userId, p_password: password });
    check(error);
  },
  /** The signed-in member chooses a new password; clears the temporary-password flag. */
  async changeMyPassword(password: string): Promise<void> {
    const { error } = await client().auth.updateUser({ password });
    if (error) throw new Error(passwordError(error.message));
    const { error: flagError } = await client().rpc('clear_my_password_change');
    if (flagError && !missingFunction(flagError)) check(flagError);
  },
  async currentEmail(): Promise<string> {
    const { data } = await client().auth.getSession();
    return data.session?.user.email || '';
  },
};

/** Supabase Auth answers in English; translate the usual password messages. */
export function passwordError(message: string): string {
  if (/different from the old/i.test(message)) return 'A nova senha precisa ser diferente da atual.';
  if (/at least|too short|should be/i.test(message))
    return 'A senha é fraca ou curta demais. Use pelo menos 8 caracteres, com letras e números.';
  if (/pwned|leaked|compromised/i.test(message)) return 'Essa senha aparece em vazamentos conhecidos. Escolha outra.';
  if (/reauthentication|nonce/i.test(message)) return 'Por segurança, saia e entre de novo antes de trocar a senha.';
  return message;
}

/** Supabase Auth answers in English; say in Portuguese what happened and what to do next. */
export function authError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String((cause as { message?: string } | null)?.message ?? '');
  if (isConnectionFailure(cause)) return 'Sem conexão com a internet. Confira o sinal e tente de novo.';
  if (/invalid login credentials/i.test(message)) return 'E-mail ou senha incorretos. Se esqueceu a senha, toque em "Esqueci minha senha".';
  if (/email not confirmed/i.test(message))
    return 'Falta confirmar seu e-mail. Abra o link que enviamos (veja também o spam) ou peça a um administrador para confirmar.';
  if (/already registered|already been registered/i.test(message)) return 'Este e-mail já tem conta. Use "Entrar" ou recupere a senha.';
  if (/rate limit|only request this after|too many/i.test(message))
    return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.';
  if (/invalid.*email|email.*invalid/i.test(message)) return 'Confira o e-mail digitado.';
  return message ? passwordError(message) : 'Não foi possível entrar.';
}
