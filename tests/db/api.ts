import { randomBytes } from 'node:crypto'
import pg from 'pg'

export const API = process.env.TEST_API ?? 'http://127.0.0.1:54321'
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`${API}/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) })
  const t = await r.text()
  const d = t ? JSON.parse(t) : null
  if (!r.ok) throw new Error(d?.message ?? `HTTP ${r.status}`)
  return d
}
export const token = () => randomBytes(24).toString('hex')
export const sql = async <T = any>(q: string, p: unknown[] = []): Promise<T[]> => {
  const c = new pg.Client({ host: '127.0.0.1', port: 54329, user: 'postgres', password: 'postgres' })
  await c.connect()
  try { return (await c.query(q, p as any[])).rows as T[] } finally { await c.end() }
}
export async function newSession() {
  const t = token()
  await sql('insert into quiz.admin_sessions(token_hash) values (quiz.hash($1))', [t])
  return t
}
