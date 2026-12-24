#!/usr/bin/env node
/**
 * sync-client-personas.mjs — inject the 9 preset persona strings into the
 * browser half so the form's persona placeholder is byte-equal to the host's
 * `personaFor`.
 *
 * The browser half cannot import the host at runtime, and build-client.mjs wraps
 * the half's source verbatim, so the resolved preset texts must physically live
 * in src/client/index.js. This script is the single source of that copy: it
 * reads the freshly built lib/tool.js, resolves personaFor(role, style) for the
 * 9 combos, and rewrites the block between the CLIENT_PERSONAS markers. Run it
 * after the host personas change; verify-client.mjs asserts the result still
 * matches the host byte-for-byte.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = join(here, '..')
const indexPath = join(rootDir, 'src', 'client', 'index.js')
const toolPath = join(rootDir, 'lib', 'tool.js')

const tool = await import(pathToFileURL(toolPath).href)
const roles = ['chair', 'mentorA', 'mentorB']
const styles = ['neutral', 'authentic', 'fantasy']

const personas = {}
for (const role of roles) {
  personas[role] = {}
  for (const style of styles) {
    personas[role][style] = tool.personaFor(role, style)
  }
}

const payload = `const CLIENT_PERSONAS = ${JSON.stringify(personas, null, 2)}`

const source = await readFile(indexPath, 'utf8')
const begin = '/*__CLIENT_PERSONAS_BEGIN__*/'
const end = '/*__CLIENT_PERSONAS_END__*/'
const startIdx = source.indexOf(begin)
const endIdx = source.indexOf(end)
if (startIdx === -1 || endIdx === -1) {
  throw new Error('sync-client-personas: CLIENT_PERSONAS markers not found in src/client/index.js')
}
const next = source.slice(0, startIdx + begin.length) + '\n' + payload + '\n' + source.slice(endIdx)
await writeFile(indexPath, next, 'utf8')
console.log(JSON.stringify({
  wrote: 'src/client/index.js',
  roles,
  styles,
  chars: Object.values(personas).reduce(
    (sum, byStyle) => sum + Object.values(byStyle).reduce((a, s) => a + s.length, 0),
    0,
  ),
}, null, 2))
