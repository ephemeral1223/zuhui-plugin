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
  'assets/architecture.zh.svg', 'assets/architecture.en.svg',
  'assets/zuhui.svg', 'assets/meeting.gif', 'assets/roles.png',
  'CONFIGURATION.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md',
  'icons/zuhui.svg', 'locale/en.json', 'locale/zh.json', 'lib/client.js',
  ...['index', 'skill', 'tool', 'protocol', 'independent'].flatMap(name => ['lib/' + name + '.js', 'lib/types/' + name + '.d.ts']),
]
assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort(), 'Unexpected or missing npm files')
const read = file => readFileSync(new URL(file, root), 'utf8')
assert.equal(pkg.license, 'SEE LICENSE IN LICENSE')
assert.match(read('LICENSE'), /^MIT \+ NO CLAUDE License \(MITNC-1\.0\)\r?\nSPDX-License-Identifier: LicenseRef-MITNC-1\.0/)
assert.equal(read('icons/zuhui.svg'), read('market/icons/zuhui.svg'), 'Market and plugin icons differ')
for (const file of ['README.md', 'README.en.md', 'CONFIGURATION.md']) {
  const doc = read(file)
  for (const [, path] of doc.matchAll(/(?:\]\(|(?:href|src)=")\.\/([^"#)]+)/g)) {
    assert.ok(expected.includes(path), file + ' refers to an unpackaged file: ' + path)
  }
  const headings = [...doc.matchAll(/^#{2,3} (.+)$/gm)].map(([, title]) => title.toLowerCase().replaceAll(' ', '-'))
  for (const [, id] of doc.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(headings.includes(id), file + ' has a broken section link: ' + id)
  }
}
console.log({ name: pack.name, version: pack.version, files: expected.length, bytes: pack.size })
