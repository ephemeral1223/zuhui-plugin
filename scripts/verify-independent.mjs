import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const home = mkdtempSync(join(tmpdir(), 'zuhui-targets-'))
const stateDir = join(home, 'zuhui-state')
process.env.DSH_HOME = home
after(() => rmSync(home, { recursive: true, force: true }))
import {
  startIndependent,
  finishIndependent,
  askIndependent,
  startCompatible,
  listIndependent,
} from '../lib/independent.js'

function rig() {
  const events = [],
    listeners = new Set(),
    specs = [],
    controls = new Map()
  const route = { provider: 'second', model: 'm' }
  const policy = { running: 0, limit: 1 }
  const host = {
    capacityOf: () => policy,
    resolveMaxDepth: () => 1,
    rootOf: (p) => p,
  }
  const state = { disposed: 0, mode: 'workspace-write', allowed: [route] }
  const agents = { create: open, resume: open }
  const services = {
    llm: { resolveCallConfig: async () => {} },
    subagents: host,
    agents,
    sandboxPolicy: { overrideOf: () => state.mode },
    subagentModelSelection: { allowedRoutes: () => state.allowed },
    workingDirectory: { ensure: async () => process.cwd(), set: async () => {} },
  }
  const ctx = {
    get: (k) => services[k],
    on(_, fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  const parent = {
    id: 'p',
    ctx,
    model: { current: () => ({ provider: 'first', model: 'm' }) },
    session: { header: { id: 'p', cwd: process.cwd() }, append: (k, d) => events.push([k, d]) },
  }
  async function open(opts) {
    specs.push(opts)
    const id = opts.sessionId ?? opts.resumeSessionId
    const session = { header: { ...specs[0].meta, id, createdAt: 1 }, append: parent.session.append }
    const agent = {
      id,
      ctx,
      session,
      followup() {
        for (const fn of listeners) {
          fn(session, {
            type: 'assistant/message',
            data: { message: { content: [{ type: 'text', text: 'ok' }] } },
          })
          fn(session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
        }
      },
      whenIdle: async () => (state.stuck ? new Promise(() => {}) : undefined),
    }
    await opts.setup(ctx, agent)
    return {
      agent,
      async dispose() {
        state.disposed++
      },
    }
  }
  function start(id = 'a', signal = new AbortController().signal) {
    const row = { role: 'mentorA', stageId: 'S01', ok: true }
    controls.set(id, row)
    return startIndependent(ctx, {
      parent,
      provider: 'spawn',
      childId: id,
      label: row.role,
      agentOptions: route,
      signal,
      prompt: [],
      row,
      service: host,
    })
  }
  return { ctx, parent, policy, host, agents, state, specs, events, listeners, controls, start }
}
test('route, workspace, depth and capacity checks fail closed', async () => {
  for (const reject of [
    (r) => (r.state.allowed = []),
    (r) => (r.state.mode = 'unknown'),
    (r) => (r.host.resolveMaxDepth = () => 0),
    (r) => (r.policy.limit = 0),
    (r) => (r.host.capacityOf = undefined),
    (r) => (r.parent.session.header.cwd = 'elsewhere'),
  ]) {
    const r = rig()
    reject(r)
    await assert.rejects(r.start())
    assert.equal(r.specs.length, 0)
    assert.equal(r.listeners.size, 0)
  }
})
test('local admission, native occupancy, queued cancellation and release', async () => {
  const r = rig()
  const a = await r.start()
  await assert.rejects(r.start('b', AbortSignal.timeout(40)))
  assert.equal(r.specs.length, 1)
  await Promise.all([a.dispose(), a.dispose()])
  r.policy.running = 1
  await assert.rejects(r.start('c', AbortSignal.timeout(40)))
  assert.equal(r.specs.length, 1)
  r.policy.running = 0
  const create = r.agents.create
  r.agents.create = async () => {
    throw Error('startup')
  }
  await assert.rejects(r.start(), /startup/)
  r.agents.create = create
  const abort = new AbortController()
  const d = await r.start('d', abort.signal)
  abort.abort()
  await d.dispose()
  assert.equal(r.state.disposed, 2)
  assert.equal(r.listeners.size, 0)
  assert.ok(r.events.some(([k, d]) => k === 'sandbox/mode' && d.mode === 'read-only'))
})
test('only this parent may resume the actual child, with live route authorization and tools off', async () => {
  const r = rig(),
    policies = new Map()
  const a = await r.start()
  await a.result
  await a.dispose()
  await finishIndependent(r.parent, {
    meetingId: 'm1',
    executionStatus: 'completed',
    stages: [r.controls.get('a')],
  })
  const ask = (parent = r.parent) =>
    askIndependent(r.ctx, { agent: parent }, { role: 'mentorA', question: 'why?' }, policies)
  await assert.rejects(ask({ ...r.parent, session: { ...r.parent.session } }))
  r.state.allowed = []
  await assert.rejects(ask())
  r.state.allowed = [{ provider: 'second', model: 'm' }]
  const resume = r.agents.resume
  r.agents.resume = async (o) => {
    assert.equal(policies.get('a'), 'ask')
    return resume(o)
  }
  assert.equal((await ask()).answer, 'ok')
  assert.equal(r.specs.at(-1).resumeSessionId, 'a')
  assert.equal(r.events.filter(([k]) => k === 'subagent/catalog').length, 1)
  assert.equal(policies.size, 0)
  assert.equal(r.listeners.size, 0)
})
test('explicit allowlist can revoke even the parent route', async () => {
  const r = rig()
  r.parent.model.current = () => ({ provider: 'second', model: 'm' })
  r.state.allowed = []
  await assert.rejects(r.start())
  r.state.allowed = undefined
  const a = await r.start()
  await a.dispose()
})
test(
  'aborted followup releases guard and listener even when idle never resolves',
  { timeout: 1500 },
  async () => {
    const r = rig(),
      policies = new Map()
    const a = await r.start()
    await a.result
    await a.dispose()
    await finishIndependent(r.parent, {
      meetingId: 'm1',
      executionStatus: 'completed',
      stages: [r.controls.get('a')],
    })
    r.state.stuck = true
    const abort = new AbortController()
    setTimeout(() => abort.abort(), 30)
    await assert.rejects(
      askIndependent(
        r.ctx,
        { agent: r.parent, signal: abort.signal },
        { role: 'mentorA', question: 'why?' },
        policies,
      ),
      { name: 'AbortError' },
    )
    assert.equal(r.listeners.size, 0)
    assert.equal(policies.size, 0)
    assert.equal(r.state.disposed, 2)
  },
)
test('mismatched resumed child and wrong stage are rejected', async () => {
  const r = rig(),
    policies = new Map()
  const a = await r.start()
  await a.result
  await a.dispose()
  await finishIndependent(r.parent, {
    meetingId: 'm1',
    executionStatus: 'completed',
    stages: [r.controls.get('a')],
  })
  const ask = (stageId) =>
    askIndependent(r.ctx, { agent: r.parent }, { role: 'mentorA', question: 'why?', stageId }, policies)
  await assert.rejects(ask('S04'))
  r.specs[0].meta.parentSession = 'foreign'
  await assert.rejects(ask('S01'))
  assert.equal(r.listeners.size, 0)
  assert.equal(policies.size, 0)
})

async function restartRig() {
  const r = rig()
  const a = await r.start()
  await a.result
  await a.dispose()
  await finishIndependent(r.parent, {
    meetingId: 'm1',
    executionStatus: 'completed',
    stages: [r.controls.get('a')],
  })
  const events = JSON.parse(JSON.stringify(r.events)).map(([type, data], seq) => ({ type, data, seq }))
  const parent = {
    ...r.parent,
    session: { ...r.parent.session, readEvents: async () => events, isOwnSeq: () => true },
  }
  const resume = r.agents.resume
  r.agents.resume = (opts) =>
    resume({
      ...opts,
      setup: (ctx, child) => {
        child.session.readEvents = async () => events
        child.session.isOwnSeq = () => true
        return opts.setup(ctx, child)
      },
    })
  const ask = () =>
    askIndependent(r.ctx, { agent: parent }, { role: 'mentorA', stageId: 'S01', question: 'why?' }, new Map())
  return { ...r, events, parent, ask }
}
test('cold restore from the original session requires matching catalog, descriptor and current authorization', async () => {
  const r = await restartRig()
  assert.equal(
    r.events.some((e) => e.type === 'zuhui/targets'),
    false,
  )
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'p.json'))).meetings[0].stages[0].childId, 'a')
  assert.equal((await r.ask()).answer, 'ok')
  assert.equal(r.specs.at(-1).resumeSessionId, 'a')
  for (const tamper of [
    (t) => (t.parent.session.isOwnSeq = () => false),
    (t) => (t.parent.session.header = { ...t.parent.session.header, id: 'other' }),
    (t) => (t.events.find((e) => e.type === 'subagent/catalog').data.label = 'other'),
    (t) => (t.events.find((e) => e.type === 'subagent/descriptor').data.mode = 'continuable'),
    (t) => (t.events.find((e) => e.type === 'model/selection').data.model = 'changed'),
    () => writeFileSync(join(stateDir, 'p.json'), '{"version":99}'),
    () => writeFileSync(join(stateDir, 'p.json'), 'invalid'),
    () => {
      const f = join(stateDir, 'p.json'),
        d = JSON.parse(readFileSync(f))
      d.meetings[0].stages[0].childId = 'different'
      writeFileSync(f, JSON.stringify(d))
    },
    (t) => (t.state.allowed = []),
  ]) {
    const t = await restartRig()
    tamper(t)
    await assert.rejects(t.ask())
    assert.equal(t.listeners.size, 0)
  }
})
test('old host selects native activation before dispatch, never on an authorization failure', async () => {
  const r = rig()
  let n = 0
  const spec = {
    parent: r.parent,
    provider: 'spawn',
    childId: 'a',
    signal: new AbortController().signal,
    label: 'mentorA',
    agentOptions: { provider: 'second', model: 'm' },
  }
  const old = {
    ...r.host,
    capacityOf: undefined,
    startActivation(s) {
      assert.equal(s, spec)
      n++
      return 'native'
    },
  }
  const oldParent = {
    ...r.parent,
    ctx: { get: (k) => (k === 'subagentModelSelection' ? undefined : r.ctx.get(k)) },
  }
  spec.parent = oldParent
  assert.equal(await startCompatible(r.ctx, spec, old, {}, 'auto'), 'native')
  spec.parent = r.parent
  await assert.rejects(startCompatible(r.ctx, spec, old, {}, 'auto'))
  r.state.allowed = []
  await assert.rejects(
    startCompatible(r.ctx, spec, { ...r.host, startActivation: old.startActivation }, {}, 'auto'),
  )
  assert.equal(n, 1)
  assert.equal(r.specs.length, 0)
})

test('native remains the default, explicit auto uses local agents', async () => {
  const r = rig()
  let native = 0
  const service = {
    ...r.host,
    startActivation() {
      native++
      return 'native'
    },
  }
  const spec = {
    parent: r.parent,
    provider: 'spawn',
    label: 'mentorA',
    childId: 'x',
    agentOptions: { provider: 'second', model: 'm' },
    signal: new AbortController().signal,
  }
  assert.equal(await startCompatible(r.ctx, spec, service, {}), 'native')
  const run = await startCompatible(r.ctx, spec, service, {}, 'auto')
  await run.result
  await run.dispose()
  assert.equal(native, 1)
})
test('concurrent completion preserves bounded history, cold selection and legacy migration', async () => {
  const r = rig()
  const add = async (id) => {
    const run = await r.start(id)
    await run.result
    await run.dispose()
    await finishIndependent(
      r.parent,
      { meetingId: id, executionStatus: 'completed', stages: [r.controls.get(id)] },
      3,
    )
  }
  await add('old')
  const file = join(stateDir, 'p.json')
  const snapshot = JSON.parse(readFileSync(file))
  writeFileSync(
    file,
    JSON.stringify({ version: 1, parentId: 'p', cwd: process.cwd(), ...snapshot.meetings[0] }),
  )
  const cold = {
    ...r.parent,
    session: {
      ...r.parent.session,
      readEvents: async () => r.events.map(([type, data], seq) => ({ type, data, seq })),
      isOwnSeq: () => true,
    },
  }
  assert.deepEqual(
    (await listIndependent(cold, 3)).map((m) => m.meetingId),
    ['old'],
  )
  await Promise.all(['m2', 'm3'].map(add))
  assert.deepEqual((await listIndependent(cold, 3)).map((m) => m.meetingId).sort(), ['m2', 'm3', 'old'])
  await add('m4')
  const list = await listIndependent(cold, 3)
  assert.equal(list.length, 3)
  assert.equal(list[0].meetingId, 'm4')
  assert.equal(JSON.stringify(list).includes('childId'), false)
  assert.deepEqual(
    (await listIndependent(cold, 1)).map((m) => m.meetingId),
    ['m4'],
  )
  const resume = r.agents.resume
  r.agents.resume = (opts) =>
    resume({
      ...opts,
      setup: (ctx, child) => {
        child.session.readEvents = cold.session.readEvents
        child.session.isOwnSeq = () => true
        return opts.setup(ctx, child)
      },
    })
  const ask = (meetingId) =>
    askIndependent(r.ctx, { agent: cold }, { meetingId, role: 'mentorA', question: 'why?' }, new Map(), 3)
  await assert.rejects(ask('old'))
  await assert.rejects(ask('../m3'))
  assert.equal((await ask('m2')).meetingId, 'm2')
  assert.equal(r.specs.at(-1).resumeSessionId, 'm2')
  assert.equal((await ask()).meetingId, 'm4')
})
