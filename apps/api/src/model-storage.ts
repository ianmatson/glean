import type { R2Bucket } from '@cloudflare/workers-types'

// These objects never enter a sync manifest or the learner's quota ledger.
// Model jobs use the opaque account ID and an independently replaceable ID.
const kinds = ['embedding', 'checkpoint', 'intermediate'] as const
type Kind = typeof kinds[number]
const segment = (id: string) => {
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(id)) throw new Error('Invalid model storage ID')
  return id
}
const root = (account: string) => 'ml/v1/' + segment(account) + '/'

export function modelObjectKey(account: string, kind: Kind, id: string) {
  if (!kinds.includes(kind)) throw new Error('Invalid model storage category')
  return root(account) + kind + '/' + segment(id)
}

// List on explicit inspection only, never in the once-a-minute sync poll.
// Using actual object lengths accounts for overwrite, expiry and deletion
// without maintaining a second mutable ledger before the first model ships.
export async function modelUsage(bucket: Pick<R2Bucket, 'list'>, account: string) {
  const prefix = root(account)
  const bytes = { embedding: 0, checkpoint: 0, intermediate: 0 }
  let totalBytes = 0
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix, cursor })
    for (const object of page.objects) {
      const kind = kinds.find(k => object.key.startsWith(prefix + k + '/'))
      if (kind) bytes[kind] += object.size
      totalBytes += object.size
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return { totalBytes, bytes }
}
