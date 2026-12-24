#!/usr/bin/env node
/**
 * verify-meeting.mjs — 通过模拟适配器验证完整的会议流程。
 *
 * 检查材料传递、失败状态、工具返回结构及并发限制。
 * 只跑本地假 subagents 服务，不发网络请求，几秒内结束。
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const WORD_SET = ['consensus', 'disagreement', 'degraded', 'error']
const FIX_MATERIALS = 'https://example.test/MATERIAL-TOKEN-42 样本数量=100'
const checks = []
const record = (role, ok, detail) => checks.push({ role, ok, error: ok ? undefined : detail })

const CHAIR = { restated: 'R-TOPIC', focusPoints: ['F1'], speakingOrder: ['mentorA'], risks: ['X'] }
const ANSWER = { answer: 'ANSWER-1：保留对照组。', claims: ['c1'], assumptions: ['a1'], uncertainties: ['u1'], confidence: 'medium' }
const REVIEW = { targets: [{ target: 'mentorA', verdict: 'partially_agree', issues: [{ id: 'i1', severity: 'medium', type: 'logic', quote: 'ANSWER-1', why: 'W1', fix: 'F1' }] }], noIssuesReason: '' }
const RESPOND = { responses: [{ issueKey: 'mentorB:i1', stance: 'accept', reason: 'ok' }], patches: [], append: '', changeSummary: 's', changed: true }
const SUMMARY = { verdict: 'V-结论', consensus: ['C1'], disagreements: [], evidence: ['E1'], actions: ['A1'], questionsForUser: [], confidence: 'high', caveats: [] }
const STAGES = [['chair', '阶段0'], ['answer', '阶段1'], ['review', '阶段2'], ['respond', '阶段3'], ['summary', '阶段4']]

function stageOf(text) {
  const body = String(text || '')
  for (const [stage, tag] of STAGES) if (body.includes('【组会 · ' + tag)) return stage
  return 'unknown'
}

async function runMeetingOnce({ abortAtRespond = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'zuhui-meeting-'))
  const specs = new Map()
  const prompts = {}
  const controller = new AbortController()
  const mod = await import(new URL('../lib/index.js', import.meta.url).href)
  const ctx = {
    fiber: { config: { roles: {}, meeting: { maxRetries: 0, maxRounds: 1, perCallTimeoutMs: 5000, deadlineMs: 120000 } } },
    tools: { register: (spec) => specs.set(spec.name, spec) },
    inject: () => {}, logger: () => {}, on: () => {}, effect: () => {},
    subagents: {
      startActivation: (spec) => {
        const stage = stageOf(spec?.prompt?.[0]?.text)
        prompts[stage] = String(spec?.prompt?.[0]?.text || '')
        // 总结调用还没发出，整场 deadline 已经把 signal abort 掉了。
        if (abortAtRespond && stage === 'respond') controller.abort()
        const payload = { chair: CHAIR, answer: ANSWER, review: REVIEW, respond: RESPOND, summary: SUMMARY }[stage]
        return {
          result: Promise.resolve({ output: [{ type: 'text', text: JSON.stringify(payload) }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      },
    },
  }
  mod.apply(ctx, undefined)
  const exec = { agent: { session: { header: { cwd: dir } } }, signal: controller.signal }
  const value = await specs.get('zuhui').execute({ topic: 'T-TOPIC', materials: FIX_MATERIALS }, exec)
  const saved = JSON.parse(await readFile(join(dir, '.zuhui', 'meetings', value.meetingId + '.json'), 'utf8'))
  return { dir, specs, value, prompts, saved, exec, ctx }
}

function extraKeys(spec, value) {
  const declared = Object.keys(spec?.output?.schema?.properties || {})
  return Object.keys(value || {}).filter((key) => !declared.includes(key))
}

// Hold one meeting open while a forced second meeting completes. Releasing
// the second handle must not release the first one's directory lock.
async function checkConcurrency({ ctx, specs, exec, dir }) {
  const start = args => specs.get('zuhui').execute(args, exec)
  const gate = Promise.withResolvers()
  const entered = Promise.withResolvers()
  const original = ctx.subagents.startActivation
  ctx.subagents.startActivation = spec => {
    entered.resolve()
    const run = original(spec)
    return { ...run, result: gate.promise.then(() => run.result) }
  }
  const held = start({ topic: 'held' })
  try {
    // Wait until the first activation has actually entered the adapter.
    await Promise.race([entered.promise, held.then(() => { throw new Error('adapter was not called') })])
    ctx.subagents.startActivation = original
    await assert.rejects(start({ topic: 'blocked' }), /已有一场会议/)
    const second = await start({ topic: 'parallel', force: true })
    await assert.rejects(start({ topic: 'still blocked' }), /已有一场会议/)
    const elsewhere = { agent: { session: { header: { cwd: join(dir, 'other') } } } }
    await assert.rejects(specs.get('zuhui_status').execute({ meetingId: second.meetingId }, elsewhere), /找不到/)
  } finally {
    ctx.subagents.startActivation = original
    gate.resolve()
    await held
  }
  record('forced meeting preserves the first lock and status stays in the workspace', true)
}

let happy
let aborted
try {
  // 构建产物必须真的把材料块接进每一段（防止改了 src 忘了 build）。
  const emitted = await readFile(join(rootDir, 'lib', 'tool.js'), 'utf8')
  const wired = (emitted.match(/materialsBlock\(/g) || []).length
  record('lib/tool.js threads materialsBlock into every stage prompt', wired >= 5, 'materialsBlock( occurrences = ' + wired)

  happy = await runMeetingOnce({})
  for (const stage of ['chair', 'answer', 'review', 'respond', 'summary']) {
    record('materials reach the ' + stage + ' prompt', (happy.prompts[stage] || '').includes('MATERIAL-TOKEN-42'), 'MATERIAL-TOKEN-42 absent')
  }
  record('a normal meeting reports consensus', happy.value.status === 'consensus', String(happy.value.status))
  record('a normal meeting keeps the chair verdict', happy.saved?.final?.verdict === 'V-结论', JSON.stringify(happy.saved?.final))

  // A failed review must report the budget actually sent to the model.
  const start = happy.ctx.subagents.startActivation
  happy.ctx.subagents.startActivation = spec => stageOf(spec.prompt[0].text) === 'review'
    ? { result: Promise.resolve({ output: [], stopReason: 'max-tokens' }), dispose: async () => {} }
    : start(spec)
  happy.ctx.fiber.config.roles.mentorB = { maxTokens: 40000 }
  const limited = await happy.specs.get('zuhui').execute({ topic: 'review budget' }, happy.exec)
  happy.ctx.subagents.startActivation = start
  delete happy.ctx.fiber.config.roles.mentorB
  record('a truncated review reports the effective limit', limited.status === 'error' &&
    limited.errors.some(message => message.includes('maxTokens=16000')), JSON.stringify(limited.errors))

  aborted = await runMeetingOnce({ abortAtRespond: true })
  record('a failed summary is degraded, never consensus', aborted.value.status === 'degraded', String(aborted.value.status))
  record('a failed summary leaves no verdict behind', !aborted.saved?.final?.verdict, JSON.stringify(aborted.saved?.final))
  record('a failed summary says so in errors', (aborted.value.errors || []).some((e) => e.includes('总结阶段没有产出有效结论')), JSON.stringify(aborted.value.errors))
  record('a failed summary is not rendered as consensus', aborted.value.summaryMarkdown.includes('参会有缺口'), 'header text')
  record('every status stays in the declared word set', [happy.value.status, aborted.value.status].every((s) => WORD_SET.includes(s)), [happy.value.status, aborted.value.status].join(','))

  const extra = extraKeys(happy.specs.get('zuhui'), happy.value)
  record('zuhui returns only keys its output schema declares', extra.length === 0, JSON.stringify(extra))
  const statusValue = await happy.specs.get('zuhui_status').execute({ meetingId: happy.value.meetingId }, happy.exec)
  record('zuhui_status returns only declared keys', extraKeys(happy.specs.get('zuhui_status'), statusValue).length === 0)
  record('zuhui_status reports a verdict, not just finished/interrupted', WORD_SET.includes(String(statusValue.status)), String(statusValue.status))
  const resumed = await happy.specs.get('zuhui_resume').execute({ meetingId: happy.value.meetingId }, happy.exec)
  await checkConcurrency(happy)
  const resumeExtra = extraKeys(happy.specs.get('zuhui_resume'), resumed)
  record('zuhui_resume returns only keys its output schema declares', resumeExtra.length === 0, JSON.stringify(resumeExtra))
} catch (error) {
  record('the fake-adapter meeting runs to completion', false, String(error && error.stack || error))
} finally {
  for (const run of [happy, aborted]) {
    if (run?.dir) await rm(run.dir, { recursive: true, force: true })
  }
}

const failures = checks.filter((c) => c.ok !== true)
console.log(JSON.stringify({ script: 'verify-meeting', allPass: failures.length === 0, failures, checks }, null, 2))
process.exitCode = failures.length === 0 ? 0 : 1