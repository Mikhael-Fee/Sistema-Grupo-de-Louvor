import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  Check,
  Download,
  ExternalLink,
  ListFilter,
  LoaderCircle,
  Music2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { EmptyState, FormError, Modal, PageHeader } from '../components/ui';
import HelpTip from '../components/HelpTip';
import CifraPdfPicker from '../components/CifraPdfPicker';
import CifraPdfBatchDialog from '../components/CifraPdfBatchDialog';
import SourceKeyConfirmation from '../components/song-editor/SourceKeyConfirmation';
import KeyRepair from '../components/song-editor/KeyRepair';
import SongTagPicker from '../components/song-editor/SongTagPicker';
import SongVideoField from '../components/song-editor/SongVideoField';
import { useMinistry } from '../context/MinistryContext';
import { KEYS, normalizeSearch, stripChords } from '../lib/music';
import { validateSong } from '../lib/validation';
import { cleanChordSheet, normalizeCifraClubUrl, parseCifraClubText } from '../lib/cifraclub';
import { contentInChurchKey, hasWrittenChords, resolveSourceTonality, songInChurchKey } from '../lib/song-tones';
import { useDraft } from '../hooks/useDraft';
import {
  beginCifraInCurrentTab,
  cifraBrowserStatus,
  isFirefoxInstalledApp,
  readCifraFromBrowser,
  resumeCifraFromBrowser,
} from '../lib/cifra-browser';
import { clearCurrentTabImport, pendingCurrentTabImport, saveCurrentTabImport } from '../lib/cifra-current-tab';
import {
  cifraClubUrlFromNotes,
  notesWithCifraClubSource,
  previewSongSource,
  searchUnifiedSongSources,
  sourceKey,
  type SongSearchResult,
} from '../lib/song-search';
import { normalizeYouTubeUrl } from '../lib/youtube';
import type { Song } from '../types';
import { findLyricsMatch, type LyricsMatch } from '../lib/lyrics-search';
import { isPendingChords } from '../lib/suggestions';
import { pendingChordSongs, type PendingChordSong } from '../lib/pending-chords';
import { ministryToday } from '../lib/analytics';
import './songs.css';

function blankSong(): Song {
  return {
    id: crypto.randomUUID(),
    title: '',
    artist: '',
    originalKey: 'C',
    churchKey: 'C',
    content: '',
    youtubeUrl: '',
    notes: '',
    tagIds: [],
  };
}

type ResumedCifraPreview = { requestId: string; source: SongSearchResult; useSourceMetadata: boolean };
export function SongEditor({
  song,
  incomingSource,
  incomingDraftId,
  resumePreview,
  resumeFailure,
  onClose,
  onSaved,
}: {
  song?: Song;
  incomingSource?: SongSearchResult;
  incomingDraftId?: string;
  resumePreview?: ResumedCifraPreview;
  resumeFailure?: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const fieldId = useId();
  const { data, saveSong, busy, mode, profile } = useMinistry();
  const incomingTonality = useMemo(() => (incomingSource ? resolveSourceTonality(incomingSource) : null), [incomingSource]);
  const resumedTonality = useMemo(() => (resumePreview ? resolveSourceTonality(resumePreview.source) : null), [resumePreview]);
  const editorKey = song?.id || (incomingSource ? `mobile:${incomingDraftId || incomingSource.id}` : 'new');
  const { draft, setDraft, discardDraft, hasDraft } = useDraft<Song>(`song:${editorKey}`, () =>
    song
      ? songInChurchKey({ ...song, tagIds: [...song.tagIds] })
      : incomingSource
        ? {
            ...blankSong(),
            title: incomingSource.title,
            artist: incomingSource.artist,
            originalKey: incomingTonality?.churchKey || 'C',
            churchKey: incomingTonality?.churchKey || 'C',
          }
        : blankSong(),
  );
  const {
    draft: keyPreference,
    setDraft: setKeyPreference,
    discardDraft: discardKeyPreference,
  } = useDraft<{ manual: boolean }>(`song-key-preference:${editorKey}`, () => ({
    manual: Boolean(song || (!incomingSource && (draft.content.trim() || draft.churchKey !== 'C'))),
  }));
  const keyPreferenceRef = useRef(keyPreference);
  keyPreferenceRef.current = keyPreference;
  const {
    draft: pastedSource,
    setDraft: setPastedSource,
    discardDraft: discardPastedSource,
  } = useDraft<{ unknown: boolean; reason: string }>(`song-pasted-source:${editorKey}`, { unknown: false, reason: '' });
  const [previewWrittenKey, setPreviewWrittenKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(Boolean(incomingSource || resumePreview || resumeFailure));
  const [sourceResults, setSourceResults] = useState<SongSearchResult[]>([]);
  const [sourceWarnings, setSourceWarnings] = useState<string[]>([]);
  const [preview, setPreview] = useState<SongSearchResult | null>(resumedTonality?.source || incomingTonality?.source || null);
  const [previewLyricsOnly, setPreviewLyricsOnly] = useState(false);
  const previewText = useMemo(() => {
    const cleaned = cleanChordSheet(preview?.content || '');
    return previewLyricsOnly ? stripChords(cleaned) : cleaned;
  }, [preview?.content, previewLyricsOnly]);
  const [sourceError, setSourceError] = useState<string | null>(resumeFailure || null);
  useEffect(() => {
    if (resumeFailure) {
      setSourceError(resumeFailure);
      setSourceOpen(true);
    }
  }, [resumeFailure]);
  const [searching, setSearching] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [imported, setImported] = useState(false);
  const [useSourceMetadata, setUseSourceMetadata] = useState(resumePreview?.useSourceMetadata ?? Boolean(incomingSource));
  const [sourceConfirmReplace, setSourceConfirmReplace] = useState(false);
  const sourceRequest = useRef<AbortController | null>(null);
  const [browserConnected, setBrowserConnected] = useState(false);
  const [browserOutdated, setBrowserOutdated] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void cifraBrowserStatus(controller.signal, isFirefoxInstalledApp())
      .then(status => {
        setBrowserConnected(status === 'connected');
        setBrowserOutdated(status === 'outdated');
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => () => sourceRequest.current?.abort(), []);
  // Older tab drafts still use a separate base key. Rebase once, preserving their actual chords.
  useEffect(() => {
    if (draft.originalKey !== draft.churchKey) setDraft(current => songInChurchKey(current));
  }, [draft.originalKey, draft.churchKey, setDraft]);
  const change = (field: keyof Song, value: string) => {
    if (field === 'churchKey') {
      keyPreferenceRef.current = { manual: true };
      setKeyPreference({ manual: true });
    }
    setDraft(current =>
      field === 'churchKey'
        ? pastedSource.unknown
          ? { ...current, churchKey: value, originalKey: value }
          : songInChurchKey(current, value)
        : { ...current, [field]: value },
    );
  };
  const previewNeedsKey = Boolean(preview?.kind === 'chords' && hasWrittenChords(preview.content || '') && !sourceKey(preview.originalKey));
  // A key chosen in the preview always wins over the detected one.
  const previewImportKey = sourceKey(previewWrittenKey) || sourceKey(preview?.originalKey);
  const previewChurchKey = !keyPreference.manual && previewImportKey ? previewImportKey : draft.churchKey;
  function sourceDefault(key: string | null) {
    if (key && !keyPreferenceRef.current.manual) {
      setKeyPreference({ manual: false });
      setDraft(current => (current.content.trim() ? current : { ...current, originalKey: key, churchKey: key }));
    }
  }
  function receivePreview(source: SongSearchResult) {
    const tonality = resolveSourceTonality(source);
    setPreview(tonality.source);
    sourceDefault(tonality.churchKey);
  }
  useEffect(() => {
    if (resumedTonality) sourceDefault(resumedTonality.churchKey);
  }, [resumedTonality]);
  useEffect(() => {
    let active = true;
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted || !profile?.approved || !['admin', 'leader'].includes(profile.role)) return;
      const { pending, error: pendingError } = pendingCurrentTabImport(profile.id, null);
      if (pendingError) {
        setSourceOpen(true);
        setSourceError(pendingError);
        return;
      }
      if (!pending || pending.target !== (song?.id || 'new')) return;
      // Firefox can restore the editor directly from BFCache without remounting
      // either its library host or the song's detail page. Resume also stops a
      // source job that the user interrupted with Back.
      setSourceOpen(true);
      setSourceError(null);
      setPreviewing(pending.source.id);
      void resumeCifraFromBrowser(pending.source, pending.requestId)
        .then(source => {
          if (!active) return;
          receivePreview(source);
          setUseSourceMetadata(pending.useSourceMetadata);
          setPreviewWrittenKey('');
          setPreviewLyricsOnly(false);
          setSourceConfirmReplace(false);
        })
        .catch(cause => {
          if (active)
            setSourceError(cause instanceof Error ? cause.message : 'Não foi possível retomar a consulta. Seu rascunho foi mantido.');
        })
        .finally(() => {
          if (active) {
            clearCurrentTabImport(pending.requestId);
            setPreviewing(null);
          }
        });
    };
    window.addEventListener('pageshow', restored);
    return () => {
      active = false;
      window.removeEventListener('pageshow', restored);
    };
  }, [profile?.id, profile?.approved, profile?.role, song?.id]);
  function prepareContent(current: Song, confirmedKey?: string): Song {
    if (!current.content.trim()) return current;
    const parsed = parseCifraClubText(current.content);
    const rawChords = hasWrittenChords(parsed.content) && !hasWrittenChords(current.content);
    const needsKey = !parsed.originalKey && (pastedSource.unknown || rawChords || Boolean(parsed.keyUnknownReason));
    if (needsKey && !confirmedKey) {
      const reason = parsed.keyUnknownReason || 'Confirme o tom dos acordes colados para ajustá-los ao tom da igreja.';
      setPastedSource({ unknown: true, reason });
      throw new Error(reason);
    }
    return {
      ...current,
      content: contentInChurchKey(parsed.content, parsed.originalKey || confirmedKey || current.originalKey, current.churchKey),
      originalKey: current.churchKey,
    };
  }

  function formatEditedContent(confirmedKey?: string) {
    try {
      const next = prepareContent(draft, confirmedKey);
      if (next.content !== draft.content || next.originalKey !== draft.originalKey) setDraft(next);
      setPastedSource({ unknown: false, reason: '' });
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Confira a cifra colada.');
    }
  }

  async function searchOnline() {
    sourceRequest.current?.abort();
    const controller = new AbortController();
    sourceRequest.current = controller;
    setSourceOpen(true);
    setSourceError(null);
    setPreview(null);
    setPreviewWrittenKey('');
    setSourceResults([]);
    setSourceWarnings([]);
    setSearching(true);
    setPreviewing(null);
    setSearched(false);
    setImported(false);
    setSourceConfirmReplace(false);
    try {
      const response = await searchUnifiedSongSources(draft.title, draft.artist, controller.signal);
      if (controller.signal.aborted) return;
      setSourceResults(response.results);
      setSourceWarnings(response.warnings);
      setSearched(true);
    } catch (cause) {
      if (!controller.signal.aborted) setSourceError(cause instanceof Error ? cause.message : 'Não foi possível buscar a música.');
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  async function openPreview(result: SongSearchResult) {
    sourceRequest.current?.abort();
    const controller = new AbortController();
    sourceRequest.current = controller;
    const sameTab = result.source === 'Cifra Club' && isFirefoxInstalledApp();
    setPreviewing(result.id);
    setSearching(false);
    setSourceError(null);
    setPreview(null);
    setPreviewWrittenKey('');
    setPreviewLyricsOnly(false);
    setImported(false);
    if (!sameTab) setUseSourceMetadata(false);
    setSourceConfirmReplace(false);
    try {
      const status = result.source === 'Cifra Club' ? await cifraBrowserStatus(controller.signal, sameTab) : 'missing';
      if (status === 'outdated') {
        setBrowserOutdated(true);
        setBrowserConnected(false);
        throw new Error(
          sameTab
            ? 'Atualize o importador Firefox para a versão 1.1.2 ou superior para importar pelo aplicativo instalado. Abra “Atualizar importador” acima.'
            : 'Atualize o importador Cifra Club para reconhecer capotraste e o tom dos acordes corretamente. Abra “Atualizar importador” acima.',
        );
      }
      const connected = status === 'connected';
      if (connected) setBrowserConnected(true);
      if (sameTab) {
        if (incomingSource)
          throw new Error(
            'Conclua ou feche esta transferência primeiro. Para buscar outra versão pelo aplicativo instalado, abra Biblioteca → Nova música; seu rascunho desta transferência será mantido.',
          );
        if (!connected || !profile?.approved || !['admin', 'leader'].includes(profile.role))
          throw new Error(
            'Conecte o importador Firefox atualizado e entre com uma conta de líder ou administrador para importar nesta janela.',
          );
        // Flush even a pristine form and its manual key preference before leaving.
        // Reuse exactly the original editor key when the extension returns.
        let latestDraft = draft;
        let latestKeyPreference = keyPreferenceRef.current;
        let latestPastedSource = pastedSource;
        setDraft(current => {
          latestDraft = current;
          return current;
        });
        setKeyPreference(current => {
          latestKeyPreference = current;
          return current;
        });
        setPastedSource(current => {
          latestPastedSource = current;
          return current;
        });
        try {
          for (const [key, value] of [
            [`song:${editorKey}`, latestDraft],
            [`song-key-preference:${editorKey}`, latestKeyPreference],
            [`song-pasted-source:${editorKey}`, latestPastedSource],
          ] as const) {
            if (sessionStorage.getItem(`candeia.draft.v1:${mode}:${profile.id}:${key}`) !== JSON.stringify({ version: 1, value }))
              throw new Error();
          }
        } catch {
          throw new Error('Permita o armazenamento desta aba para preservar o rascunho durante a importação.');
        }
        const pending = saveCurrentTabImport(profile.id, song?.id || 'new', result, useSourceMetadata);
        try {
          await beginCifraInCurrentTab(
            result,
            pending.requestId,
            `${window.location.origin}/musicas?candeia_import=${pending.requestId}`,
            controller.signal,
          );
        } catch (cause) {
          clearCurrentTabImport(pending.requestId);
          throw cause;
        }
        return;
      }
      const resultPreview = connected
        ? await readCifraFromBrowser(result, controller.signal)
        : await previewSongSource(result, controller.signal);
      if ((resultPreview.content?.length || 0) > 100_000)
        throw new Error('A letra e cifra desta versão excedem 100.000 caracteres. Escolha outra versão.');
      if (!controller.signal.aborted) receivePreview(resultPreview);
    } catch (cause) {
      if (!controller.signal.aborted) setSourceError(cause instanceof Error ? cause.message : 'Não foi possível abrir a prévia.');
    } finally {
      if (!controller.signal.aborted) setPreviewing(null);
    }
  }

  function closeSourceSearch() {
    sourceRequest.current?.abort();
    setSourceOpen(false);
    setSearching(false);
    setPreviewing(null);
    setSourceConfirmReplace(false);
    setSourceResults([]);
    setPreview(null);
    setSourceWarnings([]);
  }

  function receivePdf(source: SongSearchResult) {
    sourceRequest.current?.abort();
    setSearching(false);
    setPreviewing(null);
    setSourceError(null);
    setError(null);
    setSourceOpen(true);
    receivePreview(source);
    setPreviewWrittenKey('');
    setPreviewLyricsOnly(false);
    setImported(false);
    setUseSourceMetadata(true);
    setSourceConfirmReplace(false);
    setDraft(current => ({ ...current, title: source.title || current.title, artist: source.artist || current.artist }));
  }

  function draftFromPreview(current: Song): Song {
    if (!preview?.content) throw new Error('Escolha uma versão com conteúdo para importar.');
    const key = sourceKey(previewWrittenKey) || sourceKey(preview.originalKey);
    const churchKey = !keyPreferenceRef.current.manual && key ? key : current.churchKey;
    const content = contentInChurchKey(
      preview.kind === 'lyrics' ? stripChords(preview.content) : preview.content,
      key || undefined,
      churchKey,
    );
    const attribution = `Fonte ${preview.kind === 'chords' ? 'da letra e cifra' : 'da letra'}: ${preview.source} — ${preview.sourceUrl}`;
    const importedCifraUrl = preview.source === 'Cifra Club' ? normalizeCifraClubUrl(preview.sourceUrl) : null;
    const notes = importedCifraUrl
      ? notesWithCifraClubSource(current.notes, importedCifraUrl)
      : current.notes.includes(attribution)
        ? current.notes
        : `${current.notes.trim()}${current.notes.trim() ? '\n\n' : ''}${attribution}`;
    return {
      ...current,
      content,
      originalKey: churchKey,
      churchKey,
      ...(useSourceMetadata ? { title: preview.title, artist: preview.artist || current.artist } : {}),
      notes,
    };
  }

  function importPreview() {
    if (!preview?.content) return;
    try {
      setDraft(draftFromPreview(draft));
    } catch (cause) {
      setSourceError(cause instanceof Error ? cause.message : 'Confira o tom da fonte.');
      return;
    }
    setPastedSource({ unknown: false, reason: '' });
    closeSourceSearch();
    setImported(true);
    setSourceError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let candidate = draft;
    try {
      // Saving an empty form with source metadata selected imports that preview too.
      // A nonempty draft still requires the explicit replace confirmation above.
      if (preview && useSourceMetadata && !candidate.content.trim()) {
        candidate = draftFromPreview(candidate);
        setDraft(candidate);
        setPastedSource({ unknown: false, reason: '' });
      }
      candidate = prepareContent(candidate);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Confira o tom da cifra.');
      return;
    }
    const cleaned = {
      ...candidate,
      title: candidate.title.trim(),
      artist: candidate.artist.trim(),
      youtubeUrl: normalizeYouTubeUrl(candidate.youtubeUrl) || candidate.youtubeUrl.trim(),
      notes: notesWithCifraClubSource(candidate.notes, cifraClubUrlFromNotes(candidate.notes)),
    };
    const invalid = validateSong(cleaned);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await saveSong(cleaned);
      discardDraft();
      discardPastedSource();
      discardKeyPreference();
      onSaved?.();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a música. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={song ? 'Editar música' : 'Nova música'} onClose={onClose} wide className="modal-sheet">
      <form onSubmit={submit} noValidate className="songs-editor">
        {hasDraft && (
          <p className="songs-draft-note" role="status">
            <Check size={14} />
            Rascunho salvo nesta aba. Fechar a janela mantém seus campos.
          </p>
        )}
        <h3 className="songs-step">
          <span>1</span>Música
        </h3>
        <div className="form-grid">
          <label className="field">
            Título
            <input
              autoFocus
              required
              value={draft.title}
              onChange={e => change('title', e.target.value)}
              placeholder="Nome da música"
              maxLength={200}
            />
          </label>
          <label className="field">
            Artista / compositor
            <input
              required
              value={draft.artist}
              onChange={e => change('artist', e.target.value)}
              placeholder="Quem compôs ou interpreta"
              maxLength={200}
            />
          </label>
          <div className="field">
            <span className="songs-label-row">
              <label htmlFor={`${fieldId}-key`}>Tom na igreja</label>
              <HelpTip label="tom na igreja">
                A importação usa o tom dos acordes recebidos. Se você escolher outro tom aqui, os acordes são transpostos para ele.
              </HelpTip>
            </span>
            <select
              id={`${fieldId}-key`}
              aria-label="Tom na igreja"
              value={draft.churchKey}
              onChange={e => change('churchKey', e.target.value)}
            >
              {KEYS.map(key => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </div>
        </div>
        <h3 className="songs-step">
          <span>2</span>Letra e cifra
        </h3>
        <section className="songs-source-search" aria-label="Busca online de letra e cifra">
          <CifraPdfPicker onRead={receivePdf} disabled={busy || saving || searching || Boolean(previewing)} />
          <div className="songs-unified-search-heading">
            <div>
              <strong>Buscar cifra e letra pelo título</strong>
              <span>
                {browserConnected ? (
                  'Importador conectado · cifra automática pelo navegador'
                ) : (
                  <a href="/conectar-cifra-club" target="_blank" rel="noopener noreferrer">
                    {browserOutdated ? 'Atualizar importador Cifra Club' : 'Conectar importador Cifra Club'}
                  </a>
                )}
              </span>
            </div>
            <button type="button" className="button button-primary" disabled={searching || Boolean(previewing)} onClick={searchOnline}>
              {searching ? <LoaderCircle className="songs-spinner" size={15} /> : <Search size={15} />}
              {searching ? 'Pesquisando…' : 'Pesquisar cifra e letra'}
            </button>
          </div>
          {sourceOpen && (
            <div className="songs-source-body">
              <div className="songs-source-status">
                <p>Escolha uma versão e confira a prévia antes de importar.</p>
                <button type="button" className="button button-ghost" onClick={closeSourceSearch}>
                  Fechar busca
                  <X size={13} />
                </button>
              </div>
              {sourceWarnings.length > 0 && (
                <div className="songs-source-warnings" role="status">
                  {sourceWarnings.map(warning => (
                    <p key={warning}>{warning}</p>
                  ))}
                </div>
              )}
              <FormError error={sourceError} />
              {previewing &&
                browserConnected &&
                sourceResults.some(result => result.id === previewing && result.source === 'Cifra Club') && (
                  <div className="songs-source-empty">
                    <p role="status">Lendo a cifra no seu navegador. A prévia aparecerá aqui; aguarde sem fechar a aba de consulta.</p>
                    <button
                      type="button"
                      className="button button-ghost"
                      onClick={() => {
                        sourceRequest.current?.abort();
                        setPreviewing(null);
                      }}
                    >
                      Cancelar consulta
                    </button>
                  </div>
                )}
              {searching && (
                <p className="songs-source-empty" role="status">
                  Procurando versões próximas ao título e ao artista…
                </p>
              )}
              {searched && !sourceResults.length && (
                <p className="songs-source-empty" role="status">
                  Nenhuma versão encontrada. Tente parte do título ou revise o nome do artista.
                </p>
              )}
              {sourceResults.length > 0 && (
                <ul className="songs-source-results">
                  {sourceResults.map(result => (
                    <li key={`${result.source}:${result.id}`}>
                      <div>
                        <strong>{result.title}</strong>
                        <span>
                          {result.artist || 'Confira o artista na prévia'}
                          {result.album && ` · ${result.album}`}
                        </span>
                        <span className={`songs-result-source ${result.source === 'Cifra Club' ? 'songs-result-primary' : ''}`}>
                          {result.source} · {result.kind === 'chords' ? 'Letra e cifra' : 'Letra sem acordes'}
                        </span>
                      </div>
                      <div className="songs-result-actions">
                        <button
                          type="button"
                          className="button button-ghost"
                          disabled={Boolean(previewing)}
                          aria-label={`Ver prévia de ${result.title}`}
                          onClick={() => openPreview(result)}
                        >
                          {previewing === result.id ? 'Abrindo…' : 'Ver prévia'}
                          <ArrowUpRight size={14} />
                        </button>
                        <a href={result.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${result.title} na fonte`}>
                          Fonte
                          <ExternalLink size={11} />
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {preview && (
                <div className="songs-source-preview">
                  <div className="songs-preview-heading">
                    <div>
                      <h3>{preview.title}</h3>
                      <p>
                        {preview.artist || 'Artista não informado pela fonte'} · {preview.source} ·{' '}
                        {preview.kind === 'chords' ? `Tom dos acordes na fonte: ${previewImportKey || 'a confirmar'}` : 'Letra sem acordes'}
                      </p>
                    </div>
                    <a href={preview.sourceUrl} target="_blank" rel="noopener noreferrer">
                      Ver fonte
                      <ExternalLink size={12} />
                    </a>
                  </div>
                  {preview.capo !== undefined && (
                    <p className="songs-import-hint">
                      Capotraste na fonte: {preview.capo}ª casa{preview.soundingKey ? ` · Tom sonoro: ${preview.soundingKey}` : ''}. Tom dos
                      acordes sem capotraste: {sourceKey(preview.originalKey) || 'a confirmar'}. O capotraste não será aplicado novamente.
                    </p>
                  )}
                  {preview.keyWarning && (
                    <p className="songs-import-hint" role="status">
                      {preview.keyWarning}
                    </p>
                  )}
                  {preview.keyEstimate && (
                    <div className="songs-import-hint" role="status">
                      <p>
                        Tom provável: {preview.keyEstimate.key}
                        {preview.keyEstimate.mode === 'minor' ? 'm' : ''}.{' '}
                        {preview.keyEstimate.confidence === 'low'
                          ? 'Acordes insuficientes ou tonalidades próximas: confirme abaixo.'
                          : 'Sugerido pelo campo harmônico; confira antes de salvar.'}
                      </p>
                      {preview.keyEstimate.borrowedChords.length > 0 && (
                        <p>
                          Fora do campo harmônico sugerido: {preview.keyEstimate.borrowedChords.join(', ')}. Podem ser empréstimos
                          harmônicos ou outra variação.
                        </p>
                      )}
                      {preview.keyEstimate.alternatives.length > 0 && (
                        <p>
                          Outras possibilidades:{' '}
                          {preview.keyEstimate.alternatives.map(item => `${item.key}${item.mode === 'minor' ? 'm' : ''}`).join(', ')}.
                        </p>
                      )}
                    </div>
                  )}
                  {preview.kind === 'chords' && hasWrittenChords(preview.content || '') && (
                    <SourceKeyConfirmation
                      value={previewWrittenKey}
                      onChange={key => {
                        setPreviewWrittenKey(key);
                        sourceDefault(sourceKey(key));
                      }}
                      reason={preview.keyUnknownReason}
                      detected={previewNeedsKey ? undefined : sourceKey(preview.originalKey) || undefined}
                    />
                  )}
                  {preview.kind === 'chords' && (
                    <label className="songs-source-metadata songs-preview-lyrics">
                      <input type="checkbox" checked={previewLyricsOnly} onChange={e => setPreviewLyricsOnly(e.target.checked)} />
                      Ver somente letra na prévia
                    </label>
                  )}
                  <pre tabIndex={0} aria-label="Prévia do conteúdo para importar">
                    {previewText.slice(0, 12000)}
                  </pre>
                  {previewText.length > 12000 && (
                    <p className="songs-import-hint">A prévia exibe o início do texto. A importação inclui o conteúdo completo.</p>
                  )}
                  <label className="songs-source-metadata">
                    <input
                      type="checkbox"
                      checked={useSourceMetadata}
                      onChange={e => {
                        const checked = e.target.checked;
                        setUseSourceMetadata(checked);
                        if (checked) setDraft(current => ({ ...current, title: preview.title, artist: preview.artist || current.artist }));
                      }}
                    />
                    Atualizar título e artista com os dados da fonte
                  </label>
                  {useSourceMetadata && !draft.content.trim() && (
                    <p className="songs-import-hint">
                      Você pode importar abaixo ou clicar em Salvar música para preencher e salvar esta versão com título, artista, letra e
                      cifra.
                    </p>
                  )}
                  <p className="songs-import-hint">
                    {draft.content.trim() ? 'A importação substituirá a letra e cifra do formulário. ' : ''}
                    {preview.kind === 'chords'
                      ? `Os acordes serão ajustados automaticamente para ${previewChurchKey}, o tom da igreja após importar. Tablaturas e diagramas serão removidos. `
                      : 'Esta versão contém apenas a letra; nenhum acorde será acrescentado. '}
                    A fonte será registrada nas observações.
                  </p>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={sourceConfirmReplace || (previewNeedsKey && !previewWrittenKey)}
                    onClick={() => (draft.content.trim() ? setSourceConfirmReplace(true) : importPreview())}
                  >
                    <Download size={15} />
                    {preview.kind === 'chords' ? 'Importar cifra e letra' : 'Importar letra sem acordes'}
                  </button>
                  {sourceConfirmReplace && (
                    <div className="songs-cifra-replace" role="group" aria-label="Confirmar substituição do conteúdo importado">
                      <p>
                        Substituir a letra e cifra atuais pela versão selecionada?
                        {preview.kind === 'lyrics' && ' Esta versão não contém acordes.'}
                      </p>
                      <div>
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={previewNeedsKey && !previewWrittenKey}
                          onClick={importPreview}
                        >
                          Substituir letra e cifra
                        </button>
                        <button type="button" className="button button-secondary" onClick={() => setSourceConfirmReplace(false)}>
                          Manter conteúdo atual
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {imported && (
            <p className="songs-source-success songs-import-complete" role="status">
              <Check size={15} />
              Conteúdo importado no rascunho. Você pode editar a cifra abaixo e buscar o vídeo da versão escolhida.
            </p>
          )}
        </section>
        <div className="field">
          <span className="songs-label-row">
            <label htmlFor={`${fieldId}-content`}>Letra e cifra</label>
            <HelpTip label="letra e cifra">
              A busca preenche este campo, e você pode editar ou colar uma cifra aqui. Os acordes são ajustados ao tom {draft.churchKey}.
              Para escrever à mão, use colchetes: [C], [Am7], [G/B]. Partes como [Refrão] e [Ponte] aparecem destacadas na leitura.
            </HelpTip>
          </span>
          <textarea
            id={`${fieldId}-content`}
            className="songs-content-input"
            required
            rows={9}
            maxLength={100000}
            value={draft.content}
            onChange={e => {
              change('content', e.target.value);
              setError(null);
              if (!e.target.value.trim()) setPastedSource({ unknown: false, reason: '' });
            }}
            onBlur={() => formatEditedContent()}
            onPaste={event => {
              const text = event.clipboardData.getData('text/plain');
              if (!text.trim()) return;
              try {
                const parsed = parseCifraClubText(text);
                const field = event.currentTarget;
                const partial = Boolean(
                  draft.content.slice(0, field.selectionStart).trim() || draft.content.slice(field.selectionEnd).trim(),
                );
                if (parsed.originalKey) {
                  if (partial && pastedSource.unknown) {
                    event.preventDefault();
                    setError('Confirme primeiro o tom da cifra atual ou selecione todo o campo antes de colar outra cifra.');
                    return;
                  }
                  event.preventDefault();
                  const converted = contentInChurchKey(parsed.content, parsed.originalKey, draft.churchKey);
                  change('content', draft.content.slice(0, field.selectionStart) + converted + draft.content.slice(field.selectionEnd));
                  setPastedSource({ unknown: false, reason: '' });
                  setError(null);
                } else if (hasWrittenChords(parsed.content) || parsed.keyUnknownReason) {
                  if (partial) {
                    event.preventDefault();
                    setError(
                      'Para colar um trecho de cifra, inclua o cabeçalho “Tom: G”, por exemplo. Sem o tom, selecione todo o campo antes de colar e confirme o tom dos acordes.',
                    );
                    return;
                  }
                  setPastedSource({
                    unknown: true,
                    reason: parsed.keyUnknownReason || 'Confirme o tom dos acordes colados para ajustá-los ao tom da igreja.',
                  });
                }
              } catch (cause) {
                event.preventDefault();
                setError(cause instanceof Error ? cause.message : 'Não foi possível colar a cifra.');
              }
            }}
            placeholder={'[C]Tua luz nos [G]guia\n[Am]Seguimos em [F]paz'}
          />
        </div>
        {pastedSource.unknown && (
          <SourceKeyConfirmation
            value=""
            onChange={key => {
              if (key) formatEditedContent(key);
            }}
            reason={pastedSource.reason}
          />
        )}
        {song && (
          <KeyRepair
            churchKey={draft.churchKey}
            onApply={writtenKey =>
              setDraft(current => ({
                ...current,
                content: contentInChurchKey(current.content, writtenKey, current.churchKey),
                originalKey: current.churchKey,
              }))
            }
          />
        )}
        <h3 className="songs-step">
          <span>3</span>Vídeo, observações e etiquetas
        </h3>
        <SongVideoField
          fieldId={`${fieldId}-video`}
          title={draft.title}
          artist={draft.artist}
          url={draft.youtubeUrl}
          suggestNow={imported}
          onChange={url => change('youtubeUrl', url)}
        />
        <label className="field">
          Observações gerais <span className="songs-optional">opcional</span>
          <textarea
            rows={3}
            value={draft.notes}
            onChange={e => change('notes', e.target.value)}
            placeholder="Introdução, dinâmica, andamento ou outras orientações"
          />
        </label>
        <SongTagPicker tags={data.tags} selected={draft.tagIds} onChange={tagIds => setDraft(current => ({ ...current, tagIds }))} />
        <div className="songs-editor-footer">
          <FormError error={error} />
          <div className="form-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                discardDraft();
                discardPastedSource();
                discardKeyPreference();
                onClose();
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="button button-primary" disabled={saving || busy}>
              {saving ? 'Salvando…' : 'Salvar música'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

const PENDING_SHOWN = 3;
const shortServiceDate = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`))
    .replace(/\./g, '');

/** Songs approved in Sugestões that still have no chords; the ones already in an upcoming service come first. */
function PendingChordsCard({
  items,
  canEdit,
  disabled,
  onEdit,
}: {
  items: PendingChordSong[];
  canEdit: boolean;
  disabled: boolean;
  onEdit: (song: Song) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const urgent = items.filter(item => item.nextService).length;
  const shown = expanded ? items : items.slice(0, PENDING_SHOWN);
  return (
    <section className={`card songs-pending-card ${urgent ? 'songs-pending-urgent' : ''}`} aria-labelledby="songs-pending-title">
      <div className="songs-pending-heading">
        <span className="songs-pending-icon" aria-hidden="true">
          <CircleAlert size={18} />
        </span>
        <div>
          <h2 id="songs-pending-title">
            Cifras pendentes <span>{items.length}</span>
          </h2>
          <p>
            {urgent
              ? `${urgent === 1 ? 'Uma delas já está' : `${urgent} delas já estão`} no repertório de um culto. Adicione a cifra antes do ensaio.`
              : 'Louvores aprovados nas Sugestões que ainda esperam a letra e os acordes.'}
          </p>
        </div>
      </div>
      <ul className="songs-pending-list">
        {shown.map(({ song, nextService }) => (
          <li key={song.id}>
            <Link to={`/musicas/${song.id}`} className="songs-pending-song">
              <strong>{song.title}</strong>
              {song.artist && <small>{song.artist}</small>}
            </Link>
            {nextService && (
              <Link to={`/cultos/${nextService.id}`} className="songs-pending-service">
                <CalendarClock size={14} aria-hidden="true" />
                No culto de {shortServiceDate(nextService.date)}
              </Link>
            )}
            {canEdit && (
              <button type="button" className="button button-secondary songs-pending-add" disabled={disabled} onClick={() => onEdit(song)}>
                <Pencil size={15} />
                Adicionar cifra
              </button>
            )}
          </li>
        ))}
      </ul>
      {items.length > PENDING_SHOWN && (
        <button type="button" className="button button-ghost songs-pending-more" onClick={() => setExpanded(value => !value)}>
          {expanded ? 'Mostrar menos' : `Ver todas (${items.length})`}
        </button>
      )}
    </section>
  );
}

export default function SongsPage() {
  const { data, canEditSongs, canEditLibrary, deleteSong, busy, profile, loading } = useMinistry();
  const [query, setQuery] = useState('');
  const [keyFilter, setKeyFilter] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTags = useMemo(
    () => searchParams.getAll('etiqueta').filter((id, index, values) => id && values.indexOf(id) === index),
    [searchParams],
  );
  const setSelectedTags = (value: string[] | ((current: string[]) => string[])) => {
    const tags = typeof value === 'function' ? value(selectedTags) : value;
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      next.delete('etiqueta');
      tags.forEach(id => next.append('etiqueta', id));
      return next;
    });
  };
  const [editor, setEditor] = useState<Song | 'new' | null>(null);
  const [resumePreview, setResumePreview] = useState<ResumedCifraPreview>();
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [resumeEpoch, setResumeEpoch] = useState(0);
  const resumedRequest = useRef<string | null>(null);
  function openEditor(target: Song | 'new') {
    setResumeError(null);
    setResumePreview(undefined);
    setEditor(target);
  }
  const [batchImport, setBatchImport] = useState(false);
  const [deleting, setDeleting] = useState<Song | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  // Letters appear at once; the list follows when the search is ready.
  const searched = useDeferredValue(query);
  // Title and artist matches come first; songs found only by a line of the lyrics follow, with that line shown.
  const { songs, lyricHits } = useMemo(() => {
    const term = normalizeSearch(searched).trim();
    const hits = new Map<string, LyricsMatch>();
    const byName: Song[] = [];
    const byLyrics: Song[] = [];
    for (const song of data.songs) {
      if ((keyFilter && song.churchKey !== keyFilter) || !selectedTags.every(id => song.tagIds.includes(id))) continue;
      if (normalizeSearch(`${song.title} ${song.artist}`).includes(term)) {
        byName.push(song);
        continue;
      }
      const hit = findLyricsMatch(song.content, searched);
      if (hit) {
        hits.set(song.id, hit);
        byLyrics.push(song);
      }
    }
    const byTitle = (a: Song, b: Song) => a.title.localeCompare(b.title, 'pt-BR');
    return { songs: [...byName.sort(byTitle), ...byLyrics.sort(byTitle)], lyricHits: hits };
  }, [data.songs, searched, keyFilter, selectedTags]);
  const filtered = Boolean(query || keyFilter || selectedTags.length);
  const reset = () => {
    setQuery('');
    setKeyFilter('');
    setSelectedTags([]);
  };
  const pending = useMemo(() => pendingChordSongs(data.songs, data.services, ministryToday()), [data.songs, data.services]);
  const usedBy = deleting ? data.services.filter(service => service.repertoire.some(item => item.songId === deleting.id)).length : 0;

  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted && !editor) setResumeEpoch(current => current + 1);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [editor]);

  useEffect(() => {
    if (loading || !profile) return;
    const returnedId = searchParams.get('candeia_import');
    const { pending, error: pendingError } = pendingCurrentTabImport(profile.id, returnedId);
    // Capture/validate before removing only our parameter; keep library filters.
    if (returnedId !== null)
      setSearchParams(
        current => {
          const next = new URLSearchParams(current);
          next.delete('candeia_import');
          return next;
        },
        { replace: true },
      );
    if (pendingError) {
      setResuming(false);
      setResumeError(pendingError);
      return;
    }
    if (!pending || resumedRequest.current === pending.requestId) {
      setResuming(false);
      return;
    }
    if (!canEditSongs) {
      clearCurrentTabImport(pending.requestId);
      setResumeError('Somente líderes e administradores podem concluir esta importação. Seu rascunho foi mantido.');
      return;
    }
    const target = pending.target === 'new' ? 'new' : data.songs.find(song => song.id === pending.target);
    if (!target) {
      clearCurrentTabImport(pending.requestId);
      setResumeError('A música desta consulta não está mais na biblioteca. Seu rascunho foi mantido.');
      return;
    }
    setResuming(true);
    setResumeError(null);
    let active = true;
    // Promise is deduplicated outside React: StrictMode must not consume twice.
    void resumeCifraFromBrowser(pending.source, pending.requestId)
      .then(source => {
        if (!active) return;
        resumedRequest.current = pending.requestId;
        clearCurrentTabImport(pending.requestId);
        setResumePreview({ requestId: pending.requestId, source, useSourceMetadata: pending.useSourceMetadata });
        setEditor(target);
      })
      .catch(cause => {
        if (!active) return;
        resumedRequest.current = pending.requestId;
        clearCurrentTabImport(pending.requestId);
        setResumeError(cause instanceof Error ? cause.message : 'Não foi possível retomar a consulta. Seu rascunho foi mantido.');
        setEditor(target);
      })
      .finally(() => {
        if (active) setResuming(false);
      });
    return () => {
      active = false;
    };
  }, [loading, profile?.id, canEditSongs, data.songs, searchParams, setSearchParams, resumeEpoch]);

  async function removeSong() {
    if (!deleting) return;
    setRemoving(true);
    setDeleteError(null);
    try {
      await deleteSong(deleting.id);
      setDeleting(null);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Não foi possível excluir a música.');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="REPERTÓRIO DO MINISTÉRIO"
        title="Biblioteca de músicas"
        action={
          canEditSongs && (
            <div className="form-actions" style={{ marginTop: 0 }}>
              <button className="button button-secondary" onClick={() => setBatchImport(true)}>
                <Download size={17} />
                Importar PDFs
              </button>
              <button className="button button-primary" disabled={resuming} onClick={() => openEditor('new')}>
                <Plus size={17} />
                Nova música
              </button>
            </div>
          )
        }
      />
      <div className="songs-summary">
        <span className="songs-summary-icon">
          <Music2 size={19} />
        </span>
        <strong>{data.songs.length}</strong>
        <span>{data.songs.length === 1 ? 'música' : 'músicas'}</span>
        <span className="songs-summary-divider" />
        <span>
          {data.tags.length} {data.tags.length === 1 ? 'etiqueta' : 'etiquetas'}
        </span>
      </div>
      {pending.length > 0 && <PendingChordsCard items={pending} canEdit={canEditSongs} disabled={resuming} onEdit={openEditor} />}
      <section className="card songs-filters" aria-label="Filtros de músicas">
        <div className="songs-filter-row">
          <label className="songs-search">
            <Search size={18} aria-hidden="true" />
            <input
              className="search-input"
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Buscar por título, artista ou trecho da letra…"
              aria-label="Buscar por título, artista ou trecho da letra"
            />
          </label>
          <label className="songs-key-filter">
            <ListFilter size={16} aria-hidden="true" />
            <select value={keyFilter} onChange={e => setKeyFilter(e.target.value)} aria-label="Filtrar pelo tom na igreja">
              <option value="">Todos os tons</option>
              {KEYS.map(key => (
                <option key={key} value={key}>
                  Tom {key}
                </option>
              ))}
            </select>
          </label>
        </div>
        {data.tags.length > 0 && (
          <div className="songs-filter-tags">
            <span className="songs-filter-label">ETIQUETAS</span>
            <div className="chips" role="group" aria-label="Filtrar por etiquetas">
              {data.tags.map(tag => {
                const active = selectedTags.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    className={`chip ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setSelectedTags(current => (active ? current.filter(id => id !== tag.id) : [...current, tag.id]))}
                  >
                    {active && <Check size={13} />}
                    <span className="songs-tag-dot" style={{ backgroundColor: tag.color }} />
                    {tag.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
      <div className="songs-results-heading">
        <p>
          {songs.length === data.songs.length
            ? 'Todas as músicas'
            : `${songs.length} ${songs.length === 1 ? 'música encontrada' : 'músicas encontradas'}`}
          <span>{songs.length}</span>
        </p>
        {filtered && (
          <button className="button button-ghost songs-clear" onClick={reset}>
            <X size={14} />
            Limpar filtros
          </button>
        )}
      </div>
      <FormError error={resumeError} />
      {resuming && (
        <p role="status" aria-busy="true">
          <LoaderCircle className="songs-spinner" size={15} /> Recuperando a prévia do Cifra Club…
        </p>
      )}
      {songs.length ? (
        <div className="card songs-list">
          <div className="songs-list-head" aria-hidden="true">
            <span>MÚSICA</span>
            <span>TOM NA IGREJA</span>
            <span>ETIQUETAS</span>
            <span />
          </div>
          {songs.map(song => (
            <article className="songs-row" key={song.id}>
              <Link className="songs-name" to={`/musicas/${song.id}`}>
                <span className="songs-cover">
                  <Music2 size={22} />
                </span>
                <span>
                  <strong>{song.title}</strong>
                  <small>{song.artist}</small>
                  {isPendingChords(song) && <small className="songs-pending">Cifra pendente</small>}
                  {lyricHits.has(song.id) && (
                    <small className="songs-lyric-hit" aria-label="Trecho da letra encontrado">
                      “{lyricHits.get(song.id)!.before}
                      <mark>{lyricHits.get(song.id)!.match}</mark>
                      {lyricHits.get(song.id)!.after}”
                    </small>
                  )}
                </span>
              </Link>
              <div className="songs-key">
                <span className="songs-key-badge">{song.churchKey}</span>
              </div>
              <div className="songs-row-tags">
                {data.tags
                  .filter(tag => song.tagIds.includes(tag.id))
                  .map(tag => (
                    <span key={tag.id} className="songs-tag">
                      <span className="songs-tag-dot" style={{ backgroundColor: tag.color }} />
                      {tag.name}
                    </span>
                  ))}
                {!song.tagIds.length && <span className="muted songs-no-tags">Sem etiquetas</span>}
              </div>
              <div className="songs-row-actions">
                {canEditSongs && (
                  <>
                    <button
                      className="icon-button"
                      aria-label={`Editar ${song.title}`}
                      title="Editar música"
                      disabled={resuming}
                      onClick={() => openEditor(song)}
                    >
                      <Pencil size={16} />
                    </button>
                    {canEditLibrary && (
                      <button
                        className="icon-button songs-delete"
                        aria-label={`Excluir ${song.title}`}
                        title="Excluir música"
                        onClick={() => {
                          setDeleting(song);
                          setDeleteError(null);
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </>
                )}
                <Link className="icon-button songs-open" to={`/musicas/${song.id}`} aria-label={`Abrir ${song.title}`}>
                  <ArrowUpRight size={19} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="card">
          <EmptyState
            title={filtered ? 'Nenhuma música com esses filtros' : 'A biblioteca começa com uma canção'}
            description={
              filtered
                ? 'Tente outro título, tom ou combinação de etiquetas.'
                : 'Adicione as músicas que fazem parte da caminhada do ministério.'
            }
            action={
              filtered ? (
                <button className="button button-secondary" onClick={reset}>
                  Limpar filtros
                </button>
              ) : canEditSongs ? (
                <button className="button button-primary" disabled={resuming} onClick={() => openEditor('new')}>
                  <Plus size={16} />
                  Adicionar música
                </button>
              ) : undefined
            }
          />
        </div>
      )}
      {editor && (
        <SongEditor
          key={`${editor === 'new' ? 'new' : editor.id}:${resumePreview?.requestId || ''}`}
          song={editor === 'new' ? undefined : editor}
          resumePreview={resumePreview}
          resumeFailure={resumeError || undefined}
          onClose={() => {
            setEditor(null);
            setResumePreview(undefined);
            setResumeError(null);
          }}
        />
      )}
      {batchImport && <CifraPdfBatchDialog onClose={() => setBatchImport(false)} />}
      {deleting && (
        <Modal title="Excluir música" onClose={() => setDeleting(null)}>
          <p>
            Excluir <strong>{deleting.title}</strong> da biblioteca?
          </p>
          {usedBy > 0 ? (
            <p className="songs-delete-warning">
              Esta música aparece em {usedBy} {usedBy === 1 ? 'culto' : 'cultos'}. Remova-a dos repertórios antes de excluir.
            </p>
          ) : (
            <p className="muted">Esta ação remove a letra, a cifra e as observações cadastradas.</p>
          )}
          <FormError error={deleteError} />
          <div className="form-actions">
            <button className="button button-secondary" onClick={() => setDeleting(null)}>
              Cancelar
            </button>
            <button className="button songs-danger-button" disabled={usedBy > 0 || removing || busy} onClick={removeSong}>
              {removing ? 'Excluindo…' : 'Excluir música'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
