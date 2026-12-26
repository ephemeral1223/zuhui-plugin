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
for (const [dsh, cordis] of [['0.2.2-rc.5', '4.1.0'], ['0.3.0-rc.3', '4.2.1'], ['0.3.0-rc.4', '4.2.1'], ['0.3.0-rc.5', '4.2.1']]) {
  assert.equal(gate(pkg, {}, dsh), undefined, 'DSH rejected ' + dsh)
  assert.ok(satisfies(cordis, pkg.peerDependencies['@deepseek-ai/cordis']), 'Cordis peer excludes ' + cordis)
}
for (const old of ['0.1.6', '0.2.0-rc.1', '0.2.2-rc.4']) {
  const refused = gate(pkg, {}, old)
  assert.equal(refused?.name, pkg.name, 'expected DSH to reject ' + old)
  assert.equal(refused.requirements?.['engines.dsh'], range)
}
// A forward probe reports admission only. Alpha API compatibility needs separate testing.
const preview = '0.4.0-alpha.1'
console.log({ runtime, range, installer: 'passed', preview, previewAdmitted: !gate(pkg, {}, preview) })
