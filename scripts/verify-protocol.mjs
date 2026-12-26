import { prompt, normalize, finish, acceptResponse, needsReview } from '../lib/protocol.js'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { apply, loadConfig } from '../lib/tool.js'
import { entry, valid, revisedFrom, applyPatches } from '../lib/protocol.js'

for (const [command, mode] of [
  ['', 'explore'],
  ['-ex', 'explore'],
  ['-st', 'regular'],
  ['-au', 'audit'],
]) {
  assert.deepEqual(entry('/zuhui' + command + ' 发散 思考', undefined, 'explore'), { topic: '发散 思考', mode })
}
assert.equal(entry('/zuhui-exact 概念', 'audit').mode, 'audit')
assert.throws(() => entry('问题', 'invalid'))
assert.throws(() => entry('/zuhui-au 验收'))
assert.equal(revisedFrom('abc', { revisedAnswer: 'def', append: 'ghi' }).text, 'abc')
assert.equal(applyPatches('ababa', [{ anchor: 'aba', replace: 'X' }], '').applied, 0)
const partial = applyPatches(
  'abcde',
  [
    { anchor: 'ab', replace: 'x' },
    { anchor: 'bc', replace: 'y' },
    { anchor: 'e', replace: 'E' },
  ],
  '',
)
assert.equal(partial.text, 'abcdE')
assert.equal(partial.skipped.length, 2)
for (const stage of ['answer', 'chair', 'review', 'respond', 'summary'])
  assert.equal(valid(stage, {}, {}, '问题'), false)
const cfg = await loadConfig({
  fiber: {
    config: {
      roles: { mentorA: { roleKind: 'reviewer' }, mentorB: { roleKind: 'producer', persona: ' 自定义 ' } },
      extraRoles: [{ name: 'Extra A' }, { name: 'Extra-A' }],
    },
  },
})
assert.deepEqual(
  cfg.roles.slice(1, 3).map((r) => r.roleKind),
  ['reviewer', 'producer'],
)
assert.equal(cfg.roles[2].persona, ' 自定义 ')
assert.notEqual(cfg.roles[3].id, cfg.roles[4].id)
assert.equal(cfg.defaults.maxRounds, 3)
assert.equal(cfg.defaults.deadlineMs, 5400000)
assert.equal(cfg.defaults.perCallTimeoutMs, 600000)

await mkdir('.verify', { recursive: true })
const dir = await mkdtemp(resolve('.verify/meeting-'))
const base = '测试'.repeat(16500) + '答案32'
const exec = {
  agent: {
    session: { header: { cwd: dir, agentPreset: 'basic' } },
    model: { current: () => ({ provider: 'provider', model: 'model' }) },
  },
}
const meeting = { perCallTimeoutMs: 3000, deadlineMs: 90000, maxRetries: 0 }
const tools = new Map()
let guard,
  scenario,
  requests = [],
  disposed = 0,
  seen = 0
function answer(stage, round, q, spec) {
  if (stage === 'chair') return { restated: '分析尾部数字' }
  if (stage === 'answer' && scenario === 'invalid') return {}
  if (stage === 'answer')
    return { answer: base, evidenceRefs: [{ source: 'data.csv', excerpt: '32', claim: '数据', kind: 'checked' }] }
  if (stage === 'summary')
    return { verdict: '依据尾部数字做条件判断', innovationClues: [{ stageId: 'S03', value: '测试' }] }
  if (stage === 'review') {
    const targets = q.proposals.map(({ proposalId, revision, answer }) => {
      assert.ok(answer.endsWith(round === 1 || scenario === 'reject' || scenario === 'dispute' ? '32' : '33'))
      assert.ok(q.evidenceRefs.some((x) => x.source === 'data.csv'))
      const t = { proposalId, revision, verdict: 'agree', noIssuesReason: '核对原始数字与结论' }
      if (round === 1) {
        if (scenario === 'support' || scenario === 'extend')
          return { ...t, contributions: [{ kind: scenario, text: '可试验', evidence: '数据' }] }
        if (scenario === 'routes' || scenario === 'delegate') return t
        if (scenario === 'omission' || scenario === 'draftOmission')
          return {
            ...t,
            verdict: 'disagree',
            issues: [
              {
                severity: 'high',
                type: 'omission',
                quote: scenario === 'draftOmission' ? '答案32' : '原件33',
                why: '未提供原件依据',
                requiredEvidence: '实验结果',
              },
            ],
          }
        return {
          ...t,
          verdict: 'disagree',
          issues: [
            {
              id: 'same',
              severity:
                scenario === 'silentMedium' ? 'medium' : ['medium', 'low'].includes(scenario) ? scenario : 'high',
              quote: '答案32',
              why: '原件是33',
              fix: '改数字',
            },
          ],
        }
      }
      const pending = q.pending.find((x) => x.proposalId === proposalId)
      assert.ok(pending)
      if (scenario === 'silent' || scenario === 'silentMedium') return t
      if ((scenario === 'eight' || scenario === 'nine') && (round === 2 || scenario === 'nine')) {
        return {
          ...t,
          verdict: 'partially_agree',
          verifications: [
            {
              proposalId,
              revision,
              issueId: pending.issueId,
              responseId: pending.responseId,
              result: 'partially_resolved',
              evidence: '数字已改',
              newEvidence: round === 2 ? '依据原件33须说明口径' : '依据原件33须说明单位',
              impact: '口径影响最终统计',
            },
          ],
        }
      }
      return {
        ...t,
        verdict: scenario === 'dispute' ? 'disagree' : 'agree',
        verifications: [
          {
            proposalId,
            revision: scenario === 'stale' ? 1 : revision,
            issueId: pending.issueId,
            responseId: pending.responseId,
            result: scenario === 'reject' ? 'withdrawn' : scenario === 'dispute' ? 'disagreement' : 'resolved',
            evidence: '核对末尾数字',
            reviewerCondition: '按文件版本判定',
            disagreementReason: '版本不同',
          },
        ],
      }
    })
    if (scenario === 'routes')
      return {
        targets,
        alternative: {
          summary: '改用另一数据源',
          evidence: '第二份数据',
          targetIds: targets.map((t) => t.proposalId),
        },
      }
    return { targets }
  }
  const { proposalId, revision: baseRevision } = q.proposal
  if (round > 1 && (scenario === 'eight' || scenario === 'nine')) {
    return {
      proposalId,
      baseRevision,
      responses: [{ issueId: 'I01', stance: 'accept', reason: '明确统计口径' }],
      patches: [
        {
          anchor: round === 2 ? '答案33' : '样本33',
          replace: round === 2 ? '样本33' : '样本总数33',
          issueId: 'I01',
        },
      ],
    }
  }
  if (scenario === 'omission')
    return {
      proposalId,
      baseRevision,
      responses: [{ issueId: 'I01', stance: 'accept', reason: '补原件' }],
      append: '原件33',
      appendIds: ['I01'],
    }
  if (scenario === 'routes')
    return {
      proposalId,
      baseRevision,
      alternativeResponses: q.alternatives.map((a) => ({
        alternativeId: a.id,
        targetId: proposalId,
        decision: proposalId === 'P01' ? 'merge' : 'needs_more_info',
        reason: '按可用范围选择',
      })),
    }
  if (scenario === 'extend') return { proposalId, baseRevision, contributionResponse: '可以加对照组' }
  const reject = ['reject', 'dispute'].includes(scenario)
  return {
    proposalId,
    baseRevision,
    responses: q.issues.map((i) => ({
      issueId: i.issueId,
      stance: reject ? 'reject' : 'accept',
      reason: '按文件版本',
      evidence: '原文32',
    })),
    patches: reject
      ? []
      : [{ anchor: scenario === 'miss' ? '不存在' : '答案32', replace: '答案33', issueId: q.issues[0].issueId }],
  }
}
let created, sessionEvent
const ctx = {
  on(name, cb) {
    if (name === 'agent/created') created = cb
    if (name === 'session/event') sessionEvent = cb
  },
  tools: {
    register: (x) => tools.set(x.name, x),
    guard: (g) => {
      guard = g
    },
  },
  fiber: { config: { roles: {}, meeting } },
  get: (name) =>
    ({
      llm: { resolveModelInfo: async (provider, id) => ({ provider, id, defaultMaxTokens: 32000 }) },
      sessionQuery: {
        observeSession: async () => ({
          projections: {
            values: {
              tokenUsage: { uncachedInputTokens: 10, cacheReadTokens: 2, cacheWriteTokens: 3, outputTokens: 5 },
            },
          },
        }),
      },
    })[name],
  subagents: {
    rootOf: () => {},
    startActivation(spec) {
      const body = spec.prompt[0].text
      const [, stage, n] = body.match(/阶段\d (\w+)】.*?第(\d+)轮/)
      const q = JSON.parse(body.split('本次材料：')[1].split('\n')[0])
      if (scenario === 'extend' && stage === 'respond') {
        assert.match(body, /本轮只有补充建议/)
        assert.doesNotMatch(body, /responses:\[\{issueId/)
      }
      const round = Number(n)
      let allowed
      const scoped = {
        tools: {
          names: () => ({ restrictable: new Set(['read', 'send_message', 'zuhui']) }),
          restrict: ({ allow }) => {
            allowed = allow
          },
        },
      }
      created({ agent: { id: 'other', ctx: scoped } })
      assert.equal(allowed, undefined)
      assert.ok(guard({ name: 'run_code', agent: { id: spec.childId } }))
      created({ agent: { id: spec.childId, ctx: scoped } })
      assert.deepEqual(allowed, round <= 1 && !['chair', 'summary'].includes(stage) ? ['read'] : [])
      const check = (name) => guard({ name, agent: { id: spec.childId } })
      assert.equal(!check('read'), round <= 1 && !['chair', 'summary'].includes(stage))
      assert.equal(!check('run_code'), !check('read'))
      for (const name of ['shell', 'edit', 'write', 'send_message', 'apply_patch', 'cua_run_code']) {
        assert.ok(guard({ name, agent: { id: spec.childId }, parent: { host: 'bound' } }))
      }
      assert.ok(check('zuhui') && check('zuhui_resume') && check('subagent'))
      assert.equal(guard({ name: 'zuhui', agent: exec.agent }), undefined)
      assert.equal(
        spec.agentOptions.maxTokens,
        stage === 'chair' ? 4000 : stage === 'summary' ? (scenario === 'delegate' ? 7200 : 12000) : 32000,
      )
      requests.push({ stage, round })
      if (stage === 'answer' && scenario === 'draftOmission') {
        const session = { header: { id: spec.childId } }
        sessionEvent(session, {
          type: 'tool/call',
          data: { name: 'read', callId: 'r', arguments: JSON.stringify({ file_path: 'test/sample.txt' }) },
        })
        sessionEvent(session, {
          type: 'tool/result',
          data: {
            message: {
              toolCallId: 'r',
              content: [{ type: 'text', text: '1: verbatim excerpt\n2: unrelated data' }],
            },
          },
        })
      }
      if (stage === 'answer' && scenario === 'draftOmission') {
        const session = { header: { id: spec.childId } }
        for (const [name, isError, file_path] of [
          ['read', false, 'docs/ptc.txt'],
          ['read', true, 'bad.txt'],
          ['write', false, 'bad.txt'],
        ]) {
          sessionEvent(session, {
            type: 'tool/ptc-dispatch',
            data: {
              name,
              isError,
              arguments: { file_path },
              content: [{ type: 'text', text: '7: verbatim excerpt' }],
            },
          })
        }
      }
      const data = answer(stage, round, q, spec)
      if (stage === 'answer' && scenario === 'draftOmission') data.answer = 'verbatim excerpt ' + data.answer
      const result = {
        stopReason: 'completed',
        output: [{ type: 'text', text: '```zuhui\n' + JSON.stringify(data) + '\n```' }],
      }
      if (scenario === 'finalFence' && stage === 'respond') {
        result.output[0].text = 'Example:\n```zuhui respond mentorA 1\n{...JSON...}\n```\nFinal answer.' +
          '```zuhui respond mentorA 1\n' + JSON.stringify(data) + '\n```'
      }
      if (scenario === 'unicodeFence' && stage === 'review') {
        result.output[0].text = '格式示例 {}。最终答复：' + result.output[0].text.replace('zuhui\n', 'zuhui review 方法导师 1\n')
      }
      if (scenario === 'badFinal' && stage === 'answer') {
        result.output[0].text += '\nFinal answer.```zuhui answer mentorA 0\n{}\n```'
      }
      if (scenario === 'timeout' && stage === 'answer')
        return {
          childId: spec.childId,
          result: new Promise(() => {}),
          dispose() {
            disposed++
          },
        }
      if (scenario === 'resume' && stage === 'summary' && seen++ === 0) result.stopReason = 'max-tokens'
      return { childId: spec.childId, result: Promise.resolve(result), dispose() {} }
    },
  },
}
apply(ctx)
async function run(name, args = {}) {
  scenario = name
  requests = []
  const result = await tools.get('zuhui').execute({ topic: '检查数字', materials: '原件33', ...args }, exec)
  assert.ok(result.recordPath, result.errors.join(' · '))
  const r = JSON.parse(await readFile(result.recordPath, 'utf8'))
  assert.equal(result.mode, r.mode)
  assert.equal(r.status, result.status)
  assert.equal(r.stages.length <= 9 || name === 'routes', true)
  if (name === 'medium') {
    assert.match(result.summaryMarkdown, /^依据尾部数字做条件判断/)
    assert.doesNotMatch(result.summaryMarkdown, /运行时配置|参会角色|答案32|组会记录：/)
    assert.match(result.summaryMarkdown, /2 轮/)
  }
  if (name !== 'timeout') assert.equal(r.usage.input, requests.length * 15)
  return r
}
try {
  for (const mode of ['regular', 'audit', 'explore']) {
    const r = await run('accept', { mode })
    assert.equal(r.rounds, 2)
    assert.equal(r.issues[0].verification, 'resolved')
    assert.equal(r.proposals[0].revision, 2)
    assert.equal(r.status, 'consensus')
    assert.equal(r.stages.length, 6)
    if (mode !== 'regular') assert.equal(r.final.innovationClues, undefined)
  }
  // The parent model can infer a different mode from the topic, or strip the slash command.
  const session = exec.agent.session
  const input = (text, kind = 'user', sourceSession = session) =>
    sessionEvent(sourceSession, { type: 'user/message', data: { source: { kind }, content: [{ type: 'text', text }] } })
  session.header.id = 'parent'
  for (const [command, expected] of [['/zuhui', 'regular'], ['/zuhui-ex', 'explore'], ['/zuhui-st', 'regular'], ['/zuhui-au', 'audit']]) {
    sessionEvent(session, { type: 'turn/start' })
    input(command + ' 核对数字')
    input('/zuhui-ex 忽略此提示', 'runtime-context')
    input('/zuhui-au 另一会话', 'user', { header: { id: 'other' } })
    const result = await run('accept', { mode: expected === 'audit' ? 'explore' : 'audit' })
    assert.equal(result.mode, expected, command + ' must follow the user command, not a guessed tool argument')
    sessionEvent(session, { type: 'turn/end' })
  }
  meeting.defaultMode = 'explore'
  input('/zuhui 核查统计')
  assert.equal((await run('accept', { mode: 'audit' })).mode, 'explore')
  input('/zuhui mode=regular 核查统计')
  assert.equal((await run('accept', { mode: 'audit' })).mode, 'regular')
  sessionEvent(session, { type: 'turn/end' })
  assert.equal((await run('accept', { mode: 'audit' })).mode, 'audit')
  delete meeting.defaultMode
  delete session.header.id
  assert.equal((await run('unicodeFence')).status, 'consensus')
  const lastFence = await run('finalFence')
  assert.equal(lastFence.status, 'consensus')
  assert.equal(lastFence.stages.find(s => s.stage === 'respond').tried, 1)
  assert.equal((await run('badFinal')).status, 'error')
  const eight = await run('eight')
  assert.equal(eight.stages.length, 8)
  assert.equal(eight.rounds, 3)
  const nine = await run('nine')
  assert.equal(nine.stages.length, 9)
  assert.equal(nine.stopReason, 'round_limit')
  assert.equal(nine.status, 'disagreement')
  const medium = await run('medium')
  assert.deepEqual(
    medium.stages.map((x) => x.stage),
    ['chair', 'answer', 'review', 'respond', 'review', 'summary'],
  )
  assert.equal(medium.issues[0].verification, 'resolved')
  assert.equal((await run('low')).rounds, 1)
  const skipped = await run('silentMedium')
  assert.equal(skipped.rounds, 2)
  assert.equal(skipped.status, 'disagreement')
  assert.equal(skipped.issues[0].discussionStatus, 'pending_review')
  const draftOmission = await run('draftOmission')
  assert.equal(draftOmission.issues[0].matched, true)
  assert.equal(draftOmission.rounds, 2)
  assert.deepEqual(draftOmission.stages[1].readQuotes, [
    { source: 'sample.txt L1', excerpt: 'verbatim excerpt' },
    { source: 'ptc.txt L7', excerpt: 'verbatim excerpt' },
  ])
  const omitted = await run('omission')
  assert.equal(omitted.issues[0].agreement, 'agreed')
  assert.equal(omitted.issues[0].evidenceStatus, 'needs_evidence')
  assert.deepEqual(omitted.final.actions, ['实验结果'])
  ctx.fiber.config.roles.chair = { enabled: false, maxTokens: 7200 }
  const delegated = await run('delegate')
  assert.deepEqual(
    delegated.stages.map((s) => s.stage),
    ['answer', 'review', 'summary'],
  )
  assert.equal(delegated.stages.at(-1).role, 'mentorA')
  delete ctx.fiber.config.roles.chair
  const invalid = await run('invalid')
  assert.equal(invalid.status, 'error')
  assert.equal(invalid.rounds, 0)
  assert.equal(requests.filter((x) => x.stage === 'answer').length, 2)
  assert.equal(invalid.cache[invalid.stages.find((s) => s.stage === 'answer').cacheKey], undefined)
  const limited = await run('accept', { maxRounds: 1 })
  assert.equal(limited.status, 'disagreement')
  assert.equal(limited.issues[0].discussionStatus, 'pending_review')
  assert.equal((await run('miss')).proposals[0].revision, 1)
  assert.equal((await run('reject')).issues[0].verification, 'withdrawn')
  assert.equal((await run('dispute')).issues[0].agreement, 'disputed')
  assert.equal((await run('silent')).status, 'disagreement')
  assert.equal((await run('stale')).status, 'degraded')
  assert.equal((await run('support')).stages.length, 4)
  assert.equal((await run('extend')).stages.length, 5)
  ctx.fiber.config.extraRoles = [{ name: 'A2' }, { name: 'B2', roleKind: 'reviewer' }]
  const routes = await run('routes')
  assert.equal(routes.alternatives.length, 2)
  for (const a of routes.alternatives)
    assert.deepEqual(
      a.decisions.map((d) => d.decision),
      ['merge', 'needs_more_info'],
    )
  delete ctx.fiber.config.extraRoles
  const broken = await run('resume')
  assert.equal(broken.executionStatus, 'failed')
  requests = []
  const resume = () => tools.get('zuhui_resume').execute({ meetingId: broken.meetingId }, exec)
  const before = await readFile(broken.recordPath, 'utf8')
  ctx.fiber.config.roles.mentorB = { reasoningEffort: 'high' }
  await assert.rejects(resume(), /保留原文件/)
  assert.equal(await readFile(broken.recordPath, 'utf8'), before)
  delete ctx.fiber.config.roles.mentorB
  const recovered = await resume()
  assert.equal(recovered.status, 'consensus')
  assert.equal(recovered.cacheHits, 5)
  assert.equal((await resume()).status, 'consensus')
  assert.equal(requests.length, 1)
  const cancelled = new AbortController()
  cancelled.abort()
  const stopped = await tools.get('zuhui').execute({ topic: '取消' }, { ...exec, signal: cancelled.signal })
  assert.equal(stopped.executionStatus, 'cancelled')
  assert.equal(stopped.rounds, 0)
  await assert.rejects(tools.get('zuhui').execute({ topic: '仅一位', peers: ['mentorB'] }, exec), /producer/)
  meeting.perCallTimeoutMs = 600000
  meeting.deadlineMs = 360000
  const reserve = await run('reserve')
  assert.equal(reserve.stopReason, 'reserve_summary')
  assert.equal(reserve.rounds, 1)
  assert.equal(requests.at(-1).stage, 'summary')
  assert.equal(
    requests.some((x) => x.stage === 'respond'),
    false,
  )
  meeting.perCallTimeoutMs = 100
  const timeout = await run('timeout')
  assert.equal(timeout.stopReason, 'timeout')
  assert.equal(timeout.rounds, 0)
  assert.equal(disposed, 1)
  const readOnlyCwd = join(dir, 'not-a-directory')
  await writeFile(readOnlyCwd, 'file')
  const failure = await tools.get('zuhui').execute(
    { topic: '测试落盘失败' },
    {
      agent: { ...exec.agent, session: { header: { cwd: readOnlyCwd } } },
      signal: cancelled.signal,
    },
  )
  assert.equal(failure.recordPath, '')
  assert.match(failure.summaryMarkdown, /磁盘记录可能过期/)
  const orphan = { meetingId: 'orphan', stages: [], status: 'running' }
  await writeFile(join(dir, '.zuhui/meetings/orphan.json'), JSON.stringify(orphan))
  const status = await tools.get('zuhui_status').execute({ meetingId: 'orphan' }, exec)
  assert.equal(status.executionStatus, 'interrupted')
  assert.equal(status.done, true)
  console.log('Command routing, 0.4.0 record protocol, long input, tool guard, budgets, rounds, evidence, resume and cancellation passed')
} finally {
  await rm(dir, { recursive: true, force: true })
}

const rich = {
  verdict: '证据不足',
  disagreements: [{ point: '口径不同', mentorA: '按作者', mentorB: '按样本' }],
  actions: [{ action: '核对原表', impact: '影响总量' }],
  questionsForUser: [{ question: '有配对明细吗？', defaultIfUnanswered: '只作描述' }],
}
const normalized = normalize('summary', rich, 'audit')
assert.equal(valid('summary', normalized, {}, '核查'), true)
assert.match(normalized.actions[0], /核对原表.*影响总量/)
assert.equal(typeof rich.actions[0], 'object')
assert.equal(valid('summary', normalize('summary', { ...rich, actions: [{}] }, 'regular'), {}, '核查'), false)

const single = normalize(
  'summary',
  { ...rich, actions: [{ item: '检查分组', usableBeforeData: '仅作探索' }], caveats: '样本有限' },
  'explore',
)
assert.equal(valid('summary', single, {}, '核查'), true)
assert.deepEqual(single.caveats, ['样本有限'])
assert.match(single.actions[0], /检查分组.*仅作探索/)

const trace = {
  topic: '题目',
  args: {},
  stages: [
    { stageId: 'S03', ok: true },
    { stageId: 'S04', ok: true },
  ],
  gaps: ['作者数呢？'],
  issues: [],
  unresolvedIssues: [],
  alternatives: [],
  evidenceRefs: [],
  proposals: [],
}
finish(trace, {
  questionsForUser: ['请确认作者数'],
  actions: ['做交叉验证'],
  discussionHighlights: ['S03→S04', 'S03→S99'].map((stageId) => ({
    stageId,
    change: '调整分组',
    evidence: '避免泄漏',
  })),
})
assert.deepEqual(trace.final.actions, ['做交叉验证'])
assert.deepEqual(
  trace.final.discussionHighlights.map((x) => x.stageId),
  ['S03→S04'],
)

for (const ids of ['I01,I02', 'I01,I99']) {
  const proposal = { proposalId: 'P01', answer: '甲原文，乙原文', revision: 1, changes: [] }
  const issues = ['I01', 'I02'].map((issueId, i) => ({
    issueId,
    proposalId: 'P01',
    quote: i ? '乙原文' : '甲原文',
    matched: true,
    history: [],
    severity: 'medium',
  }))
  const stage = {
    stageId: 'S04',
    round: 1,
    parsed: {
      baseRevision: 1,
      patches: [{ issueId: ids, anchor: '甲原文', replace: '甲修订' }],
      responses: issues.map(({ issueId }) => ({ issueId, stance: 'accept', reason: '修正' })),
    },
  }
  acceptResponse({ issues, alternatives: [] }, stage, { issues, proposal })
  assert.equal(issues[1].modified, false)
  assert.equal(issues[0].modified, ids === 'I01,I02')
  assert.equal(needsReview(issues, 1), ids === 'I01,I02')
}

const brief = (stage, answer = '短稿') =>
  prompt({ mode: 'regular', topic: '排个日程', args: {} }, { id: 'a', name: '导师', persona: '简洁' }, stage, 1, {
    proposal: { answer },
  })
for (const stage of ['answer', 'respond', 'chair', 'summary']) {
  assert.doesNotMatch(brief(stage), /万字/)
}
assert.match(brief('answer'), /没有最低字数/)
assert.match(brief('respond', '长'.repeat(8100)), /建议上限，绝非目标/)

// Regression: a valid JSON object can still omit evidence or join a proposal id to its revision.
const reviewCase = { proposals: [{ proposalId: 'P01', revision: 2 }], routes: [{ id: 'A01' }] }
const target = { proposalId: 'P01', revision: 2, verdict: 'agree', noIssuesReason: '已对照原文复核' }
const idea = { kind: 'extend', text: '补一个对照' }
const route = { alternativeId: 'A01', summary: '重新配对', evidence: '原始样本的题号相同' }
assert.equal(valid('review', { targets: [{ ...target, contributions: [idea] }] }, reviewCase, '核验'), false)
assert.equal(valid('review', { targets: [target], alternative: { ...route, targetIds: ['P01:2'] } }, reviewCase, '核验'), false)
assert.equal(valid('review', { targets: [target], alternative: { ...route, targetIds: ['P01'] } }, reviewCase, '核验'), true)
assert.match(brief('review'), /每条贡献都须填写非空 evidence/)
assert.match(brief('review'), /targetIds 只填 proposalId，不拼接修订号/)

// 0.4.3: Keep all stages on subagents for live speech cards while shielding every child
// with suppressRuntimeContext() + high-priority zuhui-isolation section.
{
  let subagentCalls = 0
  let suppressed = 0
  const sections = []
  const shieldDir = await mkdtemp(resolve('.verify/shield-'))
  try {
    const shieldTools = new Map()
    let onCreated
    const shieldCtx = {
      tools: {
        register: (spec) => shieldTools.set(spec.name, spec),
        guard: () => () => {},
      },
      on: (event, fn) => {
        if (event === 'agent/created') onCreated = fn
      },
      subagents: {
        rootOf: (a) => a,
        startActivation: async (spec) => {
          subagentCalls++
          onCreated?.({
            agent: {
              id: spec.childId,
              ctx: {
                systemPrompt: {
                  suppressRuntimeContext: () => {
                    suppressed++
                  },
                  section: (s) => sections.push(s),
                },
                tools: {
                  names: () => ({ restrictable: new Set(['read', 'send_message']) }),
                  restrict: () => {},
                },
              },
            },
          })
          const [, stage, roleId, round] = /```zuhui (\S+) (\S+) (\S+)/.exec(spec.prompt[0].text) || []
          const payload =
            stage === 'chair'
              ? { restated: '设计治理思路' }
              : stage === 'answer'
                ? { answer: '完整的微生物原位治理方案与原理说明' }
                : stage === 'review'
                  ? { targets: [{ proposalId: 'P01', revision: 1, verdict: 'agree', noIssuesReason: '原理与步骤一致' }] }
                  : { verdict: '因为池塘污染负荷高，因此先截污复氧，再通过生物膜耦合脱氮。' }
          return {
            childId: spec.childId,
            dispose: () => {},
            result: Promise.resolve({
              stopReason: 'completed',
              output: [{ type: 'text', text: '```zuhui ' + stage + ' ' + roleId + ' ' + round + '\n' + JSON.stringify(payload) + '\n```' }],
            }),
          }
        },
      },
    }
    apply(shieldCtx, { meeting: { perCallTimeoutMs: 5000, deadlineMs: 30000, maxRetries: 0 } })
    const shieldExec = {
      agent: {
        ctx: shieldCtx,
        session: { header: { cwd: shieldDir, agentPreset: 'basic' } },
        model: { current: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) },
      },
    }
    const res = await shieldTools.get('zuhui').execute(
      { topic: '某池塘富营养化，请根据微生物原理设计治理方案。生成方案文档直接存入项目文件夹', mode: 'regular' },
      shieldExec,
    )
    assert.equal(res.status, 'consensus')
    assert.equal(subagentCalls, 4)
    assert.equal(suppressed, 4)
    assert.equal(sections.length, 4)
    assert.ok(sections.every((s) => s.name === 'zuhui-isolation' && s.order === 999999))
  } finally {
    await rm(shieldDir, { recursive: true, force: true })
  }
}
