const LONGEST_SIDE = 1600;

/** What a backup may hold. Anything added to the library must fit these. */
export const IMAGE_TYPE = /^image\/(jpeg|png|webp|gif)$/;
export const SOUND_TYPE = /^(audio\/[\w.+-]+|video\/(mp4|webm))$/;
export const LARGEST_FILE = 256 * 1024 * 1024;

const TYPES: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', mov: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac' };

/** Browsers report odd or empty types for some sound files; settle on one we keep. */
export function soundType(file: { name: string; type: string }): string {
  const given = file.type.split(';')[0]!.trim().toLowerCase();
  return SOUND_TYPE.test(given) ? given : (TYPES[file.name.split('.').at(-1)!.toLowerCase()] ?? 'audio/mpeg');
}

/**
 * Redraws a picture at a sensible size. This keeps the library small and drops
 * the camera's hidden details, including where the photo was taken.
 */
export async function preparePicture(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This browser can’t open that picture. Try a JPEG or PNG.');
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!picture) throw new Error('That picture could not be prepared.');
  return picture;
}

/** Checks that this browser can really play a file before keeping it. */
export async function inspectSound(file: Blob): Promise<number | null> {
  if (file.size > LARGEST_FILE) throw new Error('That sound file is too large. Trim it to the part you need.');
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : null);
      audio.onerror = () => reject(new Error('This browser can’t play that file. Try MP3, M4A or WAV.'));
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
