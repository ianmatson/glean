import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { CLOUD_LIMIT, usage } from '../../app/src/lib/cloud-usage.ts'
import { modelUsage } from './model-storage.ts'
import { loadLibrary, loadMeasuredLibrary, publishLibrary } from './cloud-library.ts'
import { discard } from './drafts.ts'
import { draftTools } from './agent-drafts.ts'
import { id, ToolError, type Registry, type Context } from './agent-tools.ts'
import { syncHead } from './sync.ts'
import { mediaTools, stagePart, part } from './agent-media.ts'
import { libraryTools } from './agent-library.ts'
import { storyTools } from './agent-story.ts'
import { practiceTools } from './agent-practice.ts'

type Session = Omit<Context, 'manifest'>
type Result = Record<string, unknown>
const expectedRevision = z.number().int().nonnegative().describe('Revision from the latest Glean read or successful write.')
const config = (readOnlyHint: boolean, destructiveHint = false) => ({
  annotations: { readOnlyHint, destructiveHint, idempotentHint: readOnlyHint, openWorldHint: false },
  _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['library:manage'] }] },
})
function reply(result: Result) {
  return { structuredContent: result, content: [{ type: 'text' as const, text: JSON.stringify(result) }] }
}

const failures: Record<string, string> = {
  conflict: 'The library changed. Read it again and reconcile your change before submitting a new revision.',
  invalid_manifest: 'The library failed validation. Check the referenced items, files and limits.',
  unsupported_manifest: 'This library uses a different sync format. Update Glean before editing.',
  storage_full: 'The cloud library has reached its storage limit.',
  not_found: 'The requested file or block was not found. Refresh the library or stage the missing part again.',
  invalid_size: 'The file or part has an invalid size.',
  invalid_media: 'Check the media type, lengths and part order.',
  too_large: 'The library, file or request exceeds a Glean limit.',
  hash_mismatch: 'A stored block failed its integrity check.',
}

function failure(error: unknown) {
  const code = error instanceof ToolError ? error.code
    : error instanceof Error && 'code' in error && typeof error.code === 'string'
      && Object.hasOwn(failures, error.code) ? error.code : 'unavailable'
  const message = error instanceof ToolError ? error.message : failures[code] ??
    'Could not confirm the result. Read the library before retrying a write.'
  return { ...reply({ error: code, message }), isError: true }
}

export function registerLibrary(server: McpServer, session: Session) {
  const { env, account } = session
  server.registerTool('get_revision', {
    ...config(true), description: 'Check for changes cheaply. Refresh your cached views when the revision changes.',
    inputSchema: z.strictObject({}),
  }, async () => {
    try { return reply({ revision: (await syncHead(env, account)).revision }) }
    catch (error) { return failure(error) }
  })
  server.registerTool('get_storage_usage', {
    ...config(true), description: 'Check committed storage and the account limit in bytes. Generated model files are counted separately and never reduce library space.',
    inputSchema: z.strictObject({}),
  }, async () => {
    try {
      const { manifest, revision, used } = await loadMeasuredLibrary(env, account)
      const mediaBytes = manifest.files.reduce((total, file) => total + file.size, 0)
      const library = usage(Math.max(used, mediaBytes), CLOUD_LIMIT)
      const models = await modelUsage(env.LIBRARY, account)
      return reply({ revision, library, models })
    } catch (error) { return failure(error) }
  })
  server.registerTool('discard_draft', {
    ...config(false, true), description: 'Discard a pending proposal by ID. This only changes the draft inbox.',
    inputSchema: z.strictObject({ draftId: id }),
  }, async ({ draftId }) => {
    try {
      const result = await discard(env.ACCOUNTS, account, draftId).run()
      if (result.meta.changes !== 1) throw new ToolError('unavailable_draft', 'Draft missing or being reviewed. Refresh the inbox.')
      return reply({ discarded: draftId })
    } catch (error) { return failure(error) }
  })
  server.registerTool('stage_media_part', {
    ...config(false), description: 'Upload one base64 part before attach_media. Use 4 MiB of raw bytes per part, except the last. Save hashes in order. Staging does not change the library.',
    inputSchema: z.strictObject({ data: part }),
  }, async ({ data }) => {
    try { return reply(await stagePart(env, account, data)) }
    catch (error) { return failure(error) }
  })

  // SDK validation runs before the handler. A write gets a private snapshot.
  // Only the final CAS publishes it, including a whole batch of related edits.
  const register = (write: boolean): Registry['read'] => (name, description, schema, run, destructive = false) => {
    const inputSchema: z.ZodObject = write ? schema.safeExtend({ expectedRevision }) : schema
    server.registerTool(name, { ...config(!write, destructive), description, inputSchema }, async raw => {
      try {
        const { expectedRevision: expected, ...args } = raw
        const snapshot = await loadLibrary(env, account)
        const { revision, manifest } = snapshot
        if (write && revision !== expected) {
          return { isError: true, ...reply({ error: 'conflict', message: failures.conflict!, currentRevision: revision }) }
        }
        const context: Context = { ...session, manifest }
        const result = await run(manifest.rows, args as z.infer<typeof schema>, context)
        const next = write ? await publishLibrary(env, account, revision, manifest, context.acceptDraftId) : revision
        const response = reply({ ...result, revision: next })
        if (context.attachment) return { ...response, content: [...response.content, context.attachment] }
        return response
      } catch (error) { return failure(error) }
    })
  }
  const registry = { read: register(false), write: register(true) }
  libraryTools(registry)
  draftTools(registry)
  storyTools(registry)
  mediaTools(registry)
  practiceTools(registry)
}
