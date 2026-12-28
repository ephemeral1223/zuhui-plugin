// Exercise the packed artifact in a disposable DSH profile, with no model calls.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { composeEntries, createRuntimeResolution, getDshRuntimeVersion, isNativeConfigSchema,
  loadProfileDirectory, PluginPackages } from '@deepseek-ai/dsh-app-boot'
import { SkillRegistry, isUserInvocable } from '@deepseek-ai/dsh-skill'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const previous = process.argv[2] && resolve(process.argv[2])
const installAnchor = fileURLToPath(import.meta.resolve('@deepseek-ai/dsh-app-boot/package.json'))
const home = mkdtempSync(join(tmpdir(), 'zuhui-install-'))
const dir = join(home, 'profiles', 'test')
const npm = (cwd, ...args) => execFileSync(process.execPath,
  [process.env.npm_execpath, ...args, '--offline', '--ignore-scripts', '--json'],
  { cwd, encoding: 'utf8' })

try {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    private: true, dsh: { profile: { bundles: [manifest.name] } },
  }))
  const packed = JSON.parse(npm(root, 'pack', '--pack-destination', home))
  const artifact = Array.isArray(packed) ? packed[0] : packed[manifest.name]
  const install = file => npm(dir, 'install', '--no-audit', '--no-fund', '--strict-peer-deps', file)
  const installed = () => JSON.parse(readFileSync(join(dir, 'node_modules', manifest.name, 'package.json'), 'utf8'))
  const patch = join(dir, 'cordis.patch.yml')
  const settings = '- id: zuhui\n  config:\n    meeting:\n      maxRounds: 2\n'
  if (previous) {
    install(previous)
    assert.equal(installed().name, manifest.name)
    assert.notEqual(installed().version, manifest.version)
    writeFileSync(patch, settings)
  }
  install(join(home, artifact.filename))
  assert.equal(installed().version, manifest.version)
  const profile = loadProfileDirectory('dsh', dir, installAnchor)
  assert.deepEqual(profile.skippedBundles, [])
  assert.equal(profile.layers.length, 1)
  const [row] = composeEntries([profile.layers[0].patches, profile.patches])
  assert.equal(row.id, 'zuhui')
  assert.equal(row.name, manifest.name)
  if (previous) {
    assert.equal(readFileSync(patch, 'utf8'), settings)
    assert.equal(row.config.meeting.maxRounds, 2)
  }

  // Resolve the optional schema peer through DSH, as in a desktop profile
  // with autoInstallPeers disabled. The packed plugin has no private copy.
  const resolution = await createRuntimeResolution({ installAnchor, profile, home })
  const ctx = new Context()
  await ctx.plugin(PluginPackages, { resolution })
  await ctx.plugin(SkillRegistry)
  const tools = new Set()
  ctx.provide('tools', { guard() {}, register: spec => tools.add(spec.name) })
  ctx.provide('subagents', {})
  const host = await import(pathToFileURL(join(profile.layers[0].packageDir, manifest.main)).href)
  assert.ok(isNativeConfigSchema(host.Config))
  await ctx.plugin(host, row.config)
  assert.deepEqual(tools, new Set(['zuhui', 'zuhui_resume', 'zuhui_status', 'zuhui_history', 'zuhui_ask']))
  const skills = await ctx.get('skills').list({ cwd: dir })
  assert.deepEqual(skills.filter(isUserInvocable).map(s => s.name).sort(),
    ['zuhui', 'zuhui-au', 'zuhui-ex', 'zuhui-st'])
  console.log({ version: manifest.version, dsh: getDshRuntimeVersion(), upgrade: !!previous,
    tools: tools.size, skills: skills.length })
} finally {
  rmSync(home, { recursive: true, force: true })
}
