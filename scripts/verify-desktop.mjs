// Read-only smoke check. Neither path loads vendor code or opens a user session.
import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import semver from 'semver'

const contracts = {
  'client-ui-plugin-manager/client': ['plugins.row.config', 'form.mutate('],
  'client-ui-settings-subagent/client': ['subagent-model-selection-settings', 'allowedModels', 'configForms'],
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

async function verify(version, source) {
  assert.ok(semver.valid(version), 'Missing or invalid desktop version')
  const known = ['0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-rc.1'].includes(version)
  if (!known) console.warn('Unverified desktop version ' + version + ' — checking interfaces without certifying UI support')
  const missing = []
  for (const [part, expected] of Object.entries(contracts)) {
    const [pkg, file] = part.split('/')
    const body = await source('dsh-' + pkg, 'lib/' + file + '.js')
    for (const needle of expected) if (!body.includes(needle)) missing.push(part + ': ' + needle)
  }
  assert.deepEqual(missing, [], 'Desktop interface markers missing, inspect before declaring compatibility')
  console.log({ version, known, staticContracts: Object.keys(contracts).length,
    markers: Object.values(contracts).flat().length, desktopInteraction: 'not exercised' })
}

// CI checks the equivalent npm modules on Linux. Read just the expected JS member, in memory.
async function fromRegistry(name, version, member) {
  const root = 'https://registry.npmjs.org/@deepseek-ai/'
  const request = async url => {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw Error(name + ' ' + version + ' HTTP ' + response.status)
    return response
  }
  const metadata = await (await request(root + name + '/' + version)).json()
  assert.equal(metadata.name, '@deepseek-ai/' + name)
  assert.equal(metadata.version, version)
  const data = Buffer.from(await (await request(root + name + '/-/' + name + '-' + version + '.tgz')).arrayBuffer())
  assert.equal('sha512-' + createHash('sha512').update(data).digest('base64'), metadata.dist.integrity)
  return execFileSync('tar', ['-xzOf', '-', 'package/' + member], { input: data, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

async function fromArchive(path) {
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
      assert.ok(item?.offset != null, relative + ' missing')
      return (await read(base + Number(item.offset), item.size)).toString()
    }
    const { version } = JSON.parse(await source('package.json'))
    await verify(version, (name, member) => source('dsh/node_modules/@deepseek-ai/' + name + '/' + member))
  } finally {
    await archive.close()
  }
}

if (process.argv[2] === '--npm') {
  const version = process.argv[3]
  console.log('Checking published modules only, not an installed desktop')
  await verify(version, (name, member) => fromRegistry(name, version, member))
} else {
  await fromArchive(process.argv[2] || process.env.DSH_DESKTOP_ASAR ||
    (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness', 'resources', 'app.asar')))
}
