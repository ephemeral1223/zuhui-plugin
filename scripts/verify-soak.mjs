// Offline endurance check. No DSH account or network required.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startCompatible, finishIndependent, listIndependent, askIndependent } from '../lib/independent.js'

const cycles = Number(process.argv[2] || 3000),
  pause = Number(process.argv[3] || 0)
assert.ok(Number.isSafeInteger(cycles) && cycles > 0 && Number.isSafeInteger(pause) && pause >= 0)
const home = await mkdtemp(join(tmpdir(), 'zuhui-soak-'))
process.env.DSH_HOME = home
const started = Date.now()
const metrics = {
  cycles: 0,
  opened: 0,
  disposed: 0,
  resumed: 0,
  cold: 0,
  cancelled: 0,
  denied: 0,
  failedStarts: 0,
  peak: 0,
}
const listeners = new Set(),
  policies = new Map(),
  catalog = [],
  headers = new Map()
const route = { provider: 'fixture', model: 'local' }
let allowed = true,
  broken = false
const host = { rootOf: (p) => p, capacityOf: () => ({ running: 0, limit: 3 }), resolveMaxDepth: () => 1 }
const events = (entries) => ({
  isOwnSeq: () => true,
  readEvents: async () => entries,
  append(type, data) {
    entries.push({ type, data, seq: entries.length })
  },
})
const parent = {
  id: 'stress',
  session: { header: { id: 'stress', cwd: process.cwd() }, ...events(catalog) },
  model: { current: () => route },
}
async function open(o) {
  if (broken) throw Error('injected')
  const id = o.resumeSessionId ?? o.sessionId
  if (o.resumeSessionId) metrics.resumed++
  else headers.set(id, { header: { ...o.meta, id, createdAt: Date.now() }, ...events([]) })
  const session = headers.get(id)
  const agent = {
    id,
    ctx,
    session,
    whenIdle: async () => {},
    followup() {
      for (const fn of listeners) {
        fn(session, {
          type: 'assistant/message',
          data: { message: { content: [{ type: 'text', text: id }] } },
        })
        fn(session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
      }
    },
  }
  await o.setup(ctx, agent)
  metrics.opened++
  metrics.peak = Math.max(metrics.peak, metrics.opened - metrics.disposed)
  let closed = false
  return {
    agent,
    async dispose() {
      assert.equal(closed, false)
      closed = true
      metrics.disposed++
    },
  }
}
const services = {
  agents: { create: open, resume: open },
  subagents: host,
  workingDirectory: { ensure: async () => process.cwd(), set: async () => {} },
  sandboxPolicy: { overrideOf: () => 'read-only' },
  llm: { resolveCallConfig: async () => {} },
  subagentModelSelection: { allowedRoutes: () => (allowed ? [route] : []) },
}
const ctx = (parent.ctx = {
  get: (k) => services[k],
  on(_, fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
})
async function stage(i, n, cancel = false) {
  const row = { ok: true, stageId: 'S0' + n },
    controller = new AbortController()
  const run = await startCompatible(
    ctx,
    {
      parent,
      provider: 'spawn',
      signal: controller.signal,
      childId: i + '-' + n,
      label: 'mentor' + n,
      prompt: [],
    },
    host,
    row,
    'auto',
  )
  try {
    if (cancel) {
      controller.abort()
      await run.result.catch(() => {})
      metrics.cancelled++
    } else assert.equal((await run.result).stopReason, 'completed')
  } finally {
    await Promise.all([run.dispose(), run.dispose()])
  }
  return row
}
const file = join(home, 'zuhui-state', 'stress.json')
try {
  for (let i = 1; i <= cycles; i++) {
    if (i % 10 === 0) {
      allowed = false
      await assert.rejects(stage(i, 8), /授权/)
      allowed = true
      metrics.denied++
      broken = true
      await assert.rejects(stage(i, 9), /injected/)
      broken = false
      metrics.failedStarts++
      await stage(i, 7, true)
    }
    const stages = await Promise.all([1, 2, 3].map((n) => stage(i, n)))
    await finishIndependent(parent, { executionStatus: 'completed', meetingId: 'm' + i, stages }, 20)
    if (i % 5 === 0) {
      const cold = { ...parent, session: { ...parent.session } }
      const meetings = await listIndependent(cold, 20)
      assert.equal(meetings.length, Math.min(i, 20))
      const j = Math.max(1, i - 19)
      const answer = await askIndependent(
        ctx,
        { agent: cold },
        { meetingId: 'm' + j, role: 'mentor2', question: 'check' },
        policies,
      )
      assert.equal(answer.answer, j + '-2')
      metrics.cold++
    }
    assert.equal(metrics.opened, metrics.disposed)
    assert.equal(listeners.size + policies.size, 0)
    assert.ok(metrics.peak <= 3)
    metrics.cycles = i
    // Retain only the fixture sessions referenced by the bounded test index.
    if (i > 20) for (const n of [1, 2, 3, 7]) headers.delete(i - 20 + '-' + n)
    // Control run bounds only the simulated host catalog, never the plugin data.
    if (process.argv[4] === 'bounded' && catalog.length > 90) catalog.splice(0, catalog.length - 90)
    if (i % 250 === 0 || i === cycles) {
      global.gc?.()
      const bytes = (await stat(file)).size
      assert.ok(bytes < 65536)
      assert.equal((await readdir(join(home, 'zuhui-state'))).length, 1)
      console.log(
        JSON.stringify({
          ...metrics,
          elapsedMs: Date.now() - started,
          catalogEntries: catalog.length,
          heap: process.memoryUsage().heapUsed,
          bytes,
          listeners: listeners.size,
          policies: policies.size,
        }),
      )
    }
    if (pause) await sleep(pause)
  }
} finally {
  await rm(home, { recursive: true, force: true })
}
