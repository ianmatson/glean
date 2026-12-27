export const storageCopy = {
  label: 'Cloud storage',
  low: 'You’re running low on cloud storage.',
  critical: 'Cloud storage is almost full. Back up your library before deleting anything to make space.',
  lastKnown: 'Last known usage',
  backup: 'Save your library in one file. If you delete a lesson, sync deletes it on your other devices too.',
  continuing: 'Recording continues in a new part.',
  failed: 'The last part was saved, but Glean couldn’t start the next one. Tap record to continue.',
  tooLong: 'This recording is too large to sync. It’s only on this device. Download it before closing Glean.',
  exportRecording: 'Download recording',
  interrupted: 'Recording stopped unexpectedly. Check the end of your last recording.',
  missingPart: 'Part of this recording is missing. Glean couldn’t recover the whole recording.',
  partSaved: (n: number) => `${n.toLocaleString()} ${n === 1 ? 'part' : 'parts'} saved automatically.`,
} as const;
