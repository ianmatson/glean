import { LARGEST_FILE, SOUND_TYPE } from './library-format';
export { IMAGE_TYPE, LARGEST_FILE, SOUND_TYPE } from './library-format';

const LONGEST_SIDE = 1600;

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
  try {
    try {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('That picture could not be prepared.');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!picture) throw new Error('That picture could not be prepared.');
    return picture;
  } finally {
    // A large import can decode thousands of images before GC runs. Release
    // the backing store as soon as the encoder finishes, even on cancellation.
    canvas.width = canvas.height = 0;
  }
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

// Names cameras, phones and apps make up. Nobody wants to read them back.
const MADE_UP = /^(img|image|photo|picture|pic|dsc\w?|dcim|pxl|mvimg|vid|screenshot|screen shot|scan|wa|signal|whatsapp|telegram|fb|received|unnamed|untitled|download|file|frame|capture)?[\s\d()._-]*(at|copy|edit|edited|kopie)?[\s\d()._-]*$/i;

/** "red_cup-2.jpg" is a good reminder. "IMG_4032.jpg" isn't. */
export function cueFromName(name: string): string {
  const words = name.replace(/\.[^.]+$/, '').replace(/[_\s]+|(?<=\p{L})-(?=[\p{L}\d])/gu, ' ').trim();
  if (!words || words.length > 60 || MADE_UP.test(words) || /[0-9a-f]{8}/i.test(words) || !/\p{L}{2}/u.test(words)) return '';
  return words[0]!.toLocaleUpperCase() + words.slice(1);
}

/**
 * Takes in pictures one at a time, in order. A file that can't be opened is
 * named at the end and doesn't hold up the rest.
 */
export async function takeIn(files: readonly File[], add: (picture: Blob, cue: string) => Promise<unknown>, progress: (done: number) => void = () => {}): Promise<string> {
  const failed: string[] = [];
  for (const [index, file] of files.entries()) {
    progress(index);
    let picture: Blob;
    try {
      picture = await preparePicture(file);
    } catch {
      failed.push(file.name);
      continue;
    }
    await add(picture, cueFromName(file.name));
  }
  progress(files.length);
  if (!failed.length) return '';
  const names = failed.length > 3 ? `${failed.slice(0, 3).join(', ')} and ${failed.length - 3} more` : failed.join(', ');
  return `This browser can’t open ${names}. Try a JPEG or PNG.`;
}
