import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connections, decide, disconnect, discardDraft, draft, drafts, requestInfo, saveDraft } from '../../src/lib/assistant';
import type { Draft } from '../../src/lib/draft';

const { account, library, read } = vi.hoisted(() => ({
  account: { activeId: 'one' as string | null, check: vi.fn() },
  library: { addDraft: vi.fn(), lesson: vi.fn() },
  read: vi.fn(),
}));
vi.mock('../../src/lib/account.svelte', () => ({ account }));
vi.mock('../../src/lib/library.svelte', () => ({ library }));
vi.mock('../../src/lib/device', () => ({ read }));

const send = vi.fn<(url: string, options: RequestInit) => Promise<Response>>();
const paths = () => send.mock.calls.map(([url]) => url);
const body = (n: number) => JSON.parse(String(send.mock.calls[n]![1].body)) as Record<string, unknown>;
const ok = () => Response.json({ ok: true });
const input: Draft = {
  id: crypto.randomUUID(), title: 'Kitchen', language: 'Suggestion', level: 'words',
  entries: [{ cue: 'Cup', expression: '', note: 'Check with a speaker' }],
  createdAt: Date.now(), expiresAt: Date.now() + 3_600_000,
};
const destination = { languageId: 'private-language' };
const path = '/api/drafts/' + input.id;

beforeEach(() => {
  vi.resetAllMocks();
  account.activeId = 'one';
  read.mockResolvedValue({ account: 'one', turn: 2 });
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('assistant requests', () => {
  it('stops before sending if this tab signed out or another account owns the device', async () => {
    account.activeId = null;
    await expect(connections()).rejects.toMatchObject({ status: 401 });
    account.activeId = 'two';
    await expect(saveDraft(input, destination)).rejects.toMatchObject({ status: 403 });
    expect(send).not.toHaveBeenCalled();
    expect(library.addDraft).not.toHaveBeenCalled();
  });

  it('drops a late response after switching accounts or signing in again to the same account', async () => {
    send.mockImplementationOnce(async () => {
      account.activeId = 'two';
      return Response.json({ draft: input });
    });
    await expect(draft(input.id)).rejects.toMatchObject({ status: 403 });
    expect(library.lesson).not.toHaveBeenCalled();
    account.activeId = 'one';
    send.mockImplementationOnce(async () => {
      read.mockResolvedValue({ account: 'one', turn: 4 });
      return ok();
    });
    await expect(saveDraft(input, destination)).rejects.toMatchObject({ status: 403 });
    expect(library.addDraft).not.toHaveBeenCalled();
    expect(paths()).toEqual([path, path + '/claim']);
  });

  it('rejects invalid path segments before issuing reads or writes', async () => {
    for (const id of ['', '..', 'id/revoke', '%2f', '?query', '#hash', 'a'.repeat(129)]) {
      await expect(draft(id)).rejects.toMatchObject({ status: 404 });
      await expect(decide(id, true)).rejects.toMatchObject({ status: 404 });
      await expect(async () => discardDraft(id)).rejects.toMatchObject({ status: 404 });
      await expect(async () => disconnect(id)).rejects.toMatchObject({ status: 404 });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('binds consent to same-origin session requests and rejects unsafe callback schemes', async () => {
    const client = { client: 'Example', redirectOrigin: 'https://example.org' };
    const redirect = 'https://example.org/callback?state=example';
    send.mockResolvedValueOnce(Response.json(client)).mockResolvedValueOnce(Response.json({ redirect }));
    expect(await requestInfo('abc-12')).toEqual(client);
    expect(await decide('abc-12', false)).toBe(redirect);
    expect(paths()).toEqual(Array(2).fill('/api/connections/requests/abc-12'));
    for (const [, request] of send.mock.calls) {
      expect(request).toMatchObject({ credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
      expect(new Headers(request.headers).get('X-Glean-Account')).toBe('one');
    }
    expect(send.mock.calls[1]![1].method).toBe('POST');
    expect(body(1)).toEqual({ accountId: 'one', allow: false });
    for (const url of ['javascript:void(0)', 'data:text/plain,example', 'http://localhost.example.org/cb']) {
      send.mockResolvedValueOnce(Response.json({ redirect: url }));
      await expect(decide('abc-12', true)).rejects.toMatchObject({ status: 400 });
    }
    const local = 'http://127.0.0.1:3456/callback';
    send.mockResolvedValueOnce(Response.json({ redirect: local }));
    expect(await decide('abc-12', true)).toBe(local);
    expect(body(5)).toEqual({ accountId: 'one', allow: true, libraryAccess: true });
  });

  it('rechecks authentication only for server-side session errors', async () => {
    for (const status of [401, 403, 429, 503]) {
      send.mockResolvedValueOnce(new Response(null, { status }));
      await expect(drafts()).rejects.toMatchObject({ status });
    }
    expect(account.check).toHaveBeenCalledTimes(2);
  });

  it('requires explicit acknowledgement of a disconnect or discarded draft', async () => {
    send.mockResolvedValueOnce(Response.json({ ok: 'true' })).mockResolvedValueOnce(Response.json({}));
    await expect(disconnect('client')).rejects.toMatchObject({ status: 502 });
    await expect(discardDraft(input.id)).rejects.toMatchObject({ status: 502 });
    expect(paths()).toEqual(['/api/connections/client/revoke', path + '/discard']);
    expect([body(0), body(1)]).toEqual([{ accountId: 'one' }, { accountId: 'one' }]);
  });

  it('rejects incomplete inbox and authorization envelopes', async () => {
    send.mockImplementation(async () => Response.json({}));
    await expect(drafts()).rejects.toMatchObject({ status: 502 });
    await expect(connections()).rejects.toMatchObject({ status: 502 });
    await expect(requestInfo('request')).rejects.toMatchObject({ status: 502 });
    await expect(draft(input.id)).rejects.toMatchObject({ status: 404 });
  });

  it('aborts a stalled claim without saving locally or consuming the draft', async () => {
    vi.useFakeTimers();
    send.mockImplementationOnce((_, { signal }) => new Promise((_, reject) => {
      signal!.addEventListener('abort', () => reject(signal!.reason));
    }));
    const result = expect(saveDraft(input, destination)).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(15_000);
    await result;
    expect(paths()).toEqual([path + '/claim']);
    expect(library.addDraft).not.toHaveBeenCalled();
  });
});

describe('saving a reviewed draft', () => {
  it('keeps the selected language and reviewed edits local, even if the form changes during the claim', async () => {
    const edited = structuredClone(input);
    const selected = { ...destination };
    send.mockImplementation(async () => ok());
    const saved = saveDraft(edited, selected);
    edited.entries[0]!.cue = 'Changed later';
    selected.languageId = 'different';
    expect(await saved).toBe(input.id);
    expect(library.addDraft).toHaveBeenCalledExactlyOnceWith(input, destination, 'one');
    expect(paths()).toEqual([path + '/claim', path + '/finish']);
    expect(body(0)).toEqual({ accountId: 'one', lease: expect.any(String) });
    expect(body(1)).toEqual(body(0));
    expect(library.addDraft.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[1]!);
  });

  it('does not import on a busy, malformed or explicitly rejected claim', async () => {
    for (const response of [new Response(null, { status: 409 }), new Response('<html>'), Response.json({}), Response.json({ ok: false })]) {
      send.mockResolvedValueOnce(response);
      await expect(saveDraft(input, destination)).rejects.toThrow();
    }
    expect(paths()).toEqual(Array(4).fill(path + '/claim'));
    expect(library.addDraft).not.toHaveBeenCalled();
  });

  it('tries to release a failed write and preserves its original error if the release also fails', async () => {
    const quota = new DOMException('Full', 'QuotaExceededError');
    library.addDraft.mockRejectedValueOnce(quota);
    send.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new TypeError('offline'));
    await expect(saveDraft(input, destination)).rejects.toBe(quota);
    expect(paths()).toEqual([path + '/claim', path + '/release']);
    expect(body(1)).toEqual(body(0));
  });

  it('recovers a lost acknowledgement on reopening without repeating the local write', async () => {
    send.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new TypeError('offline'));
    expect(await saveDraft(input, destination)).toBe(input.id);
    library.lesson.mockReturnValueOnce({ id: input.id });
    send.mockResolvedValueOnce(Response.json({ draft: input })).mockResolvedValueOnce(ok());
    expect(await draft(input.id)).toBeNull();
    expect(paths()).toEqual([path + '/claim', path + '/finish', path, path + '/finish']);
    expect(body(3)).toEqual({ accountId: 'one' });
    expect(library.addDraft).toHaveBeenCalledTimes(1);
  });

  it('never sends the first account’s acknowledgement with a second account’s session', async () => {
    send.mockImplementation(async () => ok());
    library.addDraft.mockImplementationOnce(async () => {
      account.activeId = 'two';
      read.mockResolvedValue({ account: 'two', turn: 3 });
    });
    expect(await saveDraft(input, destination)).toBe(input.id);
    expect(paths()).toEqual([path + '/claim']);
  });

  it('never acknowledges a different draft or one already consumed', async () => {
    library.lesson.mockReturnValue({ id: input.id });
    send.mockResolvedValueOnce(Response.json({ draft: { ...input, id: crypto.randomUUID() } }));
    await expect(draft(input.id)).rejects.toMatchObject({ status: 404 });
    send.mockResolvedValueOnce(Response.json({ draft: null }));
    expect(await draft(input.id)).toBeNull();
    expect(paths()).toEqual([path, path]);
  });
});
