// npm 12 keys its JSON result by name. Earlier npm releases return an array.
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = new URL('../', import.meta.url)
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const report = JSON.parse(execSync('npm pack --dry-run --ignore-scripts --json', {
  cwd: root, encoding: 'utf8',
}))
const pack = Array.isArray(report) ? report[0] : report[pkg.name]
assert.equal(pack.version, pkg.version)
const expected = [
  'LICENSE', 'README.md', 'README.en.md', 'package.json', 'cordis.patch.yml',
  'icons/zuhui.svg', 'locale/en.json', 'locale/zh.json', 'lib/client.js',
  ...['index', 'skill', 'tool'].flatMap(name => ['lib/' + name + '.js', 'lib/types/' + name + '.d.ts']),
]
assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort(), 'Unexpected or missing npm files')
console.log({ name: pack.name, version: pack.version, files: expected.length, bytes: pack.size })
