import type { Context, Registry, Rows } from '../src/agent-tools.ts'

/** Exercise the tool schemas and snapshot transformations without D1 or R2.
 * The MCP integration tests cover authorization and commit preconditions. */
export function fixture(rows: Rows, registerTools: (registry: Registry) => void) {
  const tools = new Map<string, (args: object) => Promise<Record<string, unknown>>>()
  const register: Registry['read'] = (name, _description, schema, run) => {
    tools.set(name, async args => run(rows, schema.parse(args), {} as Context))
  }
  registerTools({ read: register, write: register })
  return (name: string, args: object) => tools.get(name)!(args)
}
