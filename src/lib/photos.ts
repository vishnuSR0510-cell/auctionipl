import manifest from '../data/photos.json';
import retainedManifest from '../data/retainedPhotos.json';
import type { PhotoRecord, RetainedPhotoRecord } from '../types';

/** Photo manifest written by scripts/fetch-photos.py. Only identity-verified records carry a file. */
const records = manifest as Record<string, PhotoRecord>;
export const photoRecords = records;

export function photoFor(id: string): string | null {
  const r = records[id];
  if (!r || !r.verified || !r.file) return null;
  return import.meta.env.BASE_URL.replace(/\/$/, '') + r.file;
}

/** Retained players have their own manifest (written by scripts/fetch-retained-photos.py), keyed by retained id. */
export const retainedPhotoRecords = retainedManifest as Record<string, RetainedPhotoRecord>;

export function retainedPhotoFor(id: string): RetainedPhotoRecord | null {
  const r = retainedPhotoRecords[id];
  return r && r.verified && r.file ? r : null;
}

export const photoUrl = (file: string) => import.meta.env.BASE_URL.replace(/\/$/, '') + file;
