/** Helpers for the admin "acesso" section: temporary passwords and login dates. */

// No look-alike characters (0/O, 1/l/I), so the password can be dictated or typed from WhatsApp.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz';
const DIGITS = '23456789';

function randomIndex(size: number, random: () => number): number {
  return Math.min(size - 1, Math.floor(random() * size));
}

function cryptoRandom(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] / 2 ** 32;
}

/** Easy to read, e.g. "Louvor-ka7m-42pq". */
export function generateTemporaryPassword(random: () => number = cryptoRandom): string {
  const chunk = () =>
    Array.from({ length: 4 }, (_, index) => {
      const pool = index % 2 ? DIGITS : LETTERS;
      return pool[randomIndex(pool.length, random)];
    }).join('');
  return `Louvor-${chunk()}-${chunk()}`;
}

export function validTemporaryPassword(password: string): string | null {
  if (password.length < 8) return 'Use pelo menos 8 caracteres.';
  if (new TextEncoder().encode(password).length > 72) return 'Use no máximo 72 caracteres.';
  if (password.trim() !== password) return 'Tire os espaços do começo e do fim.';
  return null;
}

/** "Nunca entrou", "Hoje às 14:05", "12/11/2026". */
export function lastAccessLabel(iso: string | undefined, now = new Date()): string {
  if (!iso) return 'Nunca entrou';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Nunca entrou';
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const day = (value: Date) => value.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  if (day(date) === day(now)) return `Hoje às ${time}`;
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (day(date) === day(yesterday)) return `Ontem às ${time}`;
  return day(date);
}

/** Message the admin can paste on WhatsApp for the member. */
export function temporaryPasswordMessage(name: string, email: string, password: string, appUrl: string): string {
  const first = name.trim().split(/\s+/)[0] || '';
  return [
    `Oi${first ? `, ${first}` : ''}! Liberei seu acesso ao Candeia.`,
    `Entre em ${appUrl}`,
    `E-mail: ${email}`,
    `Senha temporária: ${password}`,
    'No primeiro acesso o app vai pedir para você criar sua própria senha.',
  ].join('\n');
}
