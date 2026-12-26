import assert from 'node:assert/strict'
import semver from 'semver'

// A local candidate may be newer than every published version.
export function verifyCandidate(manifest, rows) {
  const range = manifest.engines?.dsh
  assert.ok(range && manifest.peerDependencies?.['@deepseek-ai/dsh'] === range, 'DSH engine and peer ranges must match')
  assert.ok(rows.length, 'empty version list')
  for (const row of rows) {
    assert.ok(!semver.gt(row.version, manifest.version), 'index contains a newer package than the checkout')
    if (row.version !== manifest.version) continue
    assert.equal(row.source?.type, 'npm', 'current version must use npm')
    assert.equal(row.engines?.dsh, range, 'current version engines.dsh differs from package.json')
  }
}

// Verify against the public registry only. Never follow a registry URL from the index.
export function verifyPublished(name, rows, registry) {
  assert.equal(registry.name, name, 'registry name mismatch')
  const latest = registry['dist-tags']?.latest
  assert.ok(latest && rows.some(row => row.version === latest && row.source?.type === 'npm'),
    'missing npm latest version ' + latest)
  for (const row of rows) {
    if (row.source?.type !== 'npm') continue
    const published = registry.versions?.[row.version]
    assert.equal(published?.version, row.version, 'unpublished npm version ' + row.version)
    const stamp = Date.parse(registry.time?.[row.version])
    assert.ok(Number.isFinite(stamp), row.version + ' missing npm publication time')
    assert.equal(row.publishTimestamp, Math.floor(stamp / 1000), row.version + ' incorrect publishTimestamp')
    assert.equal(row.engines?.dsh, published.engines?.dsh, row.version + ' engines.dsh differs from npm')
  }
}
