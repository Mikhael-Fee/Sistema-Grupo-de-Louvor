import type { Service } from '../types';

/**
 * What a save would overwrite in a service, to notice that someone else changed it meanwhile.
 * Presence answers are left out: saving keeps them, and they change all the time.
 */
export function serviceSignature(service: Service): string {
  return JSON.stringify([
    service.date,
    service.time,
    service.type,
    service.notes,
    Boolean(service.isEvent),
    // The order of the team has no meaning on screen.
    service.assignments.map(item => `${item.id}:${item.personId}:${item.function}`).sort(),
    service.repertoire.map(item => [item.id, item.songId, item.key, item.notes, item.youtubeUrl || '']),
  ]);
}
