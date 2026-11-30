import { describe, expect, it } from 'vitest';
import { pendingChordSongs } from './pending-chords';
import { PENDING_CHORDS_CONTENT } from './suggestions';
import type { Service, Song } from '../types';

const song = (id: string, title: string, pending = true): Song =>
  ({ id, title, artist: '', content: pending ? PENDING_CHORDS_CONTENT : '[G]Letra', tagIds: [] }) as unknown as Song;
const service = (id: string, date: string, songIds: string[]): Service => ({
  id,
  date,
  time: '19:00',
  type: 'Culto de domingo',
  notes: '',
  assignments: [],
  repertoire: songIds.map((songId, index) => ({ id: `${id}-${index}`, songId, key: 'G', notes: '' }) as Service['repertoire'][number]),
});

describe('pendingChordSongs', () => {
  it('lists only songs still waiting for chords', () => {
    const result = pendingChordSongs([song('a', 'Alfa'), song('b', 'Beta', false)], [], '2026-12-01');
    expect(result.map(item => item.song.id)).toEqual(['a']);
  });

  it('puts songs already in an upcoming service first, soonest service first', () => {
    const songs = [song('a', 'Alfa'), song('b', 'Beta'), song('c', 'Cedro')];
    const services = [service('s2', '2026-12-14', ['b']), service('s1', '2026-12-07', ['c']), service('old', '2026-11-20', ['a'])];
    const result = pendingChordSongs(songs, services, '2026-12-01');
    expect(result.map(item => [item.song.id, item.nextService?.id])).toEqual([
      ['c', 's1'],
      ['b', 's2'],
      ['a', undefined],
    ]);
  });

  it('counts a service happening today as upcoming', () => {
    const result = pendingChordSongs([song('a', 'Alfa')], [service('s', '2026-12-07', ['a'])], '2026-12-07');
    expect(result[0].nextService?.date).toBe('2026-12-07');
  });
});
