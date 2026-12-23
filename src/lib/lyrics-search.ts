import { normalizeSearch, stripChords } from './music';

export interface LyricsMatch {
  before: string;
  match: string;
  after: string;
}

function normalizedWithMap(text: string): { value: string; map: number[] } {
  let value = '';
  const map: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const piece = text[index].normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
    for (const char of piece) {
      value += char;
      map.push(index);
    }
  }
  return { value, map };
}

interface PreparedLine {
  line: string;
  /** Same text without accents, for a quick test before the exact match below. */
  plain: string;
}
/** Lyrics already stripped of chords, kept so typing in the search does not reread every song on each letter. */
const prepared = new Map<string, PreparedLine[]>();
const MAX_PREPARED = 3000;
function lyricLines(content: string): PreparedLine[] {
  const known = prepared.get(content);
  if (known) return known;
  const lines = stripChords(content)
    .split('\n')
    .map(raw => raw.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map(line => ({ line, plain: normalizeSearch(line) }));
  if (prepared.size >= MAX_PREPARED) prepared.clear();
  prepared.set(content, lines);
  return lines;
}

/** First lyric line containing the query (accents and chords ignored), cut around the match. */
export function findLyricsMatch(content: string, query: string, context = { before: 28, after: 42 }): LyricsMatch | null {
  const needle = normalizedWithMap(query.trim().replace(/\s+/g, ' ')).value;
  if (needle.length < 3) return null;
  for (const { line, plain } of lyricLines(content)) {
    if (!plain.includes(needle)) continue;
    const { value, map } = normalizedWithMap(line);
    const at = value.indexOf(needle);
    if (at < 0) continue;
    const start = map[at];
    const end = map[at + needle.length - 1] + 1;
    const from = Math.max(0, start - context.before);
    const to = Math.min(line.length, end + context.after);
    return {
      before: `${from > 0 ? '…' : ''}${line.slice(from, start)}`,
      match: line.slice(start, end),
      after: `${line.slice(end, to)}${to < line.length ? '…' : ''}`,
    };
  }
  return null;
}
