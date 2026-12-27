import { readFile, readdir } from 'node:fs/promises'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import type { Env } from '../src/auth.ts'

/** Private, transient D1 and R2 for round trips through cloud storage. */
export async function testCloud() {
  const proxy = await getPlatformProxy<Env['Bindings']>({
    configPath: 'wrangler.jsonc', remoteBindings: false, persist: false, envFiles: [],
  })
  try {
    const db = proxy.env.ACCOUNTS
    for (const file of (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort()) {
      const sql = await readFile('migrations/' + file, 'utf8')
      await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)))
    }
    const env: Env['Bindings'] = { ...proxy.env, SYNC_LIMIT: { async limit() { return { success: true } } } }
    return { env, close: proxy.dispose }
  } catch (error) {
    await proxy.dispose()
    throw error
  }
}
