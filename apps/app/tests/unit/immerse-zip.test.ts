import { strToU8, Zip, ZipDeflate, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { inspectImmerse } from '../../src/lib/immerse';
import { immerseEntries } from '../../src/lib/immerse-zip';

it('collapses byte-identical pictures but leaves conflicting copies of the same path out of the import', async () => {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk.slice());
  });
  const paths: string[] = [];
  for (const [card, contents] of [['01 - ẹja', ['one', 'one']], ['02 - omi', ['two', 'six']]] as const) {
    for (const text of contents) {
      const path = 'unknown/Level 1/Plan 1/01 - A/' + card + '/image.jpg';
      paths.push(path);
      const entry = new ZipDeflate(path);
      zip.add(entry);
      entry.push(strToU8(text), true);
    }
  }
  zip.end();
  // fflate marks the data descriptor only on the local header. Immerse marks both.
  const directory = chunks.at(-1)!;
  let offset = 0;
  for (const path of paths) {
    directory[offset + 8]! |= 8;
    offset += 46 + strToU8(path).length;
  }
  const preview = await inspectImmerse(new Blob(chunks));
  expect(preview.duplicateFiles).toBe(1);
  const lesson = preview.lessons[0]!;
  expect(lesson).toMatchObject({ items: 2, images: 1, ambiguous: 2 });
  expect(await lesson.cards[0]!.image!.read()).toEqual(strToU8('one'));
  expect(lesson.cards[1]!.image).toBeUndefined();
});

it('detects damaged media when the recording is opened, even with a matching length', async () => {
  const bytes = zipSync({ '01.m4a': strToU8('sound') }, { level: 0 });
  bytes[30 + '01.m4a'.length]! ^= 1;
  const [entry] = await immerseEntries(new Blob([bytes.slice()]));
  await expect(entry!.read()).rejects.toThrow();
});
