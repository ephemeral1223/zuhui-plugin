// Read-only contract smoke check for the 0.3.0-rc.4 Electron distribution.
// Does not execute vendor code, start the app, access sessions or infer UI behavior.
import { open } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const path =
  process.argv[2] ||
  process.env.DSH_DESKTOP_ASAR ||
  (process.env.LOCALAPPDATA &&
    join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness', 'resources', 'app.asar'))
assert.ok(path, 'Pass the target desktop app.asar path')
const archive = await open(path, 'r')
async function read(position, length) {
  assert.ok(Number.isSafeInteger(length) && length > 0 && length < 64 * 1024 * 1024)
  const buf = Buffer.alloc(length)
  const { bytesRead } = await archive.read(buf, 0, length, position)
  assert.equal(bytesRead, length)
  return buf
}
try {
  const header = await read(0, 16)
  const index = JSON.parse(await read(16, header.readUInt32LE(12)))
  const base = 8 + header.readUInt32LE(4)
  async function source(relative) {
    const item = relative.split('/').reduce((v, k) => v?.files?.[k], index)
    assert.ok(item?.offset, relative + ' missing')
    return (await read(base + Number(item.offset), item.size)).toString()
  }
  const { version } = JSON.parse(await source('package.json'))
  assert.equal(version, '0.3.0-rc.4', 'Recheck version-specific contracts for this build')
  const contracts = {
    'client-ui-chat/client': [
      'conversation.chat.markdown.fence',
      'entryKey:fence.lang',
      'streaming:fence.streaming',
      'function billedInputTokens',
      'usage.uncachedInputTokens+usage.cacheReadTokens+usage.cacheWriteTokens',
    ],
    'subagent/index': [
      'spec.childId ??',
      'reserved child ids require a local backend',
      'parent.model.current()',
      'composedPreset(parent.ctx)',
      'spec.signal',
      'dispose: () => this.dispose(activation)',
      'finishDisposal(activation, true)',
    ],
    'tool-registry-ptc/index':['new ToolExecutionPipeline(ctx','executor.prepare(input)','agent: exec.agent','"tool/ptc-dispatch"'],
    'tools/index': ['guard(guard)', 'this.guards.global', 'this.guards.chainLayers(exec.agent)'],
    'llm/index': ['resolveModelInfo(provider, model, signal)', 'defaultMaxTokens'],
    'token-meter/index': ['key: "tokenUsage"', 'view: (state) => state.totals'],
    'tool-fs/index': ['name: "read"'],
    'tool-web/index': ['name: "web_search"'],
  }
  for (const [part, expected] of Object.entries(contracts)) {
    const [pkg, file] = part.split('/')
    const body = await source('dsh/node_modules/@deepseek-ai/dsh-' + pkg + '/lib/' + file + '.js')
    for (const needle of expected) assert.ok(body.includes(needle), part + ' contract changed: ' + needle)
  }
  console.log({ version, staticContracts: Object.keys(contracts).length, desktopInteraction: 'not exercised' })
} finally {
  await archive.close()
}
