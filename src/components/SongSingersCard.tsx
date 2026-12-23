import { useState } from 'react';
import { Mic2 } from 'lucide-react';
import { useMinistry } from '../context/MinistryContext';
import type { Song } from '../types';
import { FormError } from './ui';

/**
 * The key each singer sings this song in, the same list as "Meus tons" in the profile. Unlike the
 * reading key kept on the device, the whole team sees it and leaders get it when planning a service.
 */
export default function SongSingersCard({ song, viewKey, onKey }: { song: Song; viewKey: string; onKey: (key: string) => void }) {
  const { data, profile, profilesEnabled, offlineSavedAt, busy, setSongKey } = useMinistry();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!profilesEnabled) return null;
  const me = data.people.find(person => person.id === profile?.personId);
  const singers = (data.songKeys ?? [])
    .filter(item => item.songId === song.id)
    .flatMap(item => {
      const person = data.people.find(candidate => candidate.id === item.personId && candidate.active !== false);
      return person ? [{ person, key: item.key }] : [];
    })
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'pt-BR'));
  const mine = singers.find(item => item.person.id === me?.id)?.key;
  const canSave = Boolean(me?.functions.includes('Voz') && !offlineSavedAt);
  if (!singers.length && !canSave) return null;
  async function save(key: string) {
    if (!me) return;
    setSaving(true);
    setError(null);
    try {
      await setSongKey(me.id, song.id, key);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o seu tom.');
    } finally {
      setSaving(false);
    }
  }
  const disabled = saving || busy;
  return (
    <section className="card song-note-card song-singers" aria-labelledby="song-singers-title">
      <h2 id="song-singers-title">
        <Mic2 size={18} />
        Quem canta em qual tom
      </h2>
      {singers.length > 0 ? (
        <ul>
          {singers.map(item => (
            <li key={item.person.id}>
              <span>
                {item.person.name}
                {item.person.id === me?.id && <span className="you-tag">você</span>}
              </span>
              <button type="button" className="key-badge" aria-label={`Ver a cifra em ${item.key}`} onClick={() => onKey(item.key)}>
                {item.key}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Ninguém informou o tom ainda.</p>
      )}
      {canSave && (
        <div className="song-singers-mine">
          {mine !== viewKey && (
            <button type="button" className="button button-secondary" disabled={disabled} onClick={() => void save(viewKey)}>
              Eu canto em {viewKey}
            </button>
          )}
          {mine && (
            <button type="button" className="button button-ghost" disabled={disabled} onClick={() => void save('')}>
              Remover meu tom
            </button>
          )}
          <small className="muted">A equipe vê, e o tom aparece para quem monta o culto.</small>
        </div>
      )}
      <FormError error={error} />
    </section>
  );
}
