import { describe, expect, it } from 'vitest';
import { MAX_REPEAT_WEEKS, newService, popularServiceTypes, weeklyRepeats } from '../pages/ServicesPage';

describe('weeklyRepeats', () => {
  const base = { ...newService('2026-12-06'), type: 'Culto de Domingo', notes: 'Ensaio às 17h', isEvent: true };
  const withTeam = {
    ...base,
    assignments: [{ id: 'a', personId: 'p', function: 'Voz' }],
    repertoire: [{ id: 'r', songId: 's', key: 'C', notes: '' }],
  };

  it('creates the next weeks with the same details but no team or songs', () => {
    const copies = weeklyRepeats(withTeam, 3, []);
    expect(copies.map(copy => copy.date)).toEqual(['2026-12-13', '2026-12-20', '2026-12-27']);
    for (const copy of copies) {
      expect(copy).toMatchObject({ time: base.time, type: 'Culto de Domingo', notes: 'Ensaio às 17h', isEvent: true });
      expect(copy.assignments).toEqual([]);
      expect(copy.repertoire).toEqual([]);
      expect(copy.id).not.toBe(base.id);
    }
    expect(new Set(copies.map(copy => copy.id)).size).toBe(3);
  });

  it('crosses months and years', () => {
    expect(weeklyRepeats({ ...base, date: '2026-12-27' }, 2, []).map(copy => copy.date)).toEqual(['2027-01-03', '2027-01-10']);
  });

  it('skips dates that already have a service at the same time', () => {
    const existing = [
      { ...newService('2026-12-13'), time: base.time },
      { ...newService('2026-12-20'), time: '09:00' },
    ];
    expect(weeklyRepeats(base, 2, existing).map(copy => copy.date)).toEqual(['2026-12-20']);
  });

  it('ignores invalid input and caps the number of weeks', () => {
    expect(weeklyRepeats({ ...base, date: '' }, 3, [])).toEqual([]);
    expect(weeklyRepeats(base, 0, [])).toEqual([]);
    expect(weeklyRepeats(base, 99, [])).toHaveLength(MAX_REPEAT_WEEKS);
  });
});

describe('popularServiceTypes', () => {
  it('puts the most used types first', () => {
    const services = ['Ceia', 'Ceia', 'Jovens'].map(type => ({ ...newService('2026-12-06'), type }));
    expect(popularServiceTypes(services, 3)).toEqual(['Ceia', 'Jovens', 'Culto de Domingo']);
  });
});
