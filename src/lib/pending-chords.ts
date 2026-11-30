import { isPendingChords } from './suggestions';
import type { Service, Song } from '../types';

export interface PendingChordSong {
  song: Song;
  /** The next service (today or later) that already has this song in its repertoire. */
  nextService?: Pick<Service, 'id' | 'date' | 'time' | 'type'>;
}

/**
 * Songs approved in Sugestões still wait for someone to add the chords.
 * The ones already placed in an upcoming service come first, soonest service first, so nobody gets to the
 * rehearsal without the chord sheet.
 */
export function pendingChordSongs(songs: Song[], services: Service[], today: string): PendingChordSong[] {
  const upcoming = services
    .filter(service => service.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  return songs
    .filter(isPendingChords)
    .map(song => {
      const service = upcoming.find(candidate => candidate.repertoire.some(item => item.songId === song.id));
      return service ? { song, nextService: { id: service.id, date: service.date, time: service.time, type: service.type } } : { song };
    })
    .sort((a, b) => {
      if (a.nextService && b.nextService)
        return a.nextService.date.localeCompare(b.nextService.date) || a.song.title.localeCompare(b.song.title, 'pt-BR');
      if (a.nextService || b.nextService) return a.nextService ? -1 : 1;
      return a.song.title.localeCompare(b.song.title, 'pt-BR');
    });
}
