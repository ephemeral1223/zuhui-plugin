import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { verifyPublished, verifyCandidate } from './release-checks.mjs'

const stable = { version: '1.0.0', publishTimestamp: 1704067200, source: { type: 'npm' }, engines: { dsh: '>=1.0.0' } }
test('candidate documentation tracks the package without requiring an unpublished registry entry', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const { version } = JSON.parse(read('package.json'))
  for (const file of ['README.md', 'README.en.md']) {
    const text = read(file)
    assert.ok(text.includes('/badge/Version-' + version + '-'), file + ' version badge')
    assert.ok(text.includes('**`' + version + '`**'), file + ' version notes')
    for (const tool of ['zuhui_history', 'zuhui_ask']) assert.ok(text.includes(tool), file + ' missing ' + tool)
  }
  assert.ok(read('CHANGELOG.md').split(/\r?\n/).find(line => line.startsWith('## '))?.startsWith('## ' + version + ' '))
})
const manifest = { name: 'sample', version: '1.0.1', engines: { dsh: '>=1.0.0' }, peerDependencies: { '@deepseek-ai/dsh': '>=1.0.0' } }
const registry = {
  name: 'sample',
  'dist-tags': { latest: '1.0.0' },
  versions: { '1.0.0': { version: '1.0.0', engines: stable.engines } },
  time: { '1.0.0': '2024-01-01T00:00:00.501Z' },
}
test('unpublished patch may follow an older stable version without a speculative market entry', () => {
  verifyCandidate(manifest, [stable])
  verifyPublished(manifest.name, [stable], registry)
  assert.throws(() => verifyCandidate(manifest, [{ ...stable, version: '2.0.0' }]), /newer/)
  assert.throws(() => verifyCandidate(manifest, []), /empty/)
  assert.throws(() => verifyCandidate({ ...manifest, peerDependencies: {} }, [stable]), /peer/)
})
test('a published package must match the current manifest and registry', () => {
  verifyCandidate({ ...manifest, version: stable.version }, [stable])
  const wrong = { ...stable, engines: { dsh: '>=2.0.0' } }
  assert.throws(() => verifyCandidate({ ...manifest, version: stable.version }, [wrong]), /engines/)
  assert.throws(() => verifyPublished(manifest.name, [wrong], registry), /engines/)
})
test('reject unavailable packages, stale clocks and omission of the npm latest tag', () => {
  const check = rows => verifyPublished(manifest.name, rows, registry)
  assert.throws(() => check([stable, { ...stable, version: '0.9.0' }]), /unpublished/)
  assert.throws(() => check([{ ...stable, publishTimestamp: 1704067201 }]), /publishTimestamp/)
  assert.throws(() => check([]), /latest/)
  assert.throws(() => verifyPublished('other', [stable], registry), /name/)
})
