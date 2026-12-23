import { describe, expect, it } from 'vitest';
import { buildCifraClubSearchUrl, chordSheetMetadata, cleanChordSheet, normalizeCifraClubUrl, parseCifraClubText } from './cifraclub';
import { stripChords, transposeContent } from './music';

describe('importação de texto do Cifra Club', () => {
  it('alinha acordes e baixo invertido sem perder os caracteres da letra', () => {
    const parsed = parseCifraClubText('Tom: C\r\nC       G/B\r\nGraça e paz\r\nAm7     F\r\nVem nos guiar');
    expect(parsed).toEqual({ originalKey: 'C', content: '[C]Graça e [G/B]paz\n[Am7]Vem nos [F]guiar' });
    expect(stripChords(parsed.content)).toBe('Graça e paz\nVem nos guiar');
    expect(transposeContent(parsed.content, 'C', 'D')).toBe('[D]Graça e [A/C#]paz\n[Bm7]Vem nos [G]guiar');
  });

  it('normaliza tom enarmônico, símbolos e extensões que continuam transponíveis', () => {
    const parsed = parseCifraClubText('Tom: D♭\nF♯m7(b5)   G♯7(9)/B♯\nLuz e paz para nós');
    expect(parsed.originalKey).toBe('Db');
    // Um tom menor usa os acordes da relativa maior: C#m → E, Gm → Bb.
    expect(parseCifraClubText('Tom: C♯m\nF♯m7(b5)\nLuz').originalKey).toBe('E');
    expect(parseCifraClubText('Tom: Gm\nGm  F\nLuz').originalKey).toBe('Bb');
    expect(parsed.content).toBe('[F#m7(b5)]Luz e paz p[G#7(9)/B#]ara nós');
    expect(transposeContent(parsed.content, 'Db', 'D')).toBe('[Gm7(b5)]Luz e paz p[A7(9)/C#]ara nós');
  });

  it('expande tabulações e mantém espaços quando um acorde termina após a letra', () => {
    const parsed = parseCifraClubText('C\tG\nPaz e luz\n\nD          A\nAmém');
    expect(parsed.content).toBe('[C]Paz e lu[G]z\n\n[D]Amém       [A]');
    expect(stripChords(parsed.content)).toBe('Paz e luz\n\nAmém       ');
  });

  it('preserva seções, introdução instrumental, repetições e cifras já inline', () => {
    const parsed = parseCifraClubText('[Intro] C  G/B  Am\n\n[Refrão]\nC  F\nÉs luz\n\n| C  G | (2x)\n[C]Já [G/B]está aqui');
    expect(parsed.content).toBe('[Intro] [C]  [G/B]  [Am]\n\n[Refrão]\n[C]És [F]luz\n\n| [C]  [G] | (2x)\n[C]Já [G/B]está aqui');
    expect(transposeContent(parsed.content, 'C', 'D')).toContain('[Intro] [D]  [A/C#]  [Bm]');
  });

  it('conserva letras sem acordes e não inventa o tom sem cabeçalho reconhecido', () => {
    const text = '[Primeira parte]\nA paz vem amanhã\nCoração em ti\n\n[Refrão]\nSeguimos em paz';
    expect(parseCifraClubText(text)).toEqual({ content: text });
    expect(parseCifraClubText('Tom: desconhecido\nCanção de fé')).toEqual({ content: 'Tom: desconhecido\nCanção de fé' });
  });

  it('mantém acordes instrumentais em linhas separadas de cabeçalhos e outras cifras', () => {
    expect(parseCifraClubText('C G\n[Refrão]\nAm F\nD E\n\nLuz').content).toBe('[C] [G]\n[Refrão]\n[Am] [F]\n[D] [E]\n\nLuz');
    expect(() => parseCifraClubText('  ')).toThrow('Cole a letra');
    expect(() => parseCifraClubText('a'.repeat(100_001))).toThrow('100.000');
  });

  it('preserva texto colado com acordes malformados ou colchetes abertos sem travar a conversão', () => {
    const malformed = `C${'1'.repeat(26)}x`;
    expect(parseCifraClubText(`${malformed}\nPalavra`).content).toBe(`${malformed}\nPalavra`);
    const markers = '['.repeat(50_000);
    expect(parseCifraClubText(`${markers}\n[C♯]Paz`).content).toBe(`${markers}\n[C#]Paz`);
  });

  it('remove tablaturas e aparelhos de violão conservando letra, rótulos e introdução com acordes', () => {
    const input =
      'Afinação: E A D G B E\nCapotraste na 3ª casa\n[Intro] G D/F# Em\n\nTablatura:\nE|--0--2--3---|\nB|--1--0--0---|\nG|--0--0--0---|\nD|--2--0--0---|\nA|--3--2--2---|\nE|-----3--3---|\n\n[Refrão]\nG       C\nUma luz nos guia\nE\nA\nCoração em paz';
    const cleaned = cleanChordSheet(input);
    expect(cleaned).not.toMatch(/Afinação|Capotraste|Tablatura|\|--/);
    expect(cleaned).toContain('[Intro] G D/F# Em');
    expect(cleaned).toContain('[Refrão]');
    expect(cleaned).toContain('E\nA\nCoração em paz');
    const parsed = parseCifraClubText(input);
    expect(parsed.content).toContain('[Intro] [G] [D/F#] [Em]');
    expect(parsed.content).toContain('[G]Uma luz [C]nos guia');
  });

  it('limpa também o ChordPro salvo sem apagar versos e repetições musicais', () => {
    const input =
      '[Intro] [G] [D/F#]\nE|----0----|\n[A]|----2----|\n[Refrão]\n[G]A luz [C]está aqui\n| [G] [C] | (2x)\nA afinação do coração\nSem capotraste no caminho';
    expect(cleanChordSheet(input)).toBe(
      '[Intro] [G] [D/F#]\n[Refrão]\n[G]A luz [C]está aqui\n| [G] [C] | (2x)\nA afinação do coração\nSem capotraste no caminho',
    );
  });

  it('remove diagramas explícitos, mas conserva acordes com letra e barras de repetição', () => {
    const input =
      'Diagramas dos acordes\nE A D G B E\nC x32010\nG: 320003\nDm x x 0 2 3 1\n\n[G]Luz\n| C G |\nC\n|---|---|\n| ● |   |\n|   | ● |\n\n[Refrão]\nSegue a canção';
    expect(cleanChordSheet(input)).toBe('\n[G]Luz\n| C G |\nC\n\n[Refrão]\nSegue a canção');
  });

  it('remove captions de tab intro e solo, conservando seções instrumentais com acordes', () => {
    const input =
      '[Intro] [G] [A] [D]\n[Tab Intro]\nParte 1 de 2\n\ne|--0h2p0-----|\nB|--3---3-----|\nG|--2---------|\nD|--0---------|\nA|------------|\nE|------------|\n\n[Solo] [Em] [Am]\nTab - Solo\n(Parte 2 de 2)\ne|--12b(14)r12--10/12--|\nB|--10~~--------------|\nG|--------------------|\nD|--------------------|\nA|--------------------|\nE|--------------------|\n\n[G]Cantamos juntos, eu nunca estou solo';
    const cleaned = cleanChordSheet(input);
    expect(cleaned).not.toMatch(/Tab|e\||B\||G\||D\||A\||E\||12b/);
    expect(cleaned).toContain('[Intro] [G] [A] [D]');
    expect(cleaned).toContain('[Solo] [Em] [Am]');
    expect(cleaned).not.toContain('Parte');
    expect(cleaned).toContain('[G]Cantamos juntos, eu nunca estou solo');
  });

  it('limpa tablatura com hífens e barras Unicode, casas curtas e linhas abertas', () => {
    const input = 'Tablatura da introdução\ne │ ––0–2– │\nB┃−−3−−3−\nG¦──2──\nD | -0- |\nA|0h2p0\nE|——x——\n\n[Refrão]\n[G]Luz [A]em [D]nós';
    expect(cleanChordSheet(input)).toBe('\n[Refrão]\n[G]Luz [A]em [D]nós');
  });

  it('remove continuações da tab quebradas pela impressão sem apagar separadores comuns', () => {
    const input =
      '[Tab Solo]\ne|-----7h9--9/11-------\n------11p9------7-------|\nB|-----7---------------\n------7------<12>-------|\n\n[Intro] G A D\n\n----------\nA paz nasceu\n| C G | (2x)';
    const cleaned = cleanChordSheet(input);
    expect(cleaned).toBe('\n[Intro] G A D\n\n----------\nA paz nasceu\n| C G | (2x)');
    expect(parseCifraClubText(input).content).toBe('[Intro] [G] [A] [D]\n\n----------\nA paz nasceu\n| [C] [G] | (2x)');
  });

  it('preserva acordes junto de captions e elimina captions de tab isoladas sem perder versos', () => {
    const input =
      '[TabIntro] G A D\n[Tab Solo] [Em] [Am]\n[Tab Intro] e|---0---2---|\n[Tab Solo]\nTablatura - Solo 2\nTab (Intro)\nIntro (Tab)\n\nSolo de amor em tua voz\nA\nE\n[G]Meu solo encontra paz';
    const cleaned = cleanChordSheet(input);
    expect(cleaned).toBe('[Intro] G A D\n[Solo] [Em] [Am]\n[Intro]\n\nSolo de amor em tua voz\nA\nE\n[G]Meu solo encontra paz');
    expect(parseCifraClubText(input).content).toContain('[Intro] [G] [A] [D]');
  });

  it('reconhece um grupo de tablatura sem nomes das cordas, mas conserva uma linha avulsa', () => {
    const input =
      '-----0h2----|\n-----3-----|\n-----2-----|\n----------|\n----------|\n----------|\n\n[Solo] [G] [A]\n\n-----0-----\n[G]Luz no caminho';
    expect(cleanChordSheet(input)).toBe('\n[Solo] [G] [A]\n\n-----0-----\n[G]Luz no caminho');
  });

  it('não confunde palavras de letras com captions nem processa cifras acima do limite', () => {
    const input =
      'Tabuleiro de amor\nTab intro para cantar\nA tablatura da introdução toca em meu coração\nSolo\n[Intro]\n[Solo]\nParte 1 de 2\nG A D\nA|uma palavra\nE | 3';
    expect(cleanChordSheet(input)).toBe(input);
    expect(cleanChordSheet('Capotraste: 0\nParte 1 de 2\n[G]A paz chegou')).toBe('Parte 1 de 2\n[G]A paz chegou');
    expect(() => cleanChordSheet('a'.repeat(100_001))).toThrow('100.000');
    expect(cleanChordSheet(`Tab${' '.repeat(50_000)}com palavras`)).toBe(`Tab${' '.repeat(50_000)}com palavras`);
  });

  it('usa o tom das posições indicado na fonte, sem somar o capotraste de novo', () => {
    const input = 'Tom: Bb (forma dos acordes no tom de G)\nCapotraste na 3ª casa\nG     D/F#\nLuz em paz';
    const parsed = parseCifraClubText(input);
    expect(parsed.originalKey).toBe('G');
    expect(parsed.soundingKey).toBe('Bb');
    expect(parsed.capo).toBe(3);
    expect(transposeContent(parsed.content, parsed.originalKey!, 'Bb')).toBe('[Bb]Luz em[F/A] paz');
    expect(stripChords(parsed.content)).toBe('Luz em paz');
  });

  it('não atribui o tom que soa a posições com capotraste sem forma explícita', () => {
    const parsed = parseCifraClubText('Tom: Bb\nCapotraste: 3\nG\nLuz');
    expect(parsed.originalKey).toBeUndefined();
    expect(parsed.soundingKey).toBe('Bb');
    expect(parsed.capo).toBe(3);
    expect(parsed.keyUnknownReason).toContain('posições');
    expect(parsed.content).toBe('[G]Luz');
    expect(chordSheetMetadata('Tom: G\nCapotraste: 0')).toEqual({ originalKey: 'G', capo: 0 });
    expect(chordSheetMetadata('G\nLuz')).toEqual({});
  });

  it('preserva linhas extensas malformadas sem retrocesso em espaços repetidos', () => {
    const padding = ' '.repeat(50_000);
    for (const text of [`${padding}texto`, `C${padding}texto`, `Capotraste${padding}texto`, `|${padding}texto`]) {
      expect(cleanChordSheet(text)).toBe(text);
      expect(parseCifraClubText(text).content).toBe(text.trim());
    }
  });
});

describe('referências do Cifra Club', () => {
  it('codifica consultas e normaliza o endereço canônico sem parâmetros de rastreamento', () => {
    const url = new URL(buildCifraClubSearchUrl(' Canção & luz ', ' Grupo / local '));
    expect(url.hostname).toBe('www.cifraclub.com.br');
    expect(url.searchParams.get('q')).toBe('Canção & luz Grupo / local');
    expect(normalizeCifraClubUrl('https://cifraclub.com.br/equipe/cancao?utm_source=teste#tom')).toBe(
      'https://www.cifraclub.com.br/equipe/cancao/',
    );
  });

  it('rejeita links externos, credenciais, caminhos de conta e protocolos inseguros', () => {
    for (const url of [
      'http://www.cifraclub.com.br/equipe/cancao/',
      'https://www.cifraclub.com.br.evil.test/equipe/cancao/',
      'https://user@www.cifraclub.com.br/equipe/cancao/',
      'https://www.cifraclub.com.br:8443/equipe/cancao/',
      'https://www.cifraclub.com.br/login/',
      'javascript:alert(1)',
    ]) {
      expect(normalizeCifraClubUrl(url)).toBeNull();
    }
  });
});

describe('acordes que antes ficavam sem colchetes', () => {
  it('reconhece alterações escritas depois do número e o diminuto com º', () => {
    expect(parseCifraClubText('E7(9-)    A\nSenhor eu te amo').content).toBe('[E7(9-)]Senhor eu [A]te amo');
    expect(parseCifraClubText('F#m7(5-)  B7\nSenhor eu te amo').content).toBe('[F#m7(5-)]Senhor eu [B7]te amo');
    expect(parseCifraClubText('A7(9+)  D\nSenhor eu te amo').content).toBe('[A7(9+)]Senhor e[D]u te amo');
    expect(parseCifraClubText('Cm(7M)  Bº  C(add9)\nlevanta e anda agora').content).toBe('[Cm(7M)]levanta [Bº]e an[C(add9)]da agora');
  });

  it('mantém o nome da parte e marca os acordes da linha instrumental', () => {
    expect(parseCifraClubText('Intro: F  G  Am\n\nSenhor').content).toBe('Intro: [F]  [G]  [Am]\n\nSenhor');
    expect(parseCifraClubText('Solo F G Am\nF   G\nlyrics').content).toBe('Solo [F] [G] [Am]\n[F]lyri[G]cs');
    expect(parseCifraClubText('Pré-refrão: C  G/B\nTe louvarei').content).toBe('Pré-refrão: [C]  [G/B]\nTe louvarei');
  });

  it('não perde os colchetes por causa de traços, setas, reticências ou N.C.', () => {
    expect(parseCifraClubText('F  G  -  Am\nSenhor eu te amo').content).toBe('[F]  [G]  -  [Am]\nSenhor eu te amo');
    expect(parseCifraClubText('F  G/B  Am  →  C  ...\nSenhor').content).toBe('[F]  [G/B]  [Am]  →  [C]  ...\nSenhor');
    expect(parseCifraClubText('N.C.   F   G\nSenhor eu te amo').content).toBe('N.C.   [F]   [G]\nSenhor eu te amo');
  });

  it('continua tratando letras comuns como letra', () => {
    expect(parseCifraClubText('Ele disse: vem\nE eu fui').content).toBe('Ele disse: vem\nE eu fui');
    expect(parseCifraClubText('Refrão:\nSanto, santo').content).toBe('Refrão:\nSanto, santo');
  });
});

describe('cifra lida no celular, com as linhas quebradas pelo Cifra Club', () => {
  // Cada linha original começa com um espaço de largura zero; os pedaços seguintes, não.
  const z = '​';
  const phone = [
    `${z}[Intro] A# F  Cm  Gm  A#`,
    '',
    `${z}A#                              `,
    `${z}O que se pode fazer pra trazer a`,
    '     F',
    ' presença de novo?',
    `${z}Cm                             `,
    `${z}Aquebrantado, atrair novamente `,
    'Gm       F',
    'o Noivo  ',
    `${z}A#                              `,
    `${z}O que se pode fazer pra `,
    '        F',
    'finalmente despertar um povo?',
    `${z}Eb`,
    `${z}Por que não aqui?`,
    `${z}                F`,
    `${z}Por que não agora?`,
    `${z}                           `,
    `${z}Dos seus jovens, eu chamei `,
    '      Gm',
    'nazireus',
    `${z}Até que Ele venha, até que Ele venha e chova`,
    ' justiça',
  ].join('\n');

  it('junta os pedaços de volta e coloca todos os acordes entre colchetes', () => {
    expect(parseCifraClubText(phone).content).toBe(
      [
        '[Intro] [A#] [F]  [Cm]  [Gm]  [A#]',
        '',
        '[A#]O que se pode fazer pra trazer a pres[F]ença de novo?',
        '[Cm]Aquebrantado, atrair novamente [Gm]o Noivo  [F]',
        '[A#]O que se pode fazer pra finalmen[F]te despertar um povo?',
        '[Eb]Por que não aqui?',
        'Por que não agor[F]a?',
        'Dos seus jovens, eu chamei nazire[Gm]us',
        'Até que Ele venha, até que Ele venha e chova justiça',
      ].join('\n'),
    );
  });

  it('remove caracteres invisíveis que impediam reconhecer a linha de acordes', () => {
    expect(parseCifraClubText('​F    C\n​Luz do mundo').content).toBe('[F]Luz d[C]o mundo');
    expect(parseCifraClubText('﻿G⁠  D\nPaz').content).toBe('[G]Paz[D]');
  });
  it('parênteses soltos, ponto perdido e anotação não separam os acordes da letra', () => {
    expect(parseCifraClubText('G  C ( Bm  E7 )\nNossa luz nos guia').content).toBe('[G]Nos[C]sa l[Bm]uz n[E7]os guia');
    expect(parseCifraClubText('   Eb/G             .\nNossa luz').content).toBe('Nos[Eb/G]sa luz');
    expect(parseCifraClubText('   D    (Riff 1)\nNossa luz').content).toBe('(Riff 1)\nNos[D]sa luz');
    expect(parseCifraClubText('   D    Passagem\nNossa luz').content).toBe('Passagem\nNos[D]sa luz');
  });
  it('fileira toda entre parênteses ou com anotação no começo continua instrumental', () => {
    expect(parseCifraClubText('( G  D )\nNossa luz').content).toBe('( [G]  [D] )\nNossa luz');
    expect(parseCifraClubText('[Intro] (Frase)  G  D/F#\n        (Frase)  G  D\nNossa luz').content).toBe(
      '[Intro] (Frase)  [G]  [D/F#]\n        (Frase)  [G]  [D]\nNossa luz',
    );
    expect(parseCifraClubText('( D  A7(9)  E)\n(G  C7(9))\nNossa luz').content).toBe('( [D]  [A7(9)]  [E])\n([G]  [C7(9)])\nNossa luz');
    expect(parseCifraClubText('G   (Bm)\nNossa luz').content).toBe('[G]Nossa[Bm] luz');
    expect(parseCifraClubText('G\nE (Nossa luz)').content).toBe('[G]E (Nossa luz)');
  });
  it('remove o título de tablatura com duas partes', () => {
    expect(cleanChordSheet('[Intro] G D\n[Tab - Solo Intro]\nNossa luz')).toBe('[Intro] G D\nNossa luz');
  });
});
