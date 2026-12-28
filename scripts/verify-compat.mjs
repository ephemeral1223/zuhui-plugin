// Run the real DSH installer check without starting a meeting or a desktop session.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import semver from 'semver'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const app = process.env.DSH_DESKTOP_APP
let specifier = '@deepseek-ai/dsh-app-boot'
if (app) {
  const path = [app, join(app, 'dsh'), join(app, 'resources/app'), join(app, 'resources/app/dsh')]
    .map(root => join(root, 'node_modules/@deepseek-ai/dsh-app-boot/lib/index.js'))
    .find(file => existsSync(file))
  assert.ok(path, 'DSH_DESKTOP_APP must point to an unpacked desktop app')
  specifier = pathToFileURL(path).href
}
const { evaluatePluginCompatibility: gate, getDshRuntimeVersion } = await import(specifier)
const { satisfies } = semver
const runtime = process.env.DSH_RUNTIME_VERSION ?? getDshRuntimeVersion()
const range = pkg.engines.dsh
assert.equal(pkg.peerDependencies['@deepseek-ai/dsh'], range)
assert.equal(gate(pkg, {}, runtime), undefined, 'DSH rejected the target runtime ' + runtime)
const targets = [
  ['0.4.0-rc.1', '4.3.0', '3.21.0'],
  ['0.3.0-rc.5', '4.2.1', '3.20.1'],
  ['0.3.0-rc.4', '4.2.1'],
  ['0.3.0-rc.3', '4.2.1'],
  ['0.2.2-rc.5', '4.1.0'],
]
for (const [dsh, cordis, schemastery] of targets) {
  assert.equal(gate(pkg, {}, dsh), undefined, 'DSH rejected ' + dsh)
  // npm checks even optional peers when installed. Unlike DSH it excludes
  // prereleases unless the comparator set explicitly names their base version.
  assert.ok(satisfies(cordis, pkg.peerDependencies['@deepseek-ai/cordis']), 'Cordis peer excludes ' + cordis)
  assert.ok(satisfies(dsh, range), 'DSH peer excludes ' + dsh + ' under npm semver')
  if (schemastery) assert.ok(satisfies(schemastery, pkg.peerDependencies['@deepseek-ai/schemastery']))
}
for (const old of ['0.1.6', '0.2.0-rc.1', '0.2.2-rc.4']) {
  const refused = gate(pkg, {}, old)
  assert.equal(refused?.name, pkg.name, 'expected DSH to reject ' + old)
  assert.equal(refused.requirements?.['engines.dsh'], range)
}
console.log({ runtime, range, installer: 'passed', peerChecks: targets.length })
