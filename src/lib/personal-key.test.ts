import { beforeEach, describe, expect, it, vi } from 'vitest';
import { capoOptions, readPersonal, shapeKey, suggestedCapo, writePersonal } from './personal-key';
import { pedalAction } from './setlist-navigation';

describe('tom pessoal e capotraste', () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
      clear: () => items.clear(),
    });
  });

  it('calcula as formas com capotraste', () => {
    expect(shapeKey('A', 2)).toBe('G');
    expect(shapeKey('C', 0)).toBe('C');
    expect(shapeKey('C', 3)).toBe('A');
    expect(shapeKey('Eb', 1)).toBe('D');
  });

  it('sugere a casa mais baixa com formas fáceis', () => {
    expect(suggestedCapo('Bb')).toMatchObject({ capo: 1, shape: 'A' });
    expect(suggestedCapo('F')).toMatchObject({ capo: 1, shape: 'E' });
    expect(suggestedCapo('G')).toBeNull();
    expect(capoOptions('A')).toHaveLength(8);
  });

  it('guarda por música só neste aparelho e ignora valores estranhos', () => {
    expect(readPersonal('s1')).toEqual({});
    writePersonal('s1', { key: 'G', capo: 2 });
    writePersonal('s2', { capo: 3 });
    expect(readPersonal('s1')).toEqual({ key: 'G', capo: 2 });
    expect(readPersonal('s2')).toEqual({ capo: 3 });
    writePersonal('s1', {});
    expect(readPersonal('s1')).toEqual({});
    localStorage.setItem('candeia.personal.v1', JSON.stringify({ s3: { key: 'H', capo: 40 } }));
    expect(readPersonal('s3')).toEqual({});
    localStorage.setItem('candeia.personal.v1', 'não é json');
    expect(readPersonal('s1')).toEqual({});
  });
});

describe('pedal e teclado no modo palco', () => {
  it('desce a tela e, no fim, passa para a próxima', () => {
    expect(pedalAction('PageDown', null, true, false)).toBe('down');
    expect(pedalAction('ArrowDown', null, false, true)).toBe('next');
    expect(pedalAction(' ', null, false, false)).toBe('down');
  });
  it('sobe a tela e, no topo, volta para a anterior', () => {
    expect(pedalAction('PageUp', null, false, false)).toBe('up');
    expect(pedalAction('ArrowUp', null, true, false)).toBe('previous');
  });
  it('ignora outras teclas', () => {
    expect(pedalAction('a', null, false, false)).toBeNull();
    expect(pedalAction('ArrowRight', null, false, false)).toBeNull();
  });
});
