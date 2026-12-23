import { cleanChordSheet } from './cifraclub';
import { chordSegments, KEYS, transposeContent } from './music';
import { relativeMajor, sourceKey, type SongSearchResult } from './song-search';
import { chordsOutsideKey, estimateOpeningKey, estimateSongKey } from './key-estimate';
import type { Song } from '../types';

export function hasWrittenChords(content: string): boolean {
  return chordSegments(content).some(segment => Boolean(segment.chord));
}

export interface SourceTonality {
  source: SongSearchResult;
  writtenKey: string | null;
  churchKey: string | null;
  estimated: boolean;
  requiresKeyConfirmation: boolean;
}

/** Import defaults follow the written chords: sounding Bb with capo 3 is G.
 * Explicit shape metadata already accounts for the capo and must not shift twice.
 * Harmonic estimates are marked probable; ambiguous estimates need confirmation.
 * The key is always the one at the start of the song, even when it modulates later.
 */
export function resolveSourceTonality(input: SongSearchResult): SourceTonality {
  const written = !input.keyEstimate ? sourceKey(input.originalKey) : null;
  const sounding = sourceKey(input.soundingKey);
  const capo = Number.isInteger(input.capo) && input.capo! >= 0 && input.capo! <= 12 ? input.capo! : 0;
  const conflict = /conflit|diferentes|contradit/i.test(input.keyUnknownReason || '');
  const cleaned = cleanChordSheet(input.content || '');
  const chords = input.kind === 'chords' && hasWrittenChords(cleaned);
  const opening = chords ? estimateOpeningKey(cleaned) : null;
  // The informed key stays selected, but a sheet written in another key would transpose wrongly.
  // Opening chords that also belong to the informed key do not contradict it.
  const mismatch = (key: string) =>
    opening && opening.key !== key && chordsOutsideKey(opening.chords, key).length
      ? `A fonte informa ${key}, mas os acordes do início parecem estar em ${opening.key}. Confira o tom antes de salvar.`
      : undefined;
  if (written && !conflict)
    return {
      source: { ...input, originalKey: written, keyEstimate: undefined, keyWarning: mismatch(written) },
      writtenKey: written,
      churchKey: written,
      estimated: false,
      requiresKeyConfirmation: Boolean(mismatch(written)),
    };
  if (sounding && !conflict) {
    const key = KEYS[(KEYS.indexOf(sounding) - capo + 12) % 12];
    return {
      source: { ...input, originalKey: key, keyUnknownReason: undefined, keyEstimate: undefined, keyWarning: mismatch(key) },
      writtenKey: key,
      churchKey: key,
      estimated: false,
      requiresKeyConfirmation: Boolean(mismatch(key)),
    };
  }
  const whole = chords ? estimateSongKey(cleaned) : null;
  const wholeKey = whole ? (whole.mode === 'minor' ? relativeMajor(whole.key) : whole.key) : null;
  const modulates = Boolean(opening && wholeKey && opening.key !== wholeKey);
  const estimate = modulates ? opening!.estimate : whole;
  const usable = Boolean(!modulates && estimate && estimate.confidence !== 'low' && !conflict);
  // A probable Gm uses the chords of Bb; the base for transposition is the major key.
  const estimated = estimate ? (estimate.mode === 'minor' ? relativeMajor(estimate.key) : estimate.key) : null;
  return {
    source: {
      ...input,
      originalKey: usable ? estimated! : undefined,
      keyEstimate: estimate || undefined,
      keyUnknownReason: usable ? undefined : input.keyUnknownReason,
      keyWarning: modulates
        ? `A música parece começar em ${opening!.key} e mudar de tom depois. O tom sugerido é o do início; confira antes de salvar.`
        : undefined,
    },
    writtenKey: estimated,
    churchKey: estimated,
    estimated: Boolean(estimate),
    requiresKeyConfirmation: Boolean(chords && !usable),
  };
}

/** Convert the written chords directly to the target key, without adding a capo twice. */
export function contentInChurchKey(content: string, writtenKey: string | undefined, churchKey: string): string {
  if (content.length > 100_000) throw new Error('A letra e cifra excedem 100.000 caracteres.');
  if (!KEYS.includes(churchKey)) throw new Error('Escolha um tom válido para a igreja.');
  const cleaned = cleanChordSheet(content);
  if (hasWrittenChords(cleaned) && (!writtenKey || !KEYS.includes(writtenKey))) {
    throw new Error('Confirme o tom dos acordes recebidos para importar a cifra corretamente.');
  }
  return writtenKey ? transposeContent(cleaned, writtenKey, churchKey) : cleaned;
}

/** originalKey remains an internal base key for legacy records and public transposition. */
export function songInChurchKey(song: Song, churchKey = song.churchKey): Song {
  return { ...song, churchKey, originalKey: churchKey, content: contentInChurchKey(song.content, song.originalKey, churchKey) };
}
