// Offline audit of the isolated 2026-12-24 experiment only. No API calls.
import fs from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
const base = '.verify/dsh-lab/'
const magic = Buffer.from('28b52ffd', 'hex')
function decode(file) {
  const b = fs.readFileSync(file),
    frames = []
  for (let i = 0; i < b.length; ) {
    assert.ok(b.subarray(i, i + 4).equals(magic))
    let next = b.indexOf(magic, i + 4)
    for (;;) {
      try {
        frames.push(zstdDecompressSync(b.subarray(i, next < 0 ? b.length : next)))
        break
      } catch (error) {
        if (next < 0) throw error
        next = b.indexOf(magic, next + 4)
      }
    }
    i = next < 0 ? b.length : next
  }
  return Buffer.concat(frames).toString().trim().split('\n').map(JSON.parse)
}
function meter(rows) {
  const samples = []
  let last
  for (const { type, data: d } of rows) {
    if (type === 'request/header') assert.equal(d.header.config.model, 'deepseek-flash')
    if (!['assistant/message', 'assistant/attempt', 'llm/retry-started'].includes(type)) continue
    const key = d.turn + '/' + d.step
    if (type === 'llm/retry-started') {
      if (last === key) last = null
      continue
    }
    if (!d.usage) {
      samples.push(null)
      last = key
      continue
    }
    if (last === key) samples.pop()
    samples.push(d.usage)
    last = key
  }
  return samples
}
const labels = process.argv.slice(2)
assert.ok(labels.length, 'Specify lab workspace names')
const out = []
for (const label of labels) {
  assert.match(label, /^[on][0-9]+b?$/)
  const records = fs
    .globSync(base + 'workspace/' + label + '/.zuhui/meetings/*.json')
    .map((f) => JSON.parse(fs.readFileSync(f)))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  const sessions = fs
    .globSync(base + 'home/sessions/*workspace-' + label + '--/*/session.v4.jsonl.zstd')
    .map(decode)
  const parents = sessions
    .filter((a) => !a[0].delegationDepth && a.some((x) => x.type === 'tool/call' && x.data.name === 'zuhui'))
    .sort((a, b) => a[0].createdAt - b[0].createdAt)
  assert.equal(records.length, parents.length, label)
  assert.ok(records.length)
  for (const [i, r] of records.entries()) {
    const parent = parents[i],
      start = Date.parse(r.startedAt),
      end = Date.parse(r.finishedAt)
    assert.ok(end >= start && parent[0].createdAt <= start)
    const children = sessions.filter(
      (a) => a[0].delegationDepth && a[0].createdAt >= start && a[0].createdAt <= end,
    )
    const hour = new Date(start + 8 * 3600000).getUTCHours()
    assert.equal(r.startedAt.slice(0, 10), '2026-12-24')
    const factor = (hour >= 14 && hour < 18) || (hour >= 9 && hour < 12) ? 2 : 1
    const totals = (arr) => {
      const rows = arr.flatMap(meter),
        samples = rows.filter(Boolean),
        missing = rows.length - samples.length
      const sum = (k) => samples.reduce((n, x) => n + x[k], 0)
      const hit = sum('cacheReadTokens'),
        input = hit + sum('inputTokens') + sum('cacheWriteTokens'),
        output = sum('outputTokens')
      assert.equal(input + output, sum('totalTokens'))
      return {
        missing,
        requests: samples.length,
        input,
        hit,
        output,
        yuan: +(((input - hit + hit * 0.02 + output * 4) * factor) / 1e6).toFixed(8),
      }
    }
    const child = totals(children)
    if (r.usage)
      assert.deepEqual(r.usage, { input: child.input, output: child.output, missing: child.missing }, label)
    const stages =
      r.stages.filter((s) => s.stage !== 'summary-start').length + Number(!r.usage && r.status === 'error')
    out.push({
      label: i ? 'web' + i : label,
      start: r.startedAt,
      status: r.executionStatus === 'cancelled' ? 'cancelled' : r.status,
      stages,
      seconds: (end - start) / 1000,
      rate: factor === 2 ? 'peak' : 'idle',
      child,
      parent: totals([parent]),
      total: totals([...children, parent]),
    })
  }
}
console.log(JSON.stringify(out, null, 2))
