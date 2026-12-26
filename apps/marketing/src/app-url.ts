export const APP_URL = 'https://app.glean.ianm.app/';

/** The app that belongs to this copy of the site: live to live, local to local. */
export function appUrl({ protocol, hostname, port }: Pick<Location, 'protocol' | 'hostname' | 'port'>): string {
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  if (!local) return APP_URL;
  return `${protocol}//${hostname}:${port === '4174' ? 4173 : 5173}/`;
}
