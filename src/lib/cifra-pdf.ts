import { normalizeCifraClubUrl, parseCifraClubText } from './cifraclub';
import { hasWrittenChords } from './song-tones';
import { chordSegments } from './music';
import { sourceArtist, type SongSearchResult } from './song-search';
import { ensurePdfPromiseCompatibility } from './pdf-promise-compat';

export const MAX_CIFRA_PDF_BYTES = 8 * 1024 * 1024;
const MAX_TEXT = 100_000;
const MAX_PAGES = 20;
const MAX_ITEMS = 30_000;
export interface PdfWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] || 6;
};
const isChordRow = (line: string) =>
  line
    .trim()
    .split(/\s+/)
    .every(token => chordSegments(`[${token}]`).some(segment => segment.chord));
const boilerplate = (line: string) =>
  /^(?:menu principal|main menu|cifra club|https?:\/\/\S+(?:\s+\d+\s*\/\s*\d+)?|\d+\s*\/\s*\d+|p[aá]gina\s+\d+(?:\s+de\s+\d+)?)$/i.test(
    line.trim(),
  ) || /^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?:\s|$)/.test(line.trim());

/** Reconstruct spacing and print columns instead of concatenating PDF strings. */
export function pdfPageLines(words: PdfWord[], pageWidth: number): string[] {
  if (words.length > MAX_ITEMS || !Number.isFinite(pageWidth) || pageWidth < 50 || pageWidth > 5_000)
    throw new Error('O PDF tem um formato de página muito grande. Salve a cifra novamente em tamanho A4.');
  const items = words.filter(word => word.text.trim()).map(word => ({ ...word, text: word.text.replace(/\u00a0/g, ' ') }));
  if (
    items.some(
      item =>
        ![item.x, item.y, item.width, item.height].every(Number.isFinite) ||
        item.width < 0 ||
        item.height < 0 ||
        Math.abs(item.x) > pageWidth * 1.2 ||
        item.width > pageWidth * 1.2 ||
        item.text.length > MAX_TEXT,
    )
  )
    throw new Error('Não foi possível interpretar o alinhamento deste PDF. Gere o arquivo pela opção Imprimir do navegador.');
  const rows: PdfWord[][] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const previous = rows.at(-1);
    if (previous && Math.abs(item.y - previous[0].y) <= Math.max(2, Math.min(item.height, previous[0].height) * 0.25)) previous.push(item);
    else rows.push([item]);
  }
  const charWidth = Math.max(
    2,
    Math.min(
      20,
      median(items.filter(item => item.text.trim().length >= 3 && item.width > 0).map(item => item.width / [...item.text].length)),
    ),
  );
  const origin = Math.min(...items.map(item => item.x), pageWidth);
  const textRow = (row: PdfWord[], left: number): string => {
    let text = '';
    let end = left;
    for (const item of [...row].sort((a, b) => a.x - b.x)) {
      text += ' '.repeat(Math.min(500, Math.max(0, Math.round((item.x - end) / charWidth)))) + item.text;
      end = item.x + item.width;
    }
    return text.trimEnd();
  };
  // A sustained gutter and lyric text on both sides distinguish print
  // columns from a chord row with widely separated notes.
  let split: number | null = null;
  for (const ratio of [0.5, 0.45, 0.55, 0.4, 0.6]) {
    const cut = pageWidth * ratio;
    const body = rows.filter(row => row.some(item => item.text.trim().length > 2));
    const crossing = body.filter(row => row.some(item => item.x < cut - charWidth && item.x + item.width > cut + charWidth)).length;
    const lyrics = (right: boolean) =>
      body.filter(row =>
        row.some(
          item =>
            (right ? item.x >= cut + charWidth : item.x + item.width <= cut - charWidth) &&
            /[\p{L}]/u.test(item.text) &&
            !isChordRow(item.text) &&
            !boilerplate(item.text),
        ),
      ).length;
    if (lyrics(false) >= 4 && lyrics(true) >= 4 && crossing <= Math.max(2, body.length * 0.1)) {
      split = cut;
      break;
    }
  }
  // The closest rows show the line height; a clearly larger gap is a blank line in the sheet.
  const step = Math.min(...rows.slice(1).map((row, index) => Math.max(row[0].y - rows[index][0].y, row[0].height)));
  const print = (group: PdfWord[][], left: number): string[] =>
    group.flatMap((row, index) => {
      const gap = index ? row[0].y - group[index - 1][0].y : 0;
      return rows.length >= 6 && gap > step * 1.6 ? ['', textRow(row, left)] : [textRow(row, left)];
    });
  if (split === null) return print(rows, origin);
  const header: string[] = [];
  const left: PdfWord[][] = [];
  const right: PdfWord[][] = [];
  const rightOrigin = Math.min(...items.filter(item => item.x >= split!).map(item => item.x));
  for (const row of rows) {
    if (row.some(item => item.x < split! && item.x + item.width > split!)) {
      header.push(textRow(row, origin));
      continue;
    }
    const a = row.filter(item => item.x < split!);
    const b = row.filter(item => item.x >= split!);
    if (a.length) left.push(a);
    if (b.length) right.push(b);
  }
  return [...header, ...print(left, origin), '', ...print(right, rightOrigin)];
}

/** A page break hides whether a stanza ended there; only a section title makes that certain. */
function joinPrinted(parts: string[][]): string[] {
  return parts.flatMap((part, index) => (index && /^\s*\[/.test(part.find(line => line.trim()) || '') ? ['', ...part] : part));
}

interface SheetLine {
  text: string;
  /** A blank line comes before this one in the PDF. */
  gap: boolean;
}

/** Keep the lines that pass; the blank line before a dropped one stays with the next line kept. */
function keepLines(lines: SheetLine[], keep: (line: SheetLine, index: number) => boolean): SheetLine[] {
  const kept: SheetLine[] = [];
  let gap = false;
  lines.forEach((line, index) => {
    gap ||= line.gap;
    if (!keep(line, index)) return;
    kept.push({ text: line.text, gap });
    gap = false;
  });
  return kept;
}

function sheetText(lines: SheetLine[]): string {
  return lines
    .flatMap(({ text, gap }, index) => {
      // One chord printed a blank line above its lyric still belongs to that lyric.
      const chord = lines[index - 1]?.text || '';
      const before = lines[index - 2]?.text || '';
      const detached = isChordRow(chord) && !isChordRow(text) && !/^\s*[[(]/.test(text) && !isChordRow(before) && !/^\s*\[/.test(before);
      return gap && !detached ? ['', text] : [text];
    })
    .join('\n');
}

/** The credits can wrap onto more rows: everything up to the key belongs to "Composição de:". */
function withoutCredits(lines: SheetLine[]): SheetLine[] {
  const start = lines.findIndex(({ text: line }) => /^composi[çc][aã]o\s+de\s*:/i.test(line.trim()));
  if (start < 0) return lines;
  const next = lines
    .slice(start + 1, start + 8)
    .findIndex(({ text: line }) => isChordRow(line) || /^(?:\[|(?:tom|key|capotraste|capo|afina[çc][aã]o|tuning)\b)/i.test(line.trim()));
  return keepLines(lines, (_, index) => index < start || index > start + Math.max(0, next));
}

/**
 * Keyboard and guitar drawings are printed as "Parte 1 de 4" plus the chord drawn. Without the
 * picture, that pair would be read as lyrics. A chord row directly above lyrics is always kept.
 */
function withoutDiagramCaptions(lines: SheetLine[]): SheetLine[] {
  const caption = (line?: string) => /^[[(]?parte \d{1,2} de \d{1,2}[\])]?:?$/i.test((line || '').replace(/\s+/g, ' ').trim());
  return keepLines(lines, ({ text: line }, index) => {
    if (caption(line)) return false;
    if (!caption(lines[index - 1]?.text) || !isChordRow(line)) return true;
    const following = lines[index + 1]?.text;
    return Boolean(following) && !caption(following) && !isChordRow(following) && !/^\s*\[/.test(following);
  });
}

/** Find the header rows (song, then artist) that together form the "Artista - Música" file title. */
function printedIdentity(header: string[], label: string): { title: string; artist: string; rows: string[] } | null {
  const plain = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
  for (let end = 2; end <= header.length; end++)
    for (let split = 1; split < end; split++) {
      const title = header.slice(0, split).join(' ');
      const artist = header.slice(split, end).join(' ');
      if (plain(label) === plain(`${artist} - ${title}`)) return { title, artist, rows: header.slice(0, end) };
    }
  return null;
}

/** Do not infer a key from the first chord or save the received content. */
export function songFromPdfText(raw: string, metadataTitle = '', filename = ''): SongSearchResult {
  if (!raw.trim())
    throw new Error(
      'Este PDF contém uma imagem ou não tem texto selecionável. Salve a cifra pela opção Imprimir → Salvar como PDF do navegador.',
    );
  if (raw.length > MAX_TEXT) throw new Error('O PDF excedeu o limite de 100.000 caracteres. Importe somente uma música por arquivo.');
  const links = raw.match(/https?:\/\/(?:www\.)?cifraclub\.com\.br\/[^\s<>]+/gi) || [];
  const sourceUrl =
    links
      .map(link =>
        normalizeCifraClubUrl(
          link
            .replace(/^http:/, 'https:')
            .replace(/[.,;)'"\]]+$/, '')
            .replace(/\/(?:imprimir\.html|teclado)\/?$/, '/'),
        ),
      )
      .find(Boolean) || '';
  const printedLines = raw.split('\n').map(line => line.trimEnd());
  let lines = withoutCredits(
    keepLines(
      printedLines.map((text, index) => ({ text, gap: index > 0 && !printedLines[index - 1].trim() })),
      // A line with only a backslash is a typing slip on the site.
      ({ text }) => Boolean(text.trim()) && !boilerplate(text) && !/^\s*\\+$/.test(text),
    ),
  );
  if (lines.some(({ text: line }) => /parte \d{1,2} de \d{1,2}/i.test(line))) lines = withoutDiagramCaptions(lines);
  const firstChord = lines.findIndex(({ text: line }) => isChordRow(line) || hasWrittenChords(line));
  const candidates = lines
    .slice(0, firstChord < 0 ? 0 : firstChord)
    .map(({ text }) => text.trim())
    .filter(
      line =>
        line &&
        !isChordRow(line) &&
        !/^(?:tom|key|capotraste|capo|afina[çc][aã]o|tuning)\s*:/i.test(line) &&
        !/^\[.*\]$/.test(line) &&
        !/[|]{2}|^[eEaAgGbBdD]\s*\|/.test(line),
    )
    .slice(0, 5);
  const labeled = metadataTitle.replace(/\s*[-–—|]\s*Cifra Club\s*$/i, '').trim();
  const heading = candidates[0] || '';
  const separator = heading && labeled.startsWith(`${heading} - `) ? heading.length : labeled.lastIndexOf(' - ');
  // The print page names the file "Artista - Música", while its header shows the song first; both can wrap.
  const printed = printedIdentity(candidates, labeled);
  const pair = printed
    ? printed
    : separator > 0
      ? { title: labeled.slice(0, separator).trim(), artist: labeled.slice(separator + 3).trim() }
      : null;
  const title = (pair?.title || (heading && heading.length <= 200 ? heading : '') || filename.replace(/\.pdf$/i, '').trim()).slice(0, 200);
  const artist = sourceArtist(pair?.artist || candidates[1] || '');
  const metadataLines = new Set([title, artist, ...(printed?.rows || [])].filter(Boolean));
  lines = lines.filter(({ text }, index) => !(index < Math.max(3, printed?.rows.length || 0) && metadataLines.has(text.trim())));
  const parsed = parseCifraClubText(sheetText(lines));
  // Removed tablature can leave its blank lines behind.
  const content = parsed.content.replace(/\n{3,}/g, '\n\n');
  if (!hasWrittenChords(content))
    throw new Error('Não encontrei acordes neste PDF. Salve a versão com cifra pelo menu Imprimir, e não a página de somente letra.');
  return {
    id: crypto.randomUUID(),
    title,
    artist,
    source: sourceUrl ? 'Cifra Club' : 'Arquivo PDF',
    sourceUrl,
    kind: 'chords',
    content,
    originalKey: parsed.originalKey,
    soundingKey: parsed.soundingKey,
    capo: parsed.capo,
    keyUnknownReason: parsed.keyUnknownReason,
  };
}

/** Read locally, one page at a time; no rendering, upload or OCR. */
export async function readCifraPdf(file: File, signal?: AbortSignal): Promise<SongSearchResult> {
  if (file.size > MAX_CIFRA_PDF_BYTES) throw new Error('O PDF deve ter até 8 MB. Salve somente a cifra de uma música.');
  if (!file.size || !(file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name))))
    throw new Error('Escolha um arquivo PDF salvo pelo navegador.');
  const aborted = () => {
    if (signal?.aborted) throw new DOMException('Leitura cancelada.', 'AbortError');
  };
  aborted();
  if (new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-')
    throw new Error('Este arquivo não é um PDF válido. Salve a cifra novamente pelo navegador.');
  aborted();
  ensurePdfPromiseCompatibility();
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('./cifra-pdf-worker.ts?worker&url')]);
  aborted();
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const data = new Uint8Array(await file.arrayBuffer());
  aborted();
  const task = pdfjs.getDocument({
    data,
    stopAtErrors: true,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: true,
    maxImageSize: 1_000_000,
  });
  const cancel = () => {
    void task.destroy();
  };
  signal?.addEventListener('abort', cancel, { once: true });
  let deadlineReached = false;
  const deadline = setTimeout(() => {
    deadlineReached = true;
    void task.destroy();
  }, 25_000);
  try {
    const document = await task.promise;
    aborted();
    if (document.numPages > MAX_PAGES) throw new Error('O PDF deve ter até 20 páginas. Importe somente uma música por arquivo.');
    const metadata = await document.getMetadata();
    const title = typeof (metadata.info as Record<string, unknown>)?.Title === 'string' ? (metadata.info as { Title: string }).Title : '';
    const pages: string[][] = [];
    let totalItems = 0;
    let totalText = 0;
    for (let number = 1; number <= document.numPages; number++) {
      aborted();
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const words: PdfWord[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
        words.push({ text: item.str, x, y, width: item.width, height: item.height });
        totalText += item.str.length;
      }
      totalItems += words.length;
      if (totalItems > MAX_ITEMS || totalText > MAX_TEXT)
        throw new Error('Este PDF excedeu o limite de leitura. Salve somente a cifra de uma música.');
      pages.push(pdfPageLines(words, viewport.width));
      page.cleanup();
    }
    aborted();
    return songFromPdfText(joinPrinted(pages).join('\n'), title, file.name);
  } catch (cause) {
    aborted();
    if (deadlineReached) throw new Error('A leitura demorou demais. Salve somente a cifra de uma música e tente novamente.');
    if (cause instanceof Error && /password/i.test(cause.name + cause.message))
      throw new Error('Este PDF tem senha. Use o arquivo gerado por Imprimir → Salvar como PDF.');
    if (cause instanceof Error && /fake worker|worker.*(?:failed|error)|WorkerMessageHandler/i.test(cause.message))
      throw new Error('Este navegador não conseguiu iniciar a leitura do PDF. Tente abrir o Candeia no Chrome ou Safari atualizado.');
    throw cause instanceof Error ? cause : new Error('Não foi possível ler este PDF. Salve a cifra novamente pelo navegador.');
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', cancel);
    await task.destroy();
  }
}
