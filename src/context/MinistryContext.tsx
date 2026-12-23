import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { repository, supabase, type DataPart, type MyPersonUpdate, type NewSuggestion } from '../lib/backend';
import { normalizeWhatsapp, validBirthday } from '../lib/member-profile';
import { KEYS } from '../lib/music';
import { validatePerson, validateService, validateSong, validateTag } from '../lib/validation';
import { clearSnapshot, isConnectionFailure, keepStoragePersistent, readSnapshot, saveSnapshot } from '../lib/offline-snapshot';
import { serviceSignature } from '../lib/service-signature';
import { ministryToday } from '../lib/service-calendar';
import { disablePush, notifyNewAssignments, notifySuggestionApproved } from '../lib/push-notifications';
import type { AssignmentStatus, MinistryData, Person, Profile, Service, Song, Tag } from '../types';

const EMPTY: MinistryData = { songs: [], tags: [], people: [], services: [] };
interface MinistryContextValue {
  data: MinistryData;
  profile: Profile | null;
  mode: 'supabase' | 'public';
  loading: boolean;
  busy: boolean;
  error: string | null;
  /** Team, tags and deleting songs: administrators only. */
  canEditLibrary: boolean;
  /** Adding and editing songs: administrators and leaders (migration 014). */
  canEditSongs: boolean;
  canPlan: boolean;
  /** When set, the app is showing the copy saved on this device at that time (no connection). */
  offlineSavedAt: string | null;
  /** True when the saved copy is on screen because the connection is too slow, not absent. */
  weakSignal: boolean;
  /** When the services and chord sheets were last saved on this device for use without internet. */
  offlineReadyAt: string | null;
  signOut(): Promise<void>;
  refresh(): Promise<void>;
  saveSong(song: Song): Promise<void>;
  deleteSong(id: string): Promise<void>;
  savePerson(person: Person, photoChange?: Blob | null): Promise<void>;
  deletePerson(id: string): Promise<void>;
  archivePerson(id: string): Promise<void>;
  restorePerson(id: string): Promise<void>;
  saveTag(tag: Tag): Promise<void>;
  deleteTag(id: string): Promise<void>;
  /** `repeats` are saved in the same operation (weekly copies made when creating a service). */
  saveService(service: Service, repeats?: Service[]): Promise<void>;
  deleteService(id: string): Promise<void>;
  /** Sign-ups waiting for approval; always 0 for who is not an admin. */
  pendingAccounts: number;
  listProfiles(): Promise<Profile[]>;
  updateProfile(profile: Profile): Promise<void>;
  updateProfilePhoto(photo: Blob | null): Promise<void>;
  /** True once the database has presence confirmation and unavailable dates (migration 008). */
  presenceEnabled: boolean;
  respondAssignment(assignmentId: string, status: AssignmentStatus, note?: string): Promise<void>;
  setUnavailability(personId: string, date: string, unavailable: boolean, note?: string): Promise<void>;
  /** True once the database has birthdays, WhatsApp and keys per singer (migration 010). */
  profilesEnabled: boolean;
  /** A member updates the team record linked to their own account. */
  updateMyPerson(update: MyPersonUpdate): Promise<void>;
  /** Saves the key a person sings a song in; an empty key removes it. */
  setSongKey(personId: string, songId: string, key: string): Promise<void>;
  /** True once the database has the Sugestões tab (migration 011). */
  suggestionsEnabled: boolean;
  createSuggestion(suggestion: NewSuggestion): Promise<void>;
  voteSuggestion(id: string, vote: boolean): Promise<void>;
  commentSuggestion(id: string, body: string): Promise<void>;
  deleteSuggestionComment(id: string): Promise<void>;
  setSuggestionStatus(id: string, status: 'suggested' | 'reviewing' | 'declined', note?: string): Promise<void>;
  /** Creates the library song (or links an existing one) and returns its id. */
  approveSuggestion(id: string, key: string | null, songId: string | null): Promise<string>;
  deleteSuggestion(id: string): Promise<void>;
}
const Context = createContext<MinistryContextValue | null>(null);
const check = (message: string | null) => {
  if (message) throw new Error(message);
};
const CONNECTION_FAILED = 'A internet falhou e não deu para confirmar o salvamento. O que você preencheu continua aqui: tente de novo.';
export const SAVED_NOT_REFRESHED = 'Salvo. A lista na tela será atualizada assim que a internet voltar.';
export const SERVICE_CHANGED =
  'Outra pessoa alterou este culto enquanto você editava, e nada foi salvo ainda. A tela já mostra a versão nova: confira e salve de novo.';
const OFFLINE_EDIT = 'Sem conexão: você está vendo os dados salvos neste aparelho. Alterações ficam disponíveis quando a internet voltar.';
/** Refresh shared data when coming back to the app after this long, and every few minutes while open. */
const FOCUS_REFRESH_MS = 30_000;
const PERIODIC_REFRESH_MS = 5 * 60_000;
/** With a weak signal, show the copy saved on this device after this long instead of a spinner. */
export const SLOW_START_MS = 4_000;

export function MinistryProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<MinistryData>(EMPTY);
  const [profile, setProfile] = useState<Profile | null>(null);
  // Keep the existing account draft namespace; access now always requires Auth.
  const mode = 'supabase';
  const sessionUser = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(null);
  const [pendingAccounts, setPendingAccounts] = useState(0);
  const [weakSignal, setWeakSignal] = useState(false);
  const [offlineReadyAt, setOfflineReadyAt] = useState<string | null>(null);
  /** True once the first answer (data, saved copy or login) is on screen. */
  const settled = useRef(false);
  const lastLoaded = useRef(0);
  const lock = useRef(false);
  const refreshing = useRef(false);
  const sequence = useRef(0);
  const loadUser = useCallback(async (userId?: string, blocking = true) => {
    const seq = ++sequence.current;
    sessionUser.current = userId;
    refreshing.current = true;
    if (blocking) setLoading(true);
    setError(null);
    try {
      if (!userId) {
        setProfile(null);
        setData(EMPTY);
        return;
      }
      const nextProfile = await repository.getProfile(userId);
      const nextData = nextProfile.approved ? await repository.loadData() : EMPTY;
      if (seq === sequence.current) {
        setProfile(nextProfile);
        setData(nextData);
        setOfflineSavedAt(null);
        setWeakSignal(false);
        lastLoaded.current = Date.now();
        if (nextProfile.approved && nextProfile.role === 'admin')
          // Only a counter in the menu: failing to read it must not disturb the rest.
          void repository
            .countPendingProfiles()
            .then(count => {
              if (seq === sequence.current) setPendingAccounts(count);
            })
            .catch(() => undefined);
        if (nextProfile.approved) {
          const savedAt = saveSnapshot(nextProfile, nextData, ministryToday());
          setOfflineReadyAt(savedAt);
          if (savedAt) keepStoragePersistent();
        } else {
          clearSnapshot();
          setOfflineReadyAt(null);
        }
      }
    } catch (e) {
      if (seq !== sequence.current) return;
      if (isConnectionFailure(e)) {
        // Without signal, open the copy saved on this device instead of the login page.
        // A background refresh simply keeps what is already on screen.
        if (blocking) {
          const snapshot = readSnapshot(userId);
          if (snapshot) {
            setProfile(snapshot.profile);
            setData(snapshot.data);
            setOfflineSavedAt(snapshot.savedAt);
            setWeakSignal(false);
          } else {
            setProfile(null);
            setData(EMPTY);
            setError('Sem conexão. Abra o Candeia com internet uma vez para guardar os cultos e as cifras neste aparelho.');
          }
        }
      } else {
        if (blocking) {
          setProfile(null);
          setData(EMPTY);
        }
        setError(e instanceof Error ? e.message : 'Não foi possível carregar o ministério.');
      }
    } finally {
      if (seq === sequence.current) {
        refreshing.current = false;
        settled.current = true;
        setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    try {
      // Discard old guest sessions without touching authenticated sessions or drafts.
      sessionStorage.removeItem('candeia.public.session');
      sessionStorage.removeItem('louvor.demo.session');
      localStorage.removeItem('louvor.demo.v1');
    } catch {
      /* Browser storage may be disabled. */
    }
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    // With the phone clearly offline, open the saved copy at once instead of waiting
    // for Supabase retries. The refresh below reloads everything when the signal returns.
    const offlineStart = !navigator.onLine ? readSnapshot() : null;
    if (offlineStart) {
      sessionUser.current = offlineStart.userId;
      setProfile(offlineStart.profile);
      setData(offlineStart.data);
      setOfflineSavedAt(offlineStart.savedAt);
      settled.current = true;
      setLoading(false);
    }
    // The phone says it is online but the church signal is weak: rather than a spinner
    // that may last a minute, open the saved copy and keep loading in the background.
    const slowStart = offlineStart
      ? undefined
      : window.setTimeout(() => {
          if (!active || settled.current) return;
          const snapshot = readSnapshot(sessionUser.current);
          if (!snapshot) return;
          settled.current = true;
          sessionUser.current = snapshot.userId;
          setProfile(snapshot.profile);
          setData(snapshot.data);
          setOfflineSavedAt(snapshot.savedAt);
          setWeakSignal(true);
          setLoading(false);
        }, SLOW_START_MS);
    void supabase.auth.getSession().then(({ data: session, error: authError }) => {
      if (!active || offlineStart) return;
      if (authError) {
        const snapshot = isConnectionFailure(authError) ? readSnapshot() : null;
        if (snapshot) {
          sessionUser.current = snapshot.userId;
          setProfile(snapshot.profile);
          setData(snapshot.data);
          setOfflineSavedAt(snapshot.savedAt);
        } else setError(authError.message);
        settled.current = true;
        setLoading(false);
        // With the saved copy already open, load in the background so the screen does not go back to a spinner.
      } else void loadUser(session.session?.user.id, !settled.current);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const userId = session?.user.id;
      // An expired login that could not be renewed for lack of signal also arrives here without a
      // session. Only SIGNED_OUT is a real exit; a first visit is handled by getSession above.
      if (!userId && event !== 'SIGNED_OUT') return;
      // Supabase repeats SIGNED_IN on tab focus and TOKEN_REFRESHED regularly.
      // Reloading with a blocking spinner would unmount every open editor.
      if (userId === sessionUser.current && ['SIGNED_IN', 'TOKEN_REFRESHED', 'INITIAL_SESSION'].includes(event)) return;
      if (event === 'SIGNED_OUT') {
        sequence.current++;
        sessionUser.current = undefined;
        // The server ended this access: the copy on this device goes with it.
        clearSnapshot();
        setOfflineSavedAt(null);
        setWeakSignal(false);
        setOfflineReadyAt(null);
        setProfile(null);
        setData(EMPTY);
        setLoading(false);
        return;
      }
      setTimeout(() => {
        if (!active) return;
        if (userId === sessionUser.current && ['SIGNED_IN', 'TOKEN_REFRESHED', 'INITIAL_SESSION'].includes(event)) return;
        void loadUser(userId, userId !== sessionUser.current);
      }, 0);
    });
    return () => {
      active = false;
      window.clearTimeout(slowStart);
      listener.subscription.unsubscribe();
      sequence.current++;
    };
  }, [loadUser]);
  // Keep shared data current: on returning to the app, when the connection comes back, and every few minutes.
  const approved = Boolean(profile?.approved);
  useEffect(() => {
    if (!approved) return;
    const refreshIfStale = (minimumAge: number) => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || lock.current || !sessionUser.current) return;
      if (Date.now() - lastLoaded.current < minimumAge) return;
      lastLoaded.current = Date.now();
      void loadUser(sessionUser.current, false);
    };
    const onReturn = () => refreshIfStale(FOCUS_REFRESH_MS);
    const onOnline = () => refreshIfStale(0);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(() => refreshIfStale(PERIODIC_REFRESH_MS), 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }, [approved, loadUser]);
  const authorize = (kind: 'library' | 'plan' | 'admin' | 'member') => {
    if (offlineSavedAt) throw new Error(OFFLINE_EDIT);
    if (kind === 'member') {
      if (!profile?.approved) throw new Error('Seu perfil não tem permissão para esta ação.');
      return;
    }
    if (!profile?.approved || (kind === 'plan' ? !['admin', 'leader'].includes(profile.role) : profile.role !== 'admin'))
      throw new Error('Seu perfil não tem permissão para esta ação.');
  };
  // After a change, reload only the lists it can touch (a song save reads songs, not the whole ministry).
  const mutate = async (kind: 'library' | 'plan' | 'admin' | 'member', parts: DataPart[], remote: () => Promise<void>) => {
    authorize(kind);
    if (lock.current) throw new Error('Aguarde a alteração em andamento.');
    const actor = profile?.id;
    lock.current = true;
    setBusy(true);
    setError(null);
    // A refresh already on its way holds data from before this change; drop its answer.
    if (refreshing.current) {
      sequence.current++;
      refreshing.current = false;
      lastLoaded.current = 0;
    }
    try {
      await remote();
    } catch (e) {
      lock.current = false;
      setBusy(false);
      if (isConnectionFailure(e)) throw new Error(CONNECTION_FAILED);
      throw e instanceof Error ? e : new Error('Não foi possível salvar.');
    }
    // The change is stored from here on: a failure to reload must not look like a failure to
    // save, or the person would send it again and create a duplicate.
    try {
      const changed = await repository.loadParts(parts);
      if (sessionUser.current === actor) {
        setData(current => {
          const nextData = { ...current, ...changed };
          if (profile) saveSnapshot(profile, nextData, ministryToday());
          return nextData;
        });
      }
    } catch {
      if (sessionUser.current === actor) {
        lastLoaded.current = 0;
        setError(SAVED_NOT_REFRESHED);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const canPlanNow = () => Boolean(profile?.approved && ['admin', 'leader'].includes(profile.role));
  const listProfiles = useCallback(async () => {
    if (!profile?.approved || profile.role !== 'admin') throw new Error('Seu perfil não tem permissão para esta ação.');
    return repository.listProfiles();
  }, [profile?.approved, profile?.role]);
  const value: MinistryContextValue = {
    data,
    profile,
    mode,
    loading,
    busy,
    error,
    offlineSavedAt,
    weakSignal,
    offlineReadyAt,
    canEditLibrary: Boolean(!offlineSavedAt && profile?.approved && profile.role === 'admin'),
    canEditSongs: Boolean(!offlineSavedAt && profile?.approved && ['admin', 'leader'].includes(profile.role)),
    canPlan: Boolean(!offlineSavedAt && profile?.approved && ['admin', 'leader'].includes(profile.role)),
    async signOut() {
      // The device copy belongs to this account only.
      clearSnapshot();
      setOfflineSavedAt(null);
      setWeakSignal(false);
      setOfflineReadyAt(null);
      // This device stops receiving the previous account's scale notices.
      await disablePush().catch(() => undefined);
      if (supabase) {
        // Only this device: leaving the church computer must not disconnect the phone.
        const { error: e } = await supabase.auth.signOut({ scope: 'local' });
        if (e) throw e;
      }
      try {
        sessionStorage.removeItem('candeia.public.session');
        const prefix = `candeia.draft.v1:${mode}:${profile?.id || 'guest'}:`;
        for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
      } catch {
        /* Logging out does not depend on browser storage. */
      }
      sequence.current++;
      sessionUser.current = undefined;
      setProfile(null);
      setData(EMPTY);
      setError(null);
      setLoading(false);
    },
    async refresh() {
      await loadUser(profile?.id, false);
    },
    async saveSong(song) {
      check(validateSong(song));
      if (song.tagIds.some(id => !data.tags.some(t => t.id === id))) throw new Error('Uma etiqueta selecionada não existe.');
      await mutate('plan', ['songs'], () => repository.saveSong(song));
    },
    async deleteSong(id) {
      if (data.services.some(s => s.repertoire.some(i => i.songId === id)))
        throw new Error('Esta música está em um repertório. Remova-a do culto antes de excluir.');
      await mutate('library', ['songs'], () => repository.deleteSong(id));
    },
    async savePerson(person, photoChange) {
      check(validatePerson(person));
      if (data.services.some(s => s.assignments.some(a => a.personId === person.id && !person.functions.includes(a.function))))
        throw new Error('Uma função removida está em uso numa escala. Ajuste a escala primeiro.');
      await mutate('library', ['people'], async () => {
        const previous = data.people.find(p => p.id === person.id)?.photoUrl;
        const uploaded = photoChange instanceof Blob ? await repository.uploadAvatar(photoChange) : undefined;
        const photoUrl = photoChange === undefined ? person.photoUrl : (uploaded ?? '');
        try {
          await repository.savePerson({ ...person, photoUrl });
        } catch (e) {
          if (uploaded) await repository.deleteAvatar(uploaded).catch(() => {});
          throw e;
        }
        // The write has committed. A later refresh error must not delete the
        // new photograph. Old objects are best-effort cleanup after commit.
        if (photoChange !== undefined && previous && previous !== photoUrl) {
          await repository.deleteAvatar(previous).catch(() => {});
        }
      });
    },
    async deletePerson(id) {
      if (data.services.some(s => s.assignments.some(a => a.personId === id)))
        throw new Error('Esta pessoa está em uma escala ou vinculada a um perfil. Remova os vínculos antes de excluir.');
      await mutate('library', ['people'], async () => {
        const previous = data.people.find(p => p.id === id)?.photoUrl;
        await repository.deletePerson(id);
        if (previous) await repository.deleteAvatar(previous).catch(() => {});
      });
    },
    async archivePerson(id) {
      await mutate('library', ['people'], () => repository.archivePerson(id));
    },
    async restorePerson(id) {
      await mutate('library', ['people'], () => repository.restorePerson(id));
    },
    async saveTag(tag) {
      check(validateTag(tag));
      if (data.tags.some(t => t.id !== tag.id && t.name.trim().toLocaleLowerCase() === tag.name.trim().toLocaleLowerCase()))
        throw new Error('Já existe uma etiqueta com esse nome.');
      await mutate('library', ['tags'], () => repository.saveTag(tag));
    },
    async deleteTag(id) {
      await mutate('library', ['tags', 'songs'], () => repository.deleteTag(id));
    },
    async saveService(service, repeats = []) {
      check(validateService(service, data));
      for (const repeat of repeats) check(validateService(repeat, data));
      const previous = data.services.find(item => item.id === service.id);
      for (const assignment of service.assignments) {
        if (
          data.people.find(person => person.id === assignment.personId)?.active === false &&
          !previous?.assignments.some(
            item => item.id === assignment.id && item.personId === assignment.personId && item.function === assignment.function,
          )
        ) {
          throw new Error('Este integrante foi retirado da equipe ativa. Escolha uma pessoa ativa para novas escalas.');
        }
      }
      let conflict = false;
      try {
        await mutate('plan', ['services'], async () => {
          // Saving rewrites the whole service, so do not erase what another leader just added.
          const stored = previous && (await repository.readService(service.id));
          if (previous && !stored) throw new Error('Este culto foi excluído por outra pessoa. Atualize a página para ver a lista atual.');
          if (previous && stored && serviceSignature(stored) !== serviceSignature(previous)) {
            conflict = true;
            throw new Error(SERVICE_CHANGED);
          }
          await repository.saveService(service);
          for (const repeat of repeats) await repository.saveService(repeat);
        });
      } catch (e) {
        if (conflict) await loadUser(profile?.id, false);
        throw e;
      }
      if (supabase && service.assignments.length) void notifyNewAssignments(service.id);
    },
    async deleteService(id) {
      await mutate('plan', ['services'], () => repository.deleteService(id));
    },
    pendingAccounts: profile?.approved && profile.role === 'admin' ? pendingAccounts : 0,
    listProfiles,
    presenceEnabled: Array.isArray(data.unavailability),
    async respondAssignment(assignmentId, status, note = '') {
      const assignment = data.services.flatMap(service => service.assignments).find(item => item.id === assignmentId);
      if (!assignment) throw new Error('Escala não encontrada.');
      if (!canPlanNow() && assignment.personId !== profile?.personId) throw new Error('Você só pode responder às suas próprias escalas.');
      await mutate('member', ['services'], () => repository.respondAssignment(assignmentId, status, note.trim().slice(0, 300)));
    },
    async setUnavailability(personId, date, unavailable, note = '') {
      if (!canPlanNow() && personId !== profile?.personId) throw new Error('Você só pode marcar as suas próprias datas.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Escolha uma data.');
      await mutate('member', ['unavailability'], () =>
        repository.setUnavailability(personId, date, unavailable, note.trim().slice(0, 200)),
      );
    },
    profilesEnabled: Array.isArray(data.songKeys),
    async updateMyPerson(update) {
      const personId = profile?.personId;
      if (!personId) throw new Error('Peça a um administrador para vincular sua conta a uma pessoa da equipe.');
      const person = data.people.find(item => item.id === personId);
      if (!person) throw new Error('Pessoa da equipe não encontrada.');
      check(validatePerson({ ...person, name: update.name, functions: update.functions }));
      if (data.services.some(s => s.assignments.some(a => a.personId === personId && !update.functions.includes(a.function))))
        throw new Error('Uma função que você tirou está numa escala. Peça ao líder para ajustar a escala primeiro.');
      if (!validBirthday(update.birthMonth, update.birthDay)) throw new Error('Escolha um dia e mês de aniversário válidos.');
      const whatsapp = normalizeWhatsapp(update.whatsapp);
      if (whatsapp === null) throw new Error('Informe o WhatsApp com DDD, por exemplo (11) 98765-4321.');
      await mutate('member', ['people'], () => repository.updateMyPerson({ ...update, name: update.name.trim(), whatsapp }));
      if (profile && sessionUser.current === profile.id)
        setProfile(current => (current ? { ...current, name: update.name.trim() } : current));
    },
    async setSongKey(personId, songId, key) {
      if (!canPlanNow() && personId !== profile?.personId) throw new Error('Você só pode salvar os seus próprios tons.');
      if (key && !KEYS.includes(key)) throw new Error('Escolha um tom válido.');
      if (!data.songs.some(song => song.id === songId)) throw new Error('Música não encontrada.');
      await mutate('member', ['songKeys'], () => repository.setSongKey(personId, songId, key));
    },
    suggestionsEnabled: Array.isArray(data.suggestions),
    async createSuggestion(suggestion) {
      const title = suggestion.title.trim();
      const artist = suggestion.artist.trim();
      if (!title || title.length > 160) throw new Error('Informe o nome do louvor (até 160 caracteres).');
      if (!artist || artist.length > 160) throw new Error('Informe o artista ou ministério (até 160 caracteres).');
      if (!/^[A-Za-z0-9_-]{11}$/.test(suggestion.videoId)) throw new Error('Escolha um vídeo do YouTube.');
      if (suggestion.tagIds.some(id => !data.tags.some(tag => tag.id === id))) throw new Error('Uma etiqueta selecionada não existe.');
      await mutate('member', ['suggestions'], () =>
        repository.createSuggestion({
          ...suggestion,
          title,
          artist,
          videoTitle: suggestion.videoTitle.slice(0, 200),
          channel: suggestion.channel.slice(0, 200),
        }),
      );
    },
    async voteSuggestion(id, vote) {
      await mutate('member', ['suggestions'], () => repository.voteSuggestion(id, vote));
    },
    async commentSuggestion(id, body) {
      const text = body.trim();
      if (!text || text.length > 500) throw new Error('Escreva um comentário de até 500 caracteres.');
      await mutate('member', ['suggestions'], () => repository.commentSuggestion(id, text));
    },
    async deleteSuggestionComment(id) {
      await mutate('member', ['suggestions'], () => repository.deleteSuggestionComment(id));
    },
    async setSuggestionStatus(id, status, note = '') {
      await mutate('plan', ['suggestions'], () => repository.setSuggestionStatus(id, status, note.trim().slice(0, 300)));
    },
    async approveSuggestion(id, key, songId) {
      if (!songId && (!key || !KEYS.includes(key))) throw new Error('Escolha o tom da música.');
      let created = '';
      await mutate('plan', ['suggestions', 'songs'], async () => {
        created = await repository.approveSuggestion(id, songId ? null : key, songId);
      });
      if (supabase) void notifySuggestionApproved(id);
      return created;
    },
    async deleteSuggestion(id) {
      await mutate('member', ['suggestions'], () => repository.deleteSuggestion(id));
    },
    async updateProfile(nextProfile) {
      authorize('admin');
      await repository.updateProfile(nextProfile);
      await loadUser(profile?.id, false);
    },
    async updateProfilePhoto(photo) {
      if (offlineSavedAt) throw new Error(OFFLINE_EDIT);
      if (!profile?.approved || !supabase) throw new Error('Entre na sua conta para alterar a foto.');
      if (lock.current) throw new Error('Aguarde a alteração em andamento.');
      const actor = profile.id;
      const previous = profile.photoUrl;
      lock.current = true;
      setBusy(true);
      setError(null);
      try {
        const uploaded = photo ? await repository.uploadAvatar(photo) : undefined;
        const nextUrl = uploaded ?? '';
        try {
          await repository.updateMyProfilePhoto(nextUrl);
        } catch (e) {
          if (uploaded) await repository.deleteAvatar(uploaded).catch(() => {});
          throw e;
        }
        if (sessionUser.current === actor) {
          setProfile(current => (current?.id === actor ? { ...current, photoUrl: nextUrl || undefined } : current));
          if (profile.approved && profile.personId) {
            setData(current => ({
              ...current,
              people: current.people.map(person =>
                person.id === profile.personId ? { ...person, accountPhotoUrl: nextUrl || undefined } : person,
              ),
            }));
          }
        }
        if (previous && previous !== nextUrl) await repository.deleteAvatar(previous).catch(() => {});
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useMinistry() {
  const value = useContext(Context);
  if (!value) throw new Error('MinistryProvider ausente.');
  return value;
}
