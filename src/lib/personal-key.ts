import { KEYS } from './music';

/**
 * Each musician's own view of a song, kept only on this device: the key they like to read it in
 * and the capo fret they play with. Nothing here changes the church's or the service's key.
 */
export interface PersonalSetting {
  key?: string;
  capo?: number;
}

const STORE_KEY = 'candeia.personal.v1';
export const MAX_CAPO = 7;
/** Shapes most players find easiest on guitar and violão. */
const EASY_SHAPES = new Set(['C', 'G', 'D', 'A', 'E']);

function readAll(): Record<string, PersonalSetting> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function readPersonal(songId: string): PersonalSetting {
  const value = readAll()[songId];
  if (!value || typeof value !== 'object') return {};
  const key = typeof value.key === 'string' && KEYS.includes(value.key) ? value.key : undefined;
  const capo = Number.isInteger(value.capo) && value.capo! > 0 && value.capo! <= MAX_CAPO ? value.capo : undefined;
  return { ...(key ? { key } : {}), ...(capo ? { capo } : {}) };
}

export function writePersonal(songId: string, setting: PersonalSetting): PersonalSetting {
  const clean: PersonalSetting = {};
  if (setting.key && KEYS.includes(setting.key)) clean.key = setting.key;
  if (setting.capo && setting.capo > 0 && setting.capo <= MAX_CAPO) clean.capo = Math.round(setting.capo);
  try {
    const all = readAll();
    if (clean.key || clean.capo) all[songId] = clean;
    else delete all[songId];
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* Preference only: private windows may block storage. */
  }
  return clean;
}

/** The chord shapes to play with a capo so the song still sounds in `soundKey` (A with capo 2 → G shapes). */
export function shapeKey(soundKey: string, capo: number): string {
  const index = KEYS.indexOf(soundKey);
  if (index < 0 || !capo) return soundKey;
  return KEYS[(((index - capo) % 12) + 12) % 12];
}

export interface CapoOption {
  capo: number;
  shape: string;
  easy: boolean;
}

/** Every capo fret from none to MAX_CAPO, with the shapes it gives and whether those shapes are easy. */
export function capoOptions(soundKey: string): CapoOption[] {
  return Array.from({ length: MAX_CAPO + 1 }, (_, capo) => {
    const shape = shapeKey(soundKey, capo);
    return { capo, shape, easy: EASY_SHAPES.has(shape) };
  });
}

/** The lowest capo fret that gives easy shapes, or null when the key is already easy or none fits. */
export function suggestedCapo(soundKey: string): CapoOption | null {
  const options = capoOptions(soundKey);
  if (options[0].easy) return null;
  return options.find(option => option.easy) ?? null;
}
