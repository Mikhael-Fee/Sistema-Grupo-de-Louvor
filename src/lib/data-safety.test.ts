import { describe, expect, it } from 'vitest';
import { authError, readAllRows } from './backend';
import { serviceSignature } from './service-signature';
import { buildServiceShareText } from './service-share';
import { servicesInMonth, songsToRehearse } from './member-profile';
import { lastPlayedBefore, playedAgo } from './song-history';
import { waitingDecision } from './suggestions';
import { weeklyRepeats } from '../pages/ServicesPage';
import type { AssignmentStatus, Service, SongSuggestion } from '../types';

const service = (id: string, date: string, status: AssignmentStatus = 'pending', songs = ['m1']): Service => ({
  id,
  date,
  time: '19:00',
  type: 'Ceia',
  notes: '',
  assignments: [
    { id: `${id}-a`, personId: 'p1', function: 'Voz', status },
    { id: `${id}-b`, personId: 'p2', function: 'Violão', status: 'confirmed' },
  ],
  repertoire: songs.map(songId => ({ id: `${id}-${songId}`, songId, key: 'G', notes: '' })),
});

describe('leitura completa das listas', () => {
  const rows = Array.from({ length: 2300 }, (_, index) => index);
  it('continua pedindo mesmo quando o servidor entrega páginas menores que o pedido', async () => {
    const result = await readAllRows<number>(async from => ({ data: rows.slice(from, from + 500), error: null, count: rows.length }));
    expect(result.data).toEqual(rows);
  });
  it('recusa uma lista incompleta em vez de mostrá-la', async () => {
    const result = await readAllRows<number>(async from => ({ data: from ? [] : rows.slice(0, 1000), error: null, count: rows.length }));
    expect(result.data).toEqual([]);
    expect(result.error?.message).toMatch(/incompleta/);
  });
});

describe('quem avisou que não poderá', () => {
  const people = [
    { id: 'p1', name: 'Helena', email: '', functions: ['Voz'] },
    { id: 'p2', name: 'Ana', email: '', functions: ['Violão'] },
  ];
  it('não sai no WhatsApp, e a função aparece em aberto', () => {
    const text = buildServiceShareText(service('s', '2026-11-29', 'declined'), { songs: [], people }, 'x');
    expect(text).not.toContain('Helena');
    expect(text).toContain('*Voz:* a definir');
    const away = [{ id: 'u', personId: 'p1', date: '2026-11-29', note: '' }];
    expect(buildServiceShareText(service('s', '2026-11-29'), { songs: [], people, unavailability: away }, 'x')).not.toContain('Helena');
  });
  it('não conta como escala no mês nem pede ensaio', () => {
    const services = [service('s', '2026-11-29', 'declined')];
    expect(servicesInMonth(services, 'p1', '2026-11-01')).toBe(0);
    expect(servicesInMonth(services, 'p2', '2026-11-01')).toBe(1);
    const songs = [{ id: 'm1', title: 'A' }] as never;
    expect(songsToRehearse({ services, songs }, 'p1', '2026-11-01')).toEqual([]);
    expect(songsToRehearse({ services, songs }, 'p2', '2026-11-01')[0]).toMatchObject({ serviceId: 's', itemId: 's-m1' });
  });
});

it('percebe mudança de outra pessoa, mas ignora respostas de presença', () => {
  const base = service('s', '2026-11-29');
  expect(serviceSignature(service('s', '2026-11-29', 'confirmed'))).toBe(serviceSignature(base));
  expect(serviceSignature(service('s', '2026-11-29', 'pending', ['m1', 'm2']))).not.toBe(serviceSignature(base));
});

it('tentar salvar de novo usa os mesmos cultos repetidos', () => {
  const ids = new Map<string, string>();
  const first = weeklyRepeats(service('s', '2099-03-01'), 3, [], ids);
  // The first copy was stored before the connection dropped.
  const again = weeklyRepeats(service('s', '2099-03-01'), 3, [first[0]], ids);
  expect(again.map(item => item.id)).toEqual(first.map(item => item.id));
});

it('conta a última vez tocada a partir do culto planejado', () => {
  const services = [service('a', '2026-11-01'), service('b', '2026-11-08'), service('c', '2026-12-20')];
  const last = lastPlayedBefore(services, '2026-11-29');
  expect(last.get('m1')).toBe('2026-11-08');
  expect(playedAgo(last.get('m1'), '2026-11-29')).toBe('Tocada 3 semanas antes');
  expect(playedAgo(undefined, '2026-11-29')).toBe('Nunca tocada');
});

it('conta só sugestões abertas como esperando decisão', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const item = (status: string, day: string) => ({ status, statusChangedAt: day, lastActivityAt: day }) as SongSuggestion;
  expect(waitingDecision([item('suggested', '2026-11-30'), item('approved', '2026-11-30'), item('suggested', '2026-01-01')], now)).toBe(1);
  expect(waitingDecision(undefined, now)).toBe(0);
});

it('explica em português os erros de entrada', () => {
  expect(authError(new Error('Invalid login credentials'))).toMatch(/senha incorretos/);
  expect(authError(new Error('Email not confirmed'))).toMatch(/confirmar seu e-mail/);
  expect(authError(new Error('Failed to fetch'))).toMatch(/Sem conexão/);
});
