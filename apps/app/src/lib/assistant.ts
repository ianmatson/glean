import { account } from './account.svelte';
import { read } from './device';
import type { Destination, Draft } from './draft';
import { library } from './library.svelte';

type Client = { client: string; redirectOrigin: string };
export type Connection = Client & { id: string; createdAt: number };
export type Summary = Omit<Draft, 'entries'> & { count: number };

class RequestFailure extends Error {
  constructor(readonly status: number) {
    super('Request failed');
  }
}

function current() {
  const id = account.activeId;
  if (!id) throw new RequestFailure(401);
  return id;
}

function key(id: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new RequestFailure(404);
  return id;
}

async function api<T>(path: string, data?: object, accountId = current()): Promise<T> {
  if (current() !== accountId) throw new RequestFailure(403);
  const device = await read();
  if (device.account !== accountId) throw new RequestFailure(403);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch('/api/' + path, {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      headers: { 'X-Glean-Account': accountId, ...(data && { 'Content-Type': 'application/json' }) },
      ...(data && { method: 'POST', body: JSON.stringify({ ...data, accountId }) }),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) void account.check();
      throw new RequestFailure(response.status);
    }
    const result = await response.json() as T;
    if (!result || current() !== accountId || (await read()).turn !== device.turn) throw new RequestFailure(403);
    return result;
  } catch (error) {
    if (error instanceof RequestFailure) throw error;
    throw new RequestFailure(0);
  } finally {
    clearTimeout(timer);
  }
}

async function change(path: string, data: object = {}, accountId = current()) {
  const result = await api<{ ok: true }>(path, data, accountId);
  if (result.ok !== true) throw new RequestFailure(502);
}

export async function connections() {
  const { connections } = await api<{ connections: Connection[] }>('connections');
  if (!Array.isArray(connections)) throw new RequestFailure(502);
  return connections;
}
export async function requestInfo(id: string) {
  const client = await api<Client>('connections/requests/' + key(id));
  if (!client.client || !client.redirectOrigin) throw new RequestFailure(502);
  return client;
}
export const disconnect = (id: string) => change('connections/' + key(id) + '/revoke');
export async function decide(id: string, allow: boolean) {
  // Only the server has the registered callback. Never navigate to a query parameter.
  const { redirect } = await api<{ redirect: string }>('connections/requests/' + key(id), { allow, ...(allow && { libraryAccess: true }) });
  const url = new URL(redirect);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new RequestFailure(400);
  }
  return url.href;
}

export async function drafts() {
  const accountId = current();
  const { drafts } = await api<{ drafts: Summary[] }>('drafts', undefined, accountId);
  if (!Array.isArray(drafts)) throw new RequestFailure(502);
  for (const { id } of drafts) {
    if (library.lesson(id)) void change('drafts/' + key(id) + '/finish', {}, accountId).catch(() => {});
  }
  return drafts;
}
export const discardDraft = (id: string) => change('drafts/' + key(id) + '/discard');
export async function draft(id: string) {
  const accountId = current();
  const path = 'drafts/' + key(id);
  const { draft } = await api<{ draft: Draft | null }>(path, undefined, accountId);
  if (draft !== null && (!draft || draft.id !== id || !Array.isArray(draft.entries))) throw new RequestFailure(404);
  if (draft && library.lesson(id)) {
    // A previous save succeeded locally and lost its acknowledgement.
    await change(path + '/finish', {}, accountId).catch(() => {});
    return null;
  }
  return draft;
}

export async function saveDraft(input: Draft, destination: Destination) {
  const accountId = current();
  const path = 'drafts/' + key(input.id);
  const lease = crypto.randomUUID();
  // Freeze the choice now. No library data or edits go back to the chat service.
  const reviewed = { ...input, entries: input.entries.map(entry => ({ ...entry })) };
  const target = { ...destination };
  await change(path + '/claim', { lease }, accountId);
  try {
    await library.addDraft(reviewed, target, accountId);
  } catch (error) {
    await change(path + '/release', { lease }, accountId).catch(() => {});
    throw error;
  }
  // Once IndexedDB commits, losing the network mustn't look like a failed save.
  await change(path + '/finish', { lease }, accountId).catch(() => {});
  return reviewed.id;
}
