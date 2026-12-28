import { strToU8, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { inspectImmerse, planImmerse } from '../../src/lib/immerse';

const language = { id: 'target', name: 'Example', createdAt: 1, updatedAt: 1, sample: false };
const archive = (files: Record<string, string>) => new Blob([zipSync(
  Object.fromEntries(Object.entries(files).map(([path, content]) => [path, strToU8(content)])),
).slice()]);

it('joins by full folder and take number, even when exported out of order or with repeated step numbers', async () => {
  const step = 'unknown/Level 2/Plan 09/01 - Cooking';
  const preview = await inspectImmerse(archive({
    [step + '/10 - Finish/01.m4a']: 'last step',
    [step + '/02 - Serve/02.lrc']: '[00:00.00]alternative',
    [step + '/02 - Serve/01.m4a']: 'first take',
    [step + '/02 - Stir/01.lrc']: '[00:00.00]stirring',
    [step + '/02 - Serve/02.m4a']: 'second take',
    [step + '/02 - Serve/01.lrc']: '[00:00.00]ई́',
    'unknown/Level 2/Plan 09/01 - Eating/01 - Drink/01.m4a': 'unrelated',
  }));
  const selected = preview.lessons.find(l => l.title === 'Cooking')!;
  const plan = await planImmerse(preview, language, true, [selected.id]);
  expect(plan.items.map(i => i.cue)).toEqual(['Serve', 'Stir', 'Finish']);
  const [serve, stir, finish] = plan.items;
  expect(serve!.expression).toBe('ई́');
  expect(serve!.checked).toBeFalsy();
  expect(serve!.note).toContain('alternative');
  expect(stir!.mainClipId).toBeNull();
  expect(finish!.expression).toBe('');
  const main = plan.clips.find(c => c.id === serve!.mainClipId)!;
  const media = plan.media.find(m => main.media.kind === 'blob' && m.id === main.media.id)!;
  expect(await (await media.read()).text()).toBe('first take');
});

it('keeps separate timed story tellings and never promotes a transcript to checked evidence', async () => {
  const root = 'unknown/Level 3/Plan 02/00 - /01 - /';
  const preview = await inspectImmerse(archive({
    [root + '02.m4a']: 'a retelling',
    [root + '01.lrc']: '[00:00.00]Opening\r\n[01:03.25]Closing',
    [root + '01.m4a']: 'original',
  }));
  const plan = await planImmerse(preview, language, true, [preview.lessons[0]!.id]);
  expect(plan.items.map(item => item.kind)).toEqual(['telling', 'telling']);
  expect(plan.items[0]!.lines).toMatchObject([
    { text: 'Opening', at: 0, checkedAt: null }, { text: 'Closing', at: 63.25, checkedAt: null },
  ]);
  expect(plan.items[1]!.lines).toEqual([]);
  expect(plan.items[0]!.mainClipId).not.toEqual(plan.items[1]!.mainClipId);
});
