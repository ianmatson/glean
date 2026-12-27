/**
 * What an app calls itself. Anyone can register any name, so it's only ever
 * shown as text, without the characters that would rearrange what's around it.
 */
export function named(client: string): string {
  const name = client.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const letters = [...name];
  return letters.length > 60 ? `${letters.slice(0, 59).join('').trimEnd()}…` : name || 'this app';
}

/** Whether an address really leads to the place that was shown before someone agreed to it. */
export function leadsTo(address: string, origin: string): boolean {
  try {
    return new URL(address).origin === new URL(origin).origin;
  } catch {
    return false;
  }
}
