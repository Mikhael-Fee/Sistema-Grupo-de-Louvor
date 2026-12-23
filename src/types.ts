export type Role = 'admin' | 'leader' | 'musician';
export interface Profile {
  id: string;
  name: string;
  role: Role;
  approved: boolean;
  personId?: string;
  photoUrl?: string;
  /** Set when an admin gave a temporary password; the member must choose a new one. */
  mustChangePassword?: boolean;
}
/** Login details of an account, visible only to approved admins. */
export interface AccountInfo {
  id: string;
  email: string;
  emailConfirmed: boolean;
  createdAt?: string;
  lastSignInAt?: string;
  mustChangePassword: boolean;
}
export interface Tag {
  id: string;
  name: string;
  color: string;
}
export interface Person {
  id: string;
  name: string;
  email: string;
  functions: string[];
  photoUrl?: string;
  accountPhotoUrl?: string;
  active?: boolean;
  /** Birthday without the year (migration 010). */
  birthMonth?: number;
  birthDay?: number;
  /** Digits only, with the country code (migration 010). */
  whatsapp?: string;
}
/** The key one person sings a song in (migration 010). */
export interface PersonSongKey {
  personId: string;
  songId: string;
  key: string;
}
export interface Song {
  id: string;
  title: string;
  artist: string;
  originalKey: string;
  churchKey: string;
  content: string;
  youtubeUrl: string;
  notes: string;
  tagIds: string[];
}
export type AssignmentStatus = 'pending' | 'confirmed' | 'declined';
/** status is absent until the presence-confirmation database update is applied. */
export interface Assignment {
  id: string;
  personId: string;
  function: string;
  status?: AssignmentStatus;
  statusNote?: string;
  /** The date or time changed after the person was told; absent until migration 014 is applied. */
  rescheduled?: boolean;
}
export interface Unavailability {
  id: string;
  personId: string;
  date: string;
  note: string;
}
export interface SetlistItem {
  id: string;
  songId: string;
  key: string;
  notes: string;
  youtubeUrl?: string;
}
export interface Service {
  id: string;
  date: string;
  time: string;
  type: string;
  notes: string;
  isEvent?: boolean;
  assignments: Assignment[];
  repertoire: SetlistItem[];
}
export type SuggestionStatus = 'suggested' | 'reviewing' | 'approved' | 'declined';
export interface SuggestionComment {
  id: string;
  authorPersonId?: string;
  authorName: string;
  body: string;
  createdAt: string;
  mine: boolean;
}
/** A song someone wants the team to learn (migration 011). Not tied to a service. */
export interface SongSuggestion {
  id: string;
  title: string;
  artist: string;
  videoId: string;
  videoTitle: string;
  channel: string;
  status: SuggestionStatus;
  statusNote: string;
  songId?: string;
  mine: boolean;
  authorPersonId?: string;
  authorName: string;
  createdAt: string;
  statusChangedAt: string;
  lastActivityAt: string;
  tagIds: string[];
  votes: number;
  votedByMe: boolean;
  comments: SuggestionComment[];
}
export interface MinistryData {
  songs: Song[];
  tags: Tag[];
  people: Person[];
  services: Service[];
  /** Absent until the database update is applied. */ unavailability?: Unavailability[];
  /** Absent until migration 010 is applied. */ songKeys?: PersonSongKey[];
  /** Absent until migration 011 is applied. */ suggestions?: SongSuggestion[];
}
export const ROLE_LABELS: Record<Role, string> = { admin: 'Administrador', leader: 'Líder', musician: 'Músico / vocalista' };
export const FUNCTIONS = ['Voz', 'Teclado', 'Violão', 'Guitarra', 'Baixo', 'Bateria', 'Percussão'];
export const SERVICE_TYPES = ['Culto de Domingo', 'Culto de Quinta', 'Culto de Oração', 'Ceia', 'Jovens', 'Irmãs', 'Varões', 'Especial'];
