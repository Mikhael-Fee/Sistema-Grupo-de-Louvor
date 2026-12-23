import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  List,
  Music2,
  Pencil,
  Plus,
  Repeat,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { EmptyState, FormError, Modal, PageHeader } from '../components/ui';
import ProfileAvatar from '../components/ProfileAvatar';
import ServicesCalendar from '../components/ServicesCalendar';
import { SERVICE_CHANGED, useMinistry } from '../context/MinistryContext';
import { useDraft } from '../hooks/useDraft';
import { validateService } from '../lib/validation';
import { getPersonPhoto } from '../lib/avatars';
import { serviceSignature } from '../lib/service-signature';
import { ministryToday } from '../lib/service-calendar';
import { unavailableOn } from '../lib/presence';
import { servicesInMonth, singerKeys } from '../lib/member-profile';
import '../components/member-profile.css';
import { SERVICE_TYPES, type Assignment, type Person, type Service, type SetlistItem, type Song } from '../types';
import { lastPlayedBefore, playedAgo } from '../lib/song-history';
import { findLyricsMatch } from '../lib/lyrics-search';
import { normalizeSearch } from '../lib/music';
import { isPendingChords } from '../lib/suggestions';
import './services.css';

export function formatServiceDate(date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', options);
}

export function newService(date = ministryToday()): Service {
  return {
    id: crypto.randomUUID(),
    date,
    time: '19:00',
    type: SERVICE_TYPES[0],
    notes: '',
    isEvent: false,
    assignments: [],
    repertoire: [],
  };
}

const DRAFT_OUTDATED =
  'Este culto foi alterado depois que você começou a editar. Para ver a versão atual, toque em Cancelar e descarte. Se salvar de novo, o que está aqui substitui a versão atual.';
/** Past services shown at a time. */
const LIST_STEP = 20;
export const MAX_REPEAT_WEEKS = 12;

/** Weekly copies of a new service: same day of the week, time, type, notes and event flag, but no team or songs.
 * Dates that already have a service at the same time are left out. `ids` remembers the identifier given to
 * each date, so saving again after a lost connection updates the same services instead of duplicating them. */
export function weeklyRepeats(service: Service, weeks: number, existing: Service[], ids: Map<string, string> = new Map()): Service[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(service.date)) return [];
  const start = Date.parse(`${service.date}T12:00:00Z`);
  if (Number.isNaN(start)) return [];
  return Array.from({ length: Math.max(0, Math.min(MAX_REPEAT_WEEKS, Math.floor(weeks))) }, (_, index) => {
    const date = new Date(start + (index + 1) * 7 * 86_400_000).toISOString().slice(0, 10);
    const id = ids.get(date) ?? crypto.randomUUID();
    ids.set(date, id);
    return { ...service, id, date, assignments: [], repertoire: [] };
  }).filter(copy => !existing.some(item => item.id !== copy.id && item.date === copy.date && item.time === copy.time));
}

/** The most used service types first, so the usual ones are one tap away. */
export function popularServiceTypes(services: Service[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const type of SERVICE_TYPES) counts.set(type, 0);
  for (const service of services) {
    const type = service.type.trim();
    if (type) counts.set(type, (counts.get(type) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .slice(0, limit)
    .map(([type]) => type);
}

function serviceTypeSuggestions(services: Service[], currentType = ''): string[] {
  return [...new Set([...SERVICE_TYPES, ...services.map(service => service.type), currentType].map(type => type.trim()).filter(Boolean))];
}

export interface TeamPickerDraft {
  selection: Record<string, string>;
  search: string;
  additional?: Record<string, string[]>;
}
export interface RepertoirePickerDraft {
  selection: string[];
  search: string;
}
interface ServiceEditorDraft {
  service: Service;
  /** The service as it was when this draft began, to notice changes made by someone else since. */
  base?: string;
  /** Extra weekly services to create with a new one (0 = do not repeat). */
  repeatWeeks?: number;
  team: TeamPickerDraft;
  showTeamPicker: boolean;
  repertoire?: RepertoirePickerDraft;
  showRepertoirePicker?: boolean;
}

/** The pickers sit inside the form that saves the service: Enter in their search must not submit it. */
function closeKeyboardOnEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  event.currentTarget.blur();
}

/** Keep existing entries intact and append new songs in the order they were selected. */
export function selectedRepertoireItems(selection: string[], service: Service, songs: Song[]): SetlistItem[] {
  const library = new Map(songs.map(song => [song.id, song]));
  const included = new Set(service.repertoire.map(item => item.songId));
  return selection.flatMap(songId => {
    const song = library.get(songId);
    if (!song || included.has(songId)) return [];
    included.add(songId);
    return [{ id: crypto.randomUUID(), songId, key: song.churchKey || song.originalKey, notes: '' }];
  });
}

export function RepertoirePicker({
  service,
  songs,
  value,
  onChange,
  disabled,
}: {
  service: Service;
  songs: Song[];
  value: RepertoirePickerDraft;
  onChange: (value: RepertoirePickerDraft) => void;
  disabled: boolean;
}) {
  const { data } = useMinistry();
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [restedFirst, setRestedFirst] = useState(false);
  const query = normalizeSearch(value.search);
  const lastPlayed = useMemo(() => lastPlayedBefore(data.services, service.date, service.id), [data.services, service.date, service.id]);
  const existing = new Set(service.repertoire.map(item => item.songId));
  const selected = value.selection.filter(
    (id, index, selection) => selection.indexOf(id) === index && !existing.has(id) && songs.some(song => song.id === id),
  );
  const byTitle = (a: Song, b: Song) => a.title.localeCompare(b.title, 'pt-BR') || a.artist.localeCompare(b.artist, 'pt-BR');
  const visible = songs
    .filter(song => tagIds.every(id => song.tagIds.includes(id)))
    .filter(
      song =>
        !query || normalizeSearch(`${song.title} ${song.artist}`).includes(query) || Boolean(findLyricsMatch(song.content, value.search)),
    )
    // Never played ('') comes first, then the ones resting the longest.
    .sort((a, b) => (restedFirst && (lastPlayed.get(a.id) ?? '').localeCompare(lastPlayed.get(b.id) ?? '')) || byTitle(a, b));
  const eligible = visible.filter(song => !existing.has(song.id));
  const allVisibleSelected = eligible.length > 0 && eligible.every(song => selected.includes(song.id));
  function selectVisible() {
    const visibleIds = new Set(eligible.map(song => song.id));
    onChange({
      ...value,
      selection: allVisibleSelected
        ? selected.filter(id => !visibleIds.has(id))
        : [...selected, ...eligible.filter(song => !selected.includes(song.id)).map(song => song.id)],
    });
  }
  return (
    <div className="service-repertoire-picker">
      <label className="field">
        <span>Buscar músicas</span>
        <input
          enterKeyHint="search"
          onKeyDown={closeKeyboardOnEnter}
          placeholder="Título, artista ou trecho da letra"
          value={value.search}
          disabled={disabled}
          onChange={event => onChange({ ...value, search: event.target.value })}
        />
      </label>
      <div className="chips service-song-filters" role="group" aria-label="Filtrar músicas">
        <button
          type="button"
          className={`chip ${restedFirst ? 'active' : ''}`}
          aria-pressed={restedFirst}
          disabled={disabled}
          onClick={() => setRestedFirst(current => !current)}
        >
          <Clock3 size={13} aria-hidden="true" />
          Há mais tempo sem tocar
        </button>
        {data.tags.map(tag => {
          const active = tagIds.includes(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              className={`chip ${active ? 'active' : ''}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => setTagIds(current => (active ? current.filter(id => id !== tag.id) : [...current, tag.id]))}
            >
              <span className="service-tag-dot" style={{ backgroundColor: tag.color }} aria-hidden="true" />
              {tag.name}
            </button>
          );
        })}
      </div>
      <div className="service-batch-toolbar">
        <button type="button" className="button button-ghost" disabled={disabled || !eligible.length} onClick={selectVisible}>
          {allVisibleSelected ? 'Desmarcar visíveis' : 'Selecionar visíveis'}
        </button>
        <span role="status">
          {selected.length} {selected.length === 1 ? 'música selecionada' : 'músicas selecionadas'}
        </span>
        {selected.length > 0 && (
          <button type="button" className="button button-ghost" disabled={disabled} onClick={() => onChange({ ...value, selection: [] })}>
            Limpar seleção
          </button>
        )}
      </div>
      <div className="service-song-options">
        {visible.map(song => {
          const included = existing.has(song.id);
          const checked = included || selected.includes(song.id);
          return (
            <label
              key={song.id}
              className={`service-song-option ${checked ? 'service-song-selected' : ''} ${included ? 'service-song-included' : ''}`}
            >
              <input
                type="checkbox"
                aria-label={`Selecionar ${song.title}`}
                checked={checked}
                disabled={disabled || included}
                onChange={event =>
                  onChange({ ...value, selection: event.target.checked ? [...selected, song.id] : selected.filter(id => id !== song.id) })
                }
              />
              <span>
                <strong>{song.title}</strong>
                <small>{song.artist}</small>
                <small className="service-song-last">{playedAgo(lastPlayed.get(song.id), service.date)}</small>
                {included && <small>Já no repertório</small>}
                {isPendingChords(song) && <small className="service-song-pending">Cifra pendente: adicione antes do ensaio</small>}
                {(() => {
                  const keys = singerKeys(data, service, song.id);
                  return keys.length ? (
                    <small className="service-song-singers">
                      {keys.map(item => `${item.person.name.split(' ')[0]} canta em ${item.key}`).join(' · ')}
                    </small>
                  ) : null;
                })()}
              </span>
              <span className="service-key">{song.churchKey || song.originalKey}</span>
            </label>
          );
        })}
        {!visible.length && <p className="muted service-batch-empty">Nenhuma música corresponde à busca e às etiquetas escolhidas.</p>}
      </div>
      {selected.length > 0 && (
        <p className="muted service-repertoire-selection">
          A ordem dos cliques será a ordem das músicas no repertório. Você pode reorganizar depois.
        </p>
      )}
    </div>
  );
}

export function teamPickerFromAssignments(assignments: Assignment[]): TeamPickerDraft {
  const selection: Record<string, string> = {};
  const additional: Record<string, string[]> = {};
  for (const assignment of assignments) {
    if (!selection[assignment.personId]) selection[assignment.personId] = assignment.function;
    else if (selection[assignment.personId] !== assignment.function) {
      additional[assignment.personId] = [...new Set([...(additional[assignment.personId] || []), assignment.function])];
    }
  }
  return { selection, additional, search: '' };
}

export function selectedTeamAssignments(
  selection: Record<string, string>,
  service: Service,
  people: Person[],
  additional: Record<string, string[]> = {},
  includeCurrent = false,
): Assignment[] {
  return Object.entries(selection).flatMap(([personId, personFunction]) => {
    const person = people.find(item => item.id === personId);
    if (!person?.functions.includes(personFunction)) return [];
    return [...new Set([personFunction, ...(additional[personId] || [])])].flatMap(selectedFunction => {
      if (!person.functions.includes(selectedFunction)) return [];
      const current = service.assignments.find(item => item.personId === personId && item.function === selectedFunction);
      // Archived people remain in existing scales, but cannot receive new assignments.
      if (person.active === false && !current) return [];
      if (current && !includeCurrent) return [];
      return [{ id: current?.id || crypto.randomUUID(), personId, function: selectedFunction }];
    });
  });
}

export function restoreTeamPickerDraft(draft: TeamPickerDraft, service: Service, people: Person[]): TeamPickerDraft {
  if (draft.additional) return draft;
  // Earlier drafts only held additions; keep the saved team when upgrading that draft.
  return {
    ...teamPickerFromAssignments([...service.assignments, ...selectedTeamAssignments(draft.selection, service, people)]),
    search: draft.search,
  };
}

export function mergeTeamAssignments(current: Assignment[], additions: Assignment[], people: Person[]): Assignment[] {
  const signatures = new Set(current.map(item => `${item.personId}:${item.function}`));
  const unique = additions
    .filter(item => {
      const signature = `${item.personId}:${item.function}`;
      if (
        signatures.has(signature) ||
        !people.some(person => person.id === item.personId && person.active !== false && person.functions.includes(item.function))
      )
        return false;
      signatures.add(signature);
      return true;
    })
    .map(item => ({ ...item, id: crypto.randomUUID() }));
  return [...current, ...unique];
}

export function previousTeamService(service: Service, services: Service[]) {
  return services
    .filter(item => item.id !== service.id && item.assignments.length && `${item.date}T${item.time}` < `${service.date}T${service.time}`)
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))[0];
}

export function TeamPicker({
  service,
  people,
  value,
  onChange,
  disabled,
  editExisting = false,
}: {
  service: Service;
  people: Person[];
  value: TeamPickerDraft;
  onChange: (value: TeamPickerDraft) => void;
  disabled: boolean;
  editExisting?: boolean;
}) {
  const { data } = useMinistry();
  const query = value.search.trim().toLocaleLowerCase('pt-BR');
  const availableFunctions = (person: Person) => {
    if (person.active === false)
      return editExisting
        ? person.functions.filter(personFunction =>
            service.assignments.some(item => item.personId === person.id && item.function === personFunction),
          )
        : [];
    return editExisting
      ? person.functions
      : person.functions.filter(
          personFunction => !service.assignments.some(item => item.personId === person.id && item.function === personFunction),
        );
  };
  const visible = people
    .filter(person => person.active !== false || (editExisting && service.assignments.some(item => item.personId === person.id)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    .filter(person => !query || `${person.name} ${person.email} ${person.functions.join(' ')}`.toLocaleLowerCase('pt-BR').includes(query));
  const eligible = visible.filter(person => availableFunctions(person).length);
  const selected = people.filter(person => availableFunctions(person).includes(value.selection[person.id])).length;
  const allVisibleSelected =
    eligible.length > 0 && eligible.every(person => availableFunctions(person).includes(value.selection[person.id]));
  function selectVisible() {
    const selection = { ...value.selection };
    const additional = { ...value.additional };
    for (const person of eligible) {
      if (allVisibleSelected) {
        delete selection[person.id];
        delete additional[person.id];
      } else if (!availableFunctions(person).includes(selection[person.id])) selection[person.id] = availableFunctions(person)[0];
    }
    onChange({ ...value, selection, additional });
  }
  return (
    <div className="service-team-picker">
      <label className="field service-team-search">
        <span className="service-picker-sr-only">Buscar pessoas</span>
        <Search size={18} aria-hidden="true" />
        <input
          enterKeyHint="search"
          onKeyDown={closeKeyboardOnEnter}
          type="search"
          placeholder="Buscar pessoa ou função"
          value={value.search}
          disabled={disabled}
          onChange={event => onChange({ ...value, search: event.target.value })}
        />
      </label>
      <div className="service-batch-toolbar">
        <button type="button" className="button button-ghost" disabled={disabled || !eligible.length} onClick={selectVisible}>
          {allVisibleSelected ? 'Desmarcar visíveis' : 'Selecionar visíveis'}
        </button>
        <span role="status">
          {selected} {selected === 1 ? 'selecionado' : 'selecionados'}
        </span>
        {selected > 0 && (
          <button
            type="button"
            className="button button-ghost"
            disabled={disabled}
            onClick={() => onChange({ ...value, selection: {}, additional: {} })}
          >
            Limpar seleção
          </button>
        )}
      </div>
      <div className="service-batch-list">
        {visible.map(person => {
          const functions = availableFunctions(person);
          const checked = functions.includes(value.selection[person.id]);
          return (
            <div key={person.id} className={`service-batch-person ${checked ? 'service-batch-selected' : ''}`}>
              <label className="service-batch-check">
                <input
                  type="checkbox"
                  aria-label={`Selecionar ${person.name}`}
                  checked={checked}
                  disabled={disabled || !functions.length}
                  onChange={event => {
                    const selection = { ...value.selection };
                    const additional = { ...value.additional };
                    if (event.target.checked) selection[person.id] = functions[0];
                    else {
                      delete selection[person.id];
                      delete additional[person.id];
                    }
                    onChange({ ...value, selection, additional });
                  }}
                />
                <ProfileAvatar
                  name={person.name}
                  photoUrl={getPersonPhoto(person)}
                  size={36}
                  className="service-picker-avatar"
                  decorative
                />
                <span className="service-batch-identity">
                  <strong>{person.name}</strong>
                  <small>{person.functions.join(' · ') || 'Sem função'}</small>
                  {person.active === false && <small className="service-batch-archived">Fora da equipe ativa</small>}
                  {person.active !== false &&
                    (() => {
                      const count = servicesInMonth(data.services, person.id, service.date, service.id);
                      const level = count === 0 ? 'low' : count >= 3 ? 'high' : 'mid';
                      return (
                        <small className={`service-batch-month service-batch-month-${level}`}>
                          {count === 0 ? 'Nenhuma escala neste mês' : `${count}× neste mês`}
                        </small>
                      );
                    })()}
                  {(() => {
                    const away = unavailableOn(data, person.id, service.date);
                    return away ? (
                      <small className="service-batch-unavailable">Indisponível neste dia{away.note ? `: ${away.note}` : ''}</small>
                    ) : null;
                  })()}
                </span>
              </label>
              {functions.length ? (
                checked && (
                  <select
                    aria-label={`Função de ${person.name}`}
                    disabled={disabled || !checked}
                    value={checked ? value.selection[person.id] : functions[0]}
                    onChange={event =>
                      onChange({
                        ...value,
                        selection: { ...value.selection, [person.id]: event.target.value },
                        additional: {
                          ...value.additional,
                          [person.id]: (value.additional?.[person.id] || []).filter(item => item !== event.target.value),
                        },
                      })
                    }
                  >
                    {functions.map(personFunction => (
                      <option key={personFunction}>{personFunction}</option>
                    ))}
                  </select>
                )
              ) : (
                <span className="badge">{person.functions.length ? 'Já na escala' : 'Sem função'}</span>
              )}
              {editExisting && checked && functions.length > 1 && (
                <details className="service-batch-functions">
                  <summary>
                    {value.additional?.[person.id]?.length
                      ? `${value.additional[person.id].length + 1} funções selecionadas`
                      : 'Outras funções'}
                  </summary>
                  <div>
                    {functions
                      .filter(item => item !== value.selection[person.id])
                      .map(personFunction => (
                        <label key={personFunction}>
                          <input
                            type="checkbox"
                            aria-label={`Também ${person.name} em ${personFunction}`}
                            checked={value.additional?.[person.id]?.includes(personFunction) || false}
                            disabled={disabled}
                            onChange={event => {
                              const additions = new Set(value.additional?.[person.id] || []);
                              if (event.target.checked) additions.add(personFunction);
                              else additions.delete(personFunction);
                              onChange({ ...value, additional: { ...value.additional, [person.id]: [...additions] } });
                            }}
                          />
                          {personFunction}
                        </label>
                      ))}
                  </div>
                </details>
              )}
            </div>
          );
        })}
        {!visible.length && <p className="muted service-batch-empty">Nenhuma pessoa encontrada. Experimente outro nome ou função.</p>}
      </div>
    </div>
  );
}

export function ServiceForm({
  initial,
  onSave,
  onCancel,
  busy,
  datePrefill,
}: {
  initial: Service;
  onSave: (service: Service, repeats?: Service[]) => Promise<void>;
  onCancel: () => void;
  busy: boolean;
  datePrefill?: string;
}) {
  const { data } = useMinistry();
  const existing = data.services.some(service => service.id === initial.id);
  const {
    draft: editor,
    setDraft: setEditor,
    discardDraft,
    hasDraft,
  } = useDraft<ServiceEditorDraft>(`service:${existing ? initial.id : 'new'}`, {
    service: initial,
    base: serviceSignature(initial),
    team: teamPickerFromAssignments(initial.assignments),
    showTeamPicker: false,
  });
  // A calendar date wins over an older new-service draft; its other fields remain intact.
  useEffect(() => {
    if (datePrefill && !existing) setEditor(current => ({ ...current, service: { ...current.service, date: datePrefill } }));
  }, [datePrefill, existing, setEditor]);
  const draft = editor.service;
  const setDraft = (service: Service) => setEditor(current => ({ ...current, service }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const typeSuggestionsId = useId();
  const typeHintId = useId();
  const types = serviceTypeSuggestions(data.services, initial.type);
  const lock = useRef(false);
  const repeatIds = useRef(new Map<string, string>());
  const previousService = previousTeamService(draft, data.services);
  const team = restoreTeamPickerDraft(editor.team, draft, data.people);
  const selectedAssignments = selectedTeamAssignments(team.selection, draft, data.people, team.additional, true);
  const activeAssignments = editor.showTeamPicker ? selectedAssignments : draft.assignments;
  const repertoire = editor.repertoire || { selection: [], search: '' };
  const selectedSongs = repertoire.selection.filter(
    (id, index, selection) =>
      selection.indexOf(id) === index && data.songs.some(song => song.id === id) && !draft.repertoire.some(item => item.songId === id),
  );
  const repertoireCount = draft.repertoire.length + (editor.showRepertoirePicker ? selectedSongs.length : 0);
  function applyTeam(assignments: Assignment[]) {
    setEditor(current => ({
      ...current,
      service: { ...current.service, assignments },
      team: teamPickerFromAssignments(assignments),
      showTeamPicker: false,
    }));
  }
  function applyRepertoire() {
    setEditor(current => ({
      ...current,
      service: {
        ...current.service,
        repertoire: [
          ...current.service.repertoire,
          ...selectedRepertoireItems(current.repertoire?.selection || [], current.service, data.songs),
        ],
      },
      repertoire: { selection: [], search: '' },
      showRepertoirePicker: false,
    }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || busy) return;
    const cleaned = {
      ...draft,
      isEvent: draft.isEvent === true,
      assignments: activeAssignments,
      repertoire: editor.showRepertoirePicker
        ? [...draft.repertoire, ...selectedRepertoireItems(selectedSongs, draft, data.songs)]
        : draft.repertoire,
      type: draft.type.trim(),
      notes: draft.notes.trim(),
    };
    const validationError = validateService(cleaned, data);
    if (validationError) {
      setError(validationError);
      return;
    }
    const current = data.services.find(service => service.id === initial.id);
    if (current && editor.base && serviceSignature(current) !== editor.base) {
      // The warning comes once; saving again is the person's decision to keep this draft.
      setEditor(value => ({ ...value, base: serviceSignature(current) }));
      setError(DRAFT_OUTDATED);
      return;
    }
    lock.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(cleaned, existing ? [] : weeklyRepeats(cleaned, editor.repeatWeeks || 0, data.services, repeatIds.current));
      discardDraft();
    } catch (caught) {
      if (caught instanceof Error && caught.message === SERVICE_CHANGED) {
        // Already warned: the next save keeps this draft.
        setEditor(value => ({ ...value, base: undefined }));
        setError(DRAFT_OUTDATED);
      } else setError(caught instanceof Error ? caught.message : 'Não foi possível salvar o culto. Tente novamente.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  const typeChips = popularServiceTypes(data.services, 5);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.date);
  const dayLabel = validDate ? formatServiceDate(draft.date, { weekday: 'long', day: 'numeric', month: 'long' }) : 'Escolha a data';
  const disabled = busy || saving;
  const repeatWeeks = existing ? 0 : editor.repeatWeeks || 0;
  const repeats = weeklyRepeats(draft, repeatWeeks, data.services, repeatIds.current);
  const skippedRepeats = repeatWeeks - repeats.length;
  // Migration 014 resets the answers when an upcoming service changes date or time.
  const stored = data.services.find(service => service.id === initial?.id);
  const asksAgain = Boolean(
    stored?.assignments.some(item => item.rescheduled !== undefined) &&
      (stored.date !== draft.date || stored.time !== draft.time) &&
      draft.date >= ministryToday(),
  );
  return (
    <form onSubmit={submit} className="service-form">
      <div className="service-form-columns">
        <div className="service-form-main">
          <section className="service-form-preview" aria-label="Prévia do culto">
            <div className="member-hero-cover" aria-hidden="true" />
            <div className="service-form-preview-body">
              <div className="service-form-preview-date" aria-hidden="true">
                <strong>{validDate ? draft.date.slice(8, 10) : '--'}</strong>
                <span>{validDate ? formatServiceDate(draft.date, { month: 'short' }).replace('.', '') : ''}</span>
              </div>
              <div className="service-form-preview-text">
                <strong>{draft.type.trim() || 'Novo culto'}</strong>
                <span>
                  {dayLabel}
                  {draft.time ? ` · ${draft.time}` : ''}
                </span>
              </div>
              {draft.isEvent && (
                <span className="badge service-event-badge">
                  <Sparkles size={12} aria-hidden="true" /> Evento
                </span>
              )}
            </div>
          </section>
          {hasDraft && (
            <p className="service-draft-status" role="status">
              Rascunho guardado nesta aba. Você pode sair e continuar depois.
            </p>
          )}
          <h3 className="service-step">
            <span aria-hidden="true">1</span> Quando e qual culto
          </h3>
          <div className="form-grid service-form-when">
            <label className="field">
              <span>Data</span>
              <input
                type="date"
                required
                value={draft.date}
                disabled={disabled}
                onChange={e => setDraft({ ...draft, date: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Horário</span>
              <input
                type="time"
                required
                value={draft.time}
                disabled={disabled}
                onChange={e => setDraft({ ...draft, time: e.target.value })}
              />
            </label>
            {asksAgain && (
              <p className="service-form-full service-form-asks-again" role="status">
                Ao salvar com nova data ou horário, a equipe já escalada recebe um pedido para confirmar de novo.
              </p>
            )}
            <label className="field service-form-full">
              <span>Tipo de culto</span>
              <input
                aria-label="Tipo de culto"
                aria-describedby={typeHintId}
                list={typeSuggestionsId}
                required
                maxLength={100}
                value={draft.type}
                placeholder="Ex.: Santa Ceia ou Culto de Louvor"
                disabled={disabled}
                onChange={e => setDraft({ ...draft, type: e.target.value })}
              />
              <datalist id={typeSuggestionsId}>
                {types.map(type => (
                  <option key={type} value={type} />
                ))}
              </datalist>
              <small id={typeHintId}>Toque numa sugestão ou escreva a temática. O nome novo fica salvo para os próximos cultos.</small>
            </label>
            <div className="chips service-type-chips service-form-full" aria-label="Tipos mais usados">
              {typeChips.map(type => (
                <button
                  key={type}
                  type="button"
                  className={`chip ${draft.type.trim() === type ? 'active' : ''}`}
                  aria-pressed={draft.type.trim() === type}
                  disabled={disabled}
                  onClick={() => setDraft({ ...draft, type })}
                >
                  {type}
                </button>
              ))}
            </div>
            <label className="service-event-switch service-form-full">
              <Sparkles size={18} aria-hidden="true" />
              <span>
                <strong>É um evento</strong>
                <small>Destaca este encontro no calendário.</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={draft.isEvent === true}
                disabled={disabled}
                onChange={e => setDraft({ ...draft, isEvent: e.target.checked })}
              />
            </label>
            {!existing && (
              <div className={`service-repeat service-form-full ${repeatWeeks ? 'is-on' : ''}`}>
                <label className="service-event-switch">
                  <Repeat size={18} aria-hidden="true" />
                  <span>
                    <strong>Repetir toda semana</strong>
                    <small>Cria os próximos cultos no mesmo dia e horário, sem equipe e sem músicas.</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={repeatWeeks > 0}
                    disabled={disabled}
                    onChange={e => setEditor(current => ({ ...current, repeatWeeks: e.target.checked ? 4 : 0 }))}
                  />
                </label>
                {repeatWeeks > 0 && (
                  <div className="service-repeat-body">
                    <label className="service-repeat-count">
                      <span>Criar mais</span>
                      <select
                        aria-label="Quantas semanas repetir"
                        value={repeatWeeks}
                        disabled={disabled}
                        onChange={e => setEditor(current => ({ ...current, repeatWeeks: Number(e.target.value) }))}
                      >
                        {Array.from({ length: MAX_REPEAT_WEEKS }, (_, index) => index + 1).map(weeks => (
                          <option key={weeks} value={weeks}>
                            {weeks}
                          </option>
                        ))}
                      </select>
                      <span>{repeatWeeks === 1 ? 'semana' : 'semanas'}</span>
                    </label>
                    {repeats.length > 0 && (
                      <ul className="service-repeat-dates" aria-label="Datas que também serão criadas">
                        {repeats.map(copy => (
                          <li key={copy.date}>
                            {Number(copy.date.slice(8, 10))} {formatServiceDate(copy.date, { month: 'short' }).replace('.', '')}
                          </li>
                        ))}
                      </ul>
                    )}
                    {skippedRepeats > 0 && (
                      <small className="muted">
                        {skippedRepeats === 1 ? '1 data já tem culto' : `${skippedRepeats} datas já têm culto`} neste horário e{' '}
                        {skippedRepeats === 1 ? 'será pulada' : 'serão puladas'}.
                      </small>
                    )}
                  </div>
                )}
              </div>
            )}
            <label className="field service-form-full">
              <span>
                Observações <span className="muted">(opcional)</span>
              </span>
              <textarea
                rows={3}
                placeholder="Orientações para a equipe, tema ou detalhes do culto…"
                value={draft.notes}
                disabled={disabled}
                onChange={e => setDraft({ ...draft, notes: e.target.value })}
              />
            </label>
          </div>
        </div>
        <div className="service-form-side">
          <fieldset className="service-editor-team">
            <legend className="service-step">
              <span aria-hidden="true">2</span> Equipe <span className="badge">{activeAssignments.length}</span>
            </legend>
            {activeAssignments.length > 0 ? (
              <ul className="service-editor-assignments">
                {activeAssignments.map(assignment => {
                  const person = data.people.find(item => item.id === assignment.personId);
                  return (
                    <li key={assignment.id}>
                      <div className="service-editor-person">
                        <ProfileAvatar
                          name={person?.name || 'Pessoa indisponível'}
                          photoUrl={getPersonPhoto(person)}
                          size={34}
                          className="service-editor-avatar"
                          decorative
                        />
                        <span>
                          <strong>{person?.name || 'Pessoa indisponível'}</strong>
                          <small>{assignment.function}</small>
                        </span>
                      </div>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Remover ${person?.name || 'pessoa'} da escala em edição`}
                        disabled={disabled}
                        onClick={() => applyTeam(activeAssignments.filter(item => item.id !== assignment.id))}
                      >
                        <X size={16} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              !editor.showTeamPicker && (
                <p className="service-editor-empty">
                  <Users size={18} aria-hidden="true" />
                  {data.people.length ? 'Ninguém escalado ainda.' : 'Cadastre as pessoas e suas funções na equipe para montar a escala.'}
                </p>
              )
            )}
            <div className="service-editor-team-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={disabled || !data.people.length}
                aria-expanded={editor.showTeamPicker}
                onClick={() =>
                  editor.showTeamPicker ? applyTeam(selectedAssignments) : setEditor(current => ({ ...current, showTeamPicker: true }))
                }
              >
                <Users size={16} />{' '}
                {editor.showTeamPicker ? 'Concluir seleção' : draft.assignments.length ? 'Editar equipe' : 'Selecionar equipe'}
              </button>
              {previousService && (
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={disabled}
                  title={`${previousService.type} · ${formatServiceDate(previousService.date)}`}
                  onClick={() => applyTeam(mergeTeamAssignments(activeAssignments, previousService.assignments, data.people))}
                >
                  <Copy size={15} /> Reutilizar última escala
                </button>
              )}
            </div>
            {editor.showTeamPicker && (
              <>
                <TeamPicker
                  service={draft}
                  people={data.people}
                  value={team}
                  editExisting
                  disabled={disabled}
                  onChange={team => setEditor(current => ({ ...current, team }))}
                />
                <div className="service-batch-add">
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={disabled}
                    onClick={() => applyTeam(selectedAssignments)}
                  >
                    Aplicar equipe ({selectedAssignments.length})
                  </button>
                </div>
              </>
            )}
          </fieldset>
          <fieldset className="service-editor-team service-editor-repertoire">
            <legend className="service-step">
              <span aria-hidden="true">3</span> Repertório <span className="badge">{repertoireCount}</span>
            </legend>
            {draft.repertoire.length > 0 ? (
              <ol className="service-editor-song-list">
                {draft.repertoire.map((item, index) => {
                  const song = data.songs.find(candidate => candidate.id === item.songId);
                  return (
                    <li key={item.id}>
                      <span className="service-editor-song-number" aria-hidden="true">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="service-editor-song-text">
                        <strong>{song?.title || 'Música indisponível'}</strong>
                        <small>
                          {song?.artist || ''}
                          {item.notes ? `${song?.artist ? ' · ' : ''}${item.notes}` : ''}
                        </small>
                      </span>
                      <span className="service-key" aria-label={`Tom ${item.key}`}>
                        {item.key}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Remover ${song?.title || 'música'} do repertório em edição`}
                        disabled={disabled}
                        onClick={() => setDraft({ ...draft, repertoire: draft.repertoire.filter(candidate => candidate.id !== item.id) })}
                      >
                        <X size={16} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            ) : (
              !editor.showRepertoirePicker && (
                <p className="service-editor-empty">
                  <Music2 size={18} aria-hidden="true" />
                  {data.songs.length
                    ? 'Nenhuma música ainda. Escolha várias de uma vez; dá para reorganizar depois.'
                    : 'Cadastre as músicas na biblioteca para montar o repertório.'}
                </p>
              )
            )}
            <div className="service-editor-team-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={disabled || !data.songs.length}
                aria-expanded={!!editor.showRepertoirePicker}
                onClick={() =>
                  editor.showRepertoirePicker
                    ? applyRepertoire()
                    : setEditor(current => ({
                        ...current,
                        showRepertoirePicker: true,
                        repertoire: current.repertoire || { selection: [], search: '' },
                      }))
                }
              >
                <Music2 size={16} /> {editor.showRepertoirePicker ? 'Concluir seleção de músicas' : 'Selecionar músicas'}
              </button>
            </div>
            {editor.showRepertoirePicker && (
              <>
                <RepertoirePicker
                  service={draft}
                  songs={data.songs}
                  value={repertoire}
                  disabled={disabled}
                  onChange={repertoire => setEditor(current => ({ ...current, repertoire }))}
                />
                <div className="service-batch-add">
                  <button type="button" className="button button-secondary" disabled={disabled} onClick={applyRepertoire}>
                    Aplicar músicas ({selectedSongs.length})
                  </button>
                </div>
              </>
            )}
          </fieldset>
        </div>
      </div>
      <div className="service-form-footer">
        <FormError error={error} />
        <div className="service-form-footer-row">
          <p className="service-form-summary" aria-live="polite">
            <span>
              <Users size={14} aria-hidden="true" /> {activeAssignments.length} {activeAssignments.length === 1 ? 'pessoa' : 'pessoas'}
            </span>
            <span>
              <Music2 size={14} aria-hidden="true" /> {repertoireCount} {repertoireCount === 1 ? 'música' : 'músicas'}
            </span>
            {repeats.length > 0 && (
              <span>
                <Repeat size={14} aria-hidden="true" /> +{repeats.length} {repeats.length === 1 ? 'culto' : 'cultos'}
              </span>
            )}
          </p>
          {discarding ? (
            // The keys keep React from turning "Continuar editando" into the submit button mid-click.
            <div key="discard" className="form-actions" role="group" aria-label="Descartar o que você preencheu?">
              <p className="service-form-discard">Descartar o que você preencheu?</p>
              <button type="button" className="button button-secondary" autoFocus onClick={() => setDiscarding(false)}>
                Continuar editando
              </button>
              <button
                type="button"
                className="button button-danger"
                onClick={() => {
                  discardDraft();
                  onCancel();
                }}
              >
                Descartar
              </button>
            </div>
          ) : (
            <div key="save" className="form-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={disabled}
                onClick={() => (hasDraft ? setDiscarding(true) : onCancel())}
              >
                Cancelar
              </button>
              <button className="button button-primary" disabled={disabled}>
                {saving ? 'Salvando…' : repeats.length ? `Salvar ${repeats.length + 1} cultos` : 'Salvar culto'}
              </button>
            </div>
          )}
        </div>
      </div>
    </form>
  );
}

const VIEW_KEY = 'candeia.services.view';

/** "Hoje", "Amanhã", "Em 5 dias" for the next two weeks; nothing after that. */
export function relativeDay(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Amanhã';
  if (days > 1 && days <= 14) return `Em ${days} dias`;
  return '';
}

export default function ServicesPage() {
  const { data, profile, canPlan, busy, saveService, presenceEnabled } = useMinistry();
  const [view, setViewState] = useState<'list' | 'calendar'>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'calendar' ? 'calendar' : 'list';
    } catch {
      return 'list';
    }
  });
  function setView(next: 'list' | 'calendar') {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* only a convenience */
    }
  }
  const [month, setMonth] = useState(() => ministryToday().slice(0, 7));
  const [filter, setFilter] = useState<'upcoming' | 'past' | 'all'>('upcoming');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [listLimit, setListLimit] = useState(LIST_STEP);
  const [showFilters, setShowFilters] = useState(false);
  const [editing, setEditing] = useState<Service | null>(null);
  const [datePrefill, setDatePrefill] = useState<string | undefined>();
  function createService(date?: string) {
    setDatePrefill(date);
    setEditing(newService(date));
  }
  // "Novo culto" on the home page opens the form directly.
  const [params, setParams] = useSearchParams();
  const wantsNew = params.get('novo') === '1';
  useEffect(() => {
    if (!wantsNew) return;
    setParams(
      current => {
        const next = new URLSearchParams(current);
        next.delete('novo');
        return next;
      },
      { replace: true },
    );
    if (canPlan) createService();
  }, [wantsNew, canPlan, setParams]);
  // Today's service stays under "Próximos" while it is happening, as on the home page.
  const isUpcoming = (service: Service) => service.date >= ministryToday();
  const upcoming = data.services.filter(isUpcoming);
  const past = data.services.filter(service => !isUpcoming(service));
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const matchesSearch = (service: Service) =>
    (!typeFilter || service.type === typeFilter) &&
    (!query ||
      `${service.type} ${service.notes} ${formatServiceDate(service.date)} ${service.date}`.toLocaleLowerCase('pt-BR').includes(query));
  const filtered = data.services
    .filter(
      service =>
        (filter === 'all' || (filter === 'upcoming' ? isUpcoming(service) : !isUpcoming(service))) &&
        (!typeFilter || service.type === typeFilter) &&
        (!query ||
          `${service.type} ${service.notes} ${formatServiceDate(service.date)} ${service.date}`.toLocaleLowerCase('pt-BR').includes(query)),
    )
    .sort((a, b) =>
      filter === 'past'
        ? `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`)
        : `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`),
    );
  const shownServices = filter === 'upcoming' ? filtered : filtered.slice(0, listLimit);
  const types = serviceTypeSuggestions(data.services);
  const activeFilters = (query ? 1 : 0) + (typeFilter ? 1 : 0);
  const today = ministryToday();
  return (
    <>
      <PageHeader
        eyebrow="PLANEJAMENTO"
        title="Cultos"
        description="Cada encontro, preparado com propósito."
        action={
          canPlan && (
            <button className="button button-primary" onClick={() => createService()} disabled={busy}>
              <Plus size={18} /> Novo culto
            </button>
          )
        }
      />
      <div className="services-view-switch" aria-label="Visualização dos cultos">
        <button
          type="button"
          className={`button ${view === 'list' ? 'button-primary' : 'button-secondary'}`}
          aria-pressed={view === 'list'}
          onClick={() => setView('list')}
        >
          <List size={17} /> Lista
        </button>
        <button
          type="button"
          className={`button ${view === 'calendar' ? 'button-primary' : 'button-secondary'}`}
          aria-pressed={view === 'calendar'}
          onClick={() => setView('calendar')}
        >
          <CalendarDays size={17} /> Calendário
        </button>
        <button
          type="button"
          className={`button button-secondary services-filters-toggle ${activeFilters ? 'has-filters' : ''}`}
          aria-expanded={showFilters}
          aria-controls="services-filter-panel"
          onClick={() => setShowFilters(open => !open)}
        >
          <SlidersHorizontal size={17} /> Filtros
          {activeFilters > 0 && (
            <>
              <span className="services-filters-count" aria-hidden="true">
                {activeFilters}
              </span>
              <span className="sr-only">
                , {activeFilters} {activeFilters === 1 ? 'filtro ativo' : 'filtros ativos'}
              </span>
            </>
          )}
        </button>
      </div>
      <div id="services-filter-panel" className={`toolbar services-toolbar ${showFilters ? 'is-open' : ''}`}>
        <div className="services-filters">
          <label className="services-search">
            <Search size={18} />
            <input aria-label="Buscar cultos" placeholder="Buscar culto…" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <select aria-label="Filtrar por tipo de culto" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <option value="">Todos os tipos</option>
            {types.map(type => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </div>
      </div>
      {view === 'list' && (
        <div className="chips services-period" aria-label="Período da lista">
          {(
            [
              { value: 'upcoming', label: `Próximos (${upcoming.length})` },
              { value: 'past', label: `Anteriores (${past.length})` },
              { value: 'all', label: 'Todos' },
            ] as const
          ).map(item => (
            <button
              key={item.value}
              className={`chip ${filter === item.value ? 'active' : ''}`}
              aria-pressed={filter === item.value}
              onClick={() => {
                setFilter(item.value);
                setListLimit(LIST_STEP);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {view === 'calendar' ? (
        <ServicesCalendar
          month={month}
          onMonthChange={setMonth}
          services={data.services}
          visibleServices={data.services.filter(matchesSearch)}
          canCreate={profile?.approved === true && profile.role === 'admin'}
          busy={busy}
          onCreate={createService}
        />
      ) : filtered.length ? (
        <div className="services-list">
          {shownServices.map(service => {
            const upcomingService = isUpcoming(service);
            const people = service.assignments
              .map(item => data.people.find(person => person.id === item.personId))
              .filter((person, index, all): person is Person => Boolean(person) && all.indexOf(person) === index);
            const confirmed = service.assignments.filter(item => item.status === 'confirmed').length;
            const when = relativeDay(service.date, today);
            return (
              <article className={`card services-card ${upcomingService ? '' : 'services-card-past'}`} key={service.id}>
                <div className="services-date" aria-label={formatServiceDate(service.date)}>
                  <strong>{service.date.slice(8, 10)}</strong>
                  <span>{formatServiceDate(service.date, { month: 'short' }).replace('.', '')}</span>
                </div>
                <div className="services-card-content">
                  <div className="services-card-title">
                    <Link to={`/cultos/${service.id}`} className="services-card-link">
                      <h2>{service.type}</h2>
                    </Link>
                    {service.isEvent && (
                      <span className="badge service-event-badge">
                        <Sparkles size={12} /> Evento
                      </span>
                    )}
                    {!upcomingService && <span className="badge">Realizado</span>}
                  </div>
                  <p className="services-when">
                    <span className="services-weekday">{formatServiceDate(service.date, { weekday: 'long' })}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      <Clock3 size={13} aria-hidden="true" /> {service.time}
                    </span>
                    {upcomingService && when && <span className="services-soon">{when}</span>}
                  </p>
                  <div className="services-meta">
                    {people.length > 0 && (
                      <span className="services-avatars" aria-hidden="true">
                        {people.slice(0, 4).map(person => (
                          <ProfileAvatar
                            key={person.id}
                            name={person.name}
                            photoUrl={getPersonPhoto(person)}
                            size={26}
                            className="services-avatar"
                            decorative
                          />
                        ))}
                        {people.length > 4 && <span className="services-avatar services-avatar-more">+{people.length - 4}</span>}
                      </span>
                    )}
                    <span className="services-team-count">
                      <Users size={14} aria-hidden="true" /> {service.assignments.length} na equipe
                    </span>
                    <span>
                      <Music2 size={14} aria-hidden="true" /> {service.repertoire.length} músicas
                    </span>
                    {presenceEnabled && upcomingService && service.assignments.length > 0 && (
                      <span className={`services-presence ${confirmed === service.assignments.length ? 'services-presence-full' : ''}`}>
                        {confirmed === service.assignments.length ? (
                          <Check size={13} aria-hidden="true" />
                        ) : (
                          <Clock3 size={13} aria-hidden="true" />
                        )}{' '}
                        {confirmed} de {service.assignments.length} confirmados
                      </span>
                    )}
                  </div>
                  {service.notes && <p className="services-note">{service.notes}</p>}
                </div>
                <div className="services-card-actions">
                  {canPlan && (
                    <button
                      className="icon-button"
                      title="Editar culto"
                      aria-label={`Editar ${service.type} de ${formatServiceDate(service.date)}`}
                      onClick={() => {
                        setDatePrefill(undefined);
                        setEditing(service);
                      }}
                      disabled={busy}
                    >
                      <Pencil size={17} />
                    </button>
                  )}
                  <Link className="icon-button services-open" to={`/cultos/${service.id}`} aria-label="Ver culto" title="Ver culto">
                    <ChevronRight size={20} />
                  </Link>
                </div>
              </article>
            );
          })}
          {shownServices.length < filtered.length && (
            <button
              type="button"
              className="button button-secondary services-more"
              onClick={() => setListLimit(limit => limit + LIST_STEP)}
            >
              Ver mais cultos ({filtered.length - shownServices.length})
            </button>
          )}
        </div>
      ) : (
        <EmptyState
          title={
            query || typeFilter
              ? 'Nenhum culto encontrado'
              : filter === 'past'
                ? 'Ainda não há cultos anteriores'
                : filter === 'upcoming' && past.length
                  ? 'Nenhum culto marcado daqui para frente'
                  : 'Um novo encontro começa aqui'
          }
          description={
            query || typeFilter
              ? 'Experimente outro termo ou altere os filtros.'
              : filter === 'past'
                ? 'Os cultos realizados aparecerão nesta lista.'
                : 'Prepare a equipe e o repertório do próximo culto.'
          }
          action={
            !query && !typeFilter ? (
              <div className="services-empty-actions">
                {canPlan && filter !== 'past' && (
                  <button className="button button-primary" onClick={() => createService()} disabled={busy}>
                    <Plus size={18} /> Criar culto
                  </button>
                )}
                {filter === 'upcoming' && past.length > 0 && (
                  <button className="button button-secondary" onClick={() => setFilter('past')}>
                    Ver cultos anteriores
                  </button>
                )}
              </div>
            ) : undefined
          }
        />
      )}
      {editing && (
        <Modal
          wide
          className="modal-sheet service-sheet"
          title={data.services.some(service => service.id === editing.id) ? 'Editar culto' : 'Novo culto'}
          onClose={() => {
            if (!busy) setEditing(null);
          }}
        >
          <ServiceForm
            initial={editing}
            datePrefill={datePrefill}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSave={async (service, repeats) => {
              await saveService(service, repeats);
              setEditing(null);
            }}
          />
        </Modal>
      )}
    </>
  );
}
