import { describe, expect, it } from 'vitest';
import { generateTemporaryPassword, lastAccessLabel, temporaryPasswordMessage, validTemporaryPassword } from './account-access';

describe('generateTemporaryPassword', () => {
  it('builds a readable password without look-alike characters', () => {
    const password = generateTemporaryPassword();
    expect(password).toMatch(/^Louvor-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(password.slice(7)).not.toMatch(/[01lio]/);
    expect(validTemporaryPassword(password)).toBeNull();
  });
  it('uses the given random source', () => {
    expect(generateTemporaryPassword(() => 0)).toBe('Louvor-a2a2-a2a2');
    expect(generateTemporaryPassword(() => 0.9999999)).toBe('Louvor-z9z9-z9z9');
  });
  it('varies between calls', () => {
    expect(new Set(Array.from({ length: 20 }, () => generateTemporaryPassword())).size).toBeGreaterThan(15);
  });
});

describe('validTemporaryPassword', () => {
  it('matches the database rules', () => {
    expect(validTemporaryPassword('curta')).toMatch(/8/);
    expect(validTemporaryPassword(' Senha123')).toMatch(/espaços/);
    expect(validTemporaryPassword('x'.repeat(73))).toMatch(/72/);
    expect(validTemporaryPassword('Senha-boa-1')).toBeNull();
  });
});

describe('lastAccessLabel', () => {
  const now = new Date('2026-11-28T17:00:00Z');
  it('describes the last sign in', () => {
    expect(lastAccessLabel(undefined, now)).toBe('Nunca entrou');
    expect(lastAccessLabel('2026-11-28T15:05:00Z', now)).toBe('Hoje às 12:05');
    expect(lastAccessLabel('2026-11-27T15:05:00Z', now)).toBe('Ontem às 12:05');
    expect(lastAccessLabel('2026-11-02T15:05:00Z', now)).toBe('02/11/2026');
  });
});

describe('temporaryPasswordMessage', () => {
  it('has everything the member needs', () => {
    const text = temporaryPasswordMessage('João Pedro', 'joao@example.com', 'Louvor-ab23-cd45', 'https://app.example');
    expect(text).toContain('Oi, João!');
    expect(text).toContain('E-mail: joao@example.com');
    expect(text).toContain('Senha temporária: Louvor-ab23-cd45');
    expect(text).toContain('https://app.example');
  });
});
