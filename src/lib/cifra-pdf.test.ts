import { describe, expect, it } from 'vitest';
import { pdfPageLines, songFromPdfText, type PdfWord } from './cifra-pdf';
import { stripChords } from './music';

const word = (text: string, x: number, y: number): PdfWord => ({ text, x, y, width: text.length * 6, height: 12 });
describe('PDF de cifra', () => {
  it('reconstrói espaços, ordena as linhas e preserva acordes compostos', () => {
    const lines = pdfPageLines([word('Nossa luz nos guia', 40, 60), word('D/F#', 100, 45), word('G', 40, 45)], 595);
    expect(lines).toEqual(['G         D/F#', 'Nossa luz nos guia']);
    const source = songFromPdfText(`Canção de teste\nEquipe\nTom: G\n${lines.join('\n')}`);
    expect(source.content).toContain('[G]Nossa luz ');
    expect(source.content).toContain('[D/F#]');
  });
  it('preserva escrita e tom sonoro de capotraste sem inferir pelo primeiro acorde', () => {
    const song = songFromPdfText(
      'Me Atraiu\nGabriela Rocha\nTom: Bb (forma dos acordes no tom de G)\nCapotraste: 3\nG D/F#\nTua presença\ne|--0--2--3--|\nB|--1--3--0--|\nhttps://www.cifraclub.com.br/gabriela-rocha/me-atraiu/imprimir.html',
      'Me Atraiu - Gabriela Rocha - Cifra Club',
    );
    expect(song).toMatchObject({
      title: 'Me Atraiu',
      artist: 'Gabriela Rocha',
      source: 'Cifra Club',
      originalKey: 'G',
      soundingKey: 'Bb',
      capo: 3,
      sourceUrl: 'https://www.cifraclub.com.br/gabriela-rocha/me-atraiu/',
    });
    expect(song.content).not.toMatch(/Capotraste|e\|--|Gabriela Rocha|https:/);
  });
  it('sem cabeçalho não usa versos como título e artista', () => {
    const song = songFromPdfText('G D\nNossa luz nos guia\nC G\nSeguimos em paz', '', 'Canção.pdf');
    expect(song).toMatchObject({ title: 'Canção', artist: '', originalKey: undefined });
    expect(stripChords(song.content || '')).toBe('Nossa luz nos guia\nSeguimos em paz');
  });
  it('não troca música e artista no PDF da página de impressão, cujo título traz o artista primeiro', () => {
    const page = 'Canção de teste\nEquipe da fonte\nComposição de: Equipe da fonte\nTom: G\nG D\nNossa luz nos guia\nC G\nSeguimos em paz';
    expect(songFromPdfText(page, 'Equipe da fonte - Canção de teste - Cifra Club')).toMatchObject({
      title: 'Canção de teste',
      artist: 'Equipe da fonte',
    });
    expect(songFromPdfText(page).content).not.toContain('Composição');
    expect(songFromPdfText(page, 'Canção de teste - Equipe da fonte - Cifra Club')).toMatchObject({
      title: 'Canção de teste',
      artist: 'Equipe da fonte',
    });
  });
  it('junta o nome da música quebrado em duas linhas sem trocar com o artista', () => {
    const song = songFromPdfText(
      'Canção de teste (Um Nome\nBem Comprido)\nEquipe da fonte\nComposição de: Pessoa\nTom: C\n[Intro] C F2\nC G\nNossa luz nos guia',
      'Equipe da fonte - Canção de teste (Um Nome Bem Comprido) - Cifra Club',
    );
    expect(song).toMatchObject({ title: 'Canção de teste (Um Nome Bem Comprido)', artist: 'Equipe da fonte' });
    expect(song.content).toMatch(/^\[Intro\]/);
  });
  it('descarta créditos quebrados em mais de uma linha', () => {
    const song = songFromPdfText(
      'Canção de teste\nEquipe da fonte\nComposição de: Uma Pessoa / Outra Pessoa /\nNome-Final\nTom: G\n[Intro] G D\nG D\nNossa luz nos guia',
      'Equipe da fonte - Canção de teste - Cifra Club',
    );
    expect(song).toMatchObject({ title: 'Canção de teste', artist: 'Equipe da fonte', originalKey: 'G' });
    expect(song.content).not.toMatch(/Pessoa|Nome-Final/);
    expect(song.content).toContain('[Intro] [G] [D]');
  });
  it('descarta desenhos de acordes "Parte 1 de 2" sem perder a cifra da letra', () => {
    const song = songFromPdfText(
      'Canção\nEquipe\nTom: G\n[Intro] G D\n[Tab - Intro]\nParte 1 de 2\n   G\nParte 2 de 2\n  D\n[Refrão]\nParte 1 de 1\n  C   D\nG D\nNossa luz nos guia\nParte 1 de 1\nC\nSeguimos em paz',
    );
    expect(song.content).not.toMatch(/Par|Tab|\bde\b/);
    expect(song.content).toMatch(/\[Refrão\]\n\[G\]No\[D\]ssa luz nos guia\n\[C\]Seguimos em paz$/);
  });
  it('mantém a linha em branco entre estrofes e o par de acorde e letra', () => {
    const rows = [
      '[Refrão]',
      'G',
      'Nossa luz',
      'D',
      'nos guia',
      '',
      'C',
      'Seguimos em paz',
      '',
      '( G  D )',
      '',
      'Sem medo',
      '[Final]',
      'G',
      '',
      'Amém',
    ];
    const items = rows.flatMap((text, index) => (text ? [word(text, 30, 50 + index * 16)] : []));
    const song = songFromPdfText(['Canção', 'Equipe', 'Tom: G', ...pdfPageLines(items, 595)].join('\n'));
    expect(song.content).toBe(
      '[Refrão]\n[G]Nossa luz\n[D]nos guia\n\n[C]Seguimos em paz\n\n( [G]  [D] )\n\nSem medo\n[Final]\n[G]\n\nAmém',
    );
  });
  it('uma barra invertida perdida não vira letra dos acordes anteriores', () => {
    const song = songFromPdfText('Canção\nEquipe\nTom: C\n[Solo] C G\n       Dm F\nParte 1 de 1\n\\\n[Final]\nC\nAmém');
    expect(song.content).toBe('[Solo] [C] [G]\n       [Dm] [F]\n[Final]\n[C]Amém');
  });
  it('remove rodapé e cabeçalho de impressão sem substituir artista por navegação', () => {
    const song = songFromPdfText(
      '08/10/2026, 15:45  Canção - Equipe - Cifra Club\nMenu principal\nCanção\nEquipe\nTom: C\nC G\nUma chama\nhttps://www.cifraclub.com.br/equipe/cancao/  1/2',
      'Canção - Equipe - Cifra Club',
    );
    expect(song.artist).toBe('Equipe');
    expect(song.content).not.toMatch(/15:45|Menu principal|https:/);
  });
  it('lê uma coluna inteira antes da seguinte em uma impressão de duas colunas', () => {
    const items = Array.from({ length: 4 }, (_, index) => [
      word(`Verso esquerdo ${index}`, 30, 50 + index * 30),
      word(`Verso direito ${index}`, 320, 50 + index * 30),
    ]).flat();
    expect(pdfPageLines(items, 595)).toEqual([
      'Verso esquerdo 0',
      'Verso esquerdo 1',
      'Verso esquerdo 2',
      'Verso esquerdo 3',
      '',
      'Verso direito 0',
      'Verso direito 1',
      'Verso direito 2',
      'Verso direito 3',
    ]);
  });
  it('notas separadas horizontalmente não criam duas colunas', () => {
    expect(
      pdfPageLines([word('G', 30, 50), word('D/F#', 350, 50), word('Um verso longo que atravessa o meio da página', 30, 65)], 595),
    ).toHaveLength(2);
  });
  it.each(['', 'Uma letra sem acordes', 'A'.repeat(100_001)])('rejeita imagem/sem texto, sem acordes ou texto acima do limite %#', text => {
    expect(() => songFromPdfText(text)).toThrow();
  });
  it('rejeita coordenadas malformadas antes de criar espaços', () => {
    expect(() => pdfPageLines([word('G', Number.POSITIVE_INFINITY, 50)], 595)).toThrow(/alinhamento/);
    expect(() => pdfPageLines([word('G', 30, 50)], 1_000_000)).toThrow(/grande/);
  });
});
