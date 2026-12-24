// Exercise failed registrations without sending any data to a model.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'

const dir = mkdtempSync(join(tmpdir(), 'zuhui-privacy-'))
const previous = process.env.ZUHUI_TRACE
const marker = 'fixture-private-detail'
const failure = new Error(marker)
const fail = () => { throw failure }

try {
  const file = join(dir, 'boot.log')
  process.env.ZUHUI_TRACE = file
  apply({
    [marker]: true,
    get: () => ({ register: fail }),
    effect: fail,
    inject(names) {
      if (names.includes('skills')) fail()
    },
  }, {})
  assert.throws(() => apply({ tools: { register: fail }, inject() {} }, {}), err => err === failure)
  const log = readFileSync(file, 'utf8')
  assert.match(log, /skill effect failed/)
  assert.match(log, /registerZuhuiTool/)
  assert.ok(!log.includes(marker), 'Boot diagnostics leaked exception details or host keys')
  assert.ok(!log.includes(import.meta.url), 'Boot diagnostics leaked a stack trace')
  console.log('Boot diagnostics omit exception details, stack traces and host keys.')
} finally {
  if (previous === undefined) delete process.env.ZUHUI_TRACE
  else process.env.ZUHUI_TRACE = previous
  rmSync(dir, { recursive: true, force: true })
}
