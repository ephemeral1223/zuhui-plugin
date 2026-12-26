#!/usr/bin/env node
/**
 * Registry / display-metadata checks.
 *
 * Two published surfaces are validated here:
 *   1. market/index.json  — the Discover index (format 1) shipped with the repo.
 *   2. locale/{en,zh}.json + manifest "icon" — what the plugin manager page shows.
 *
 * Every failure prints the JSON pointer of the offending value, so a bad index is
 * diagnosable without opening the schema.
 */
import { readFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { verifyCandidate, verifyPublished } from './release-checks.mjs'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const skipped = []

function fail(where, reason) {
  failures.push(where + ': ' + reason)
}

function readJson(rel) {
  const abs = join(packageRoot, rel)
  if (!existsSync(abs)) {
    fail(rel, 'file is missing')
    return null
  }
  try {
    return JSON.parse(readFileSync(abs, 'utf8'))
  } catch (err) {
    fail(rel, 'invalid JSON: ' + (err instanceof Error ? err.message : String(err)))
    return null
  }
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const COMMIT = /^[0-9a-f]{40}$/

/** LocalizedText: an object of BCP-47 keys that must include a non-empty English value. */
function checkLocalizedText(where, value, { allowExtra = true } = {}) {
  if (value === undefined) return
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(where, 'must be an object of language tags to strings')
    return
  }
  for (const [lang, text] of Object.entries(value)) {
    if (!isNonEmptyString(text)) fail(where + '.' + lang, 'must be a non-empty string')
    if (!/^[a-z]{2}(?:-[A-Za-z0-9]+)*$/.test(lang)) fail(where + '.' + lang, 'is not a language tag')
  }
  if (!isNonEmptyString(value.en)) fail(where + '.en', 'is required (English is the discovery entry)')
}

/** A package-relative asset path that stays inside the package root. */
function checkAssetPath(where, rel, { extensions, maxBytes }) {
  if (typeof rel !== 'string' || rel.length === 0) {
    fail(where, 'must be a non-empty string')
    return
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) {
    fail(where, 'must be relative to the package root, not a URL: ' + rel)
    return
  }
  if (rel.startsWith('./')) rel = rel.slice(2)
  if (rel.startsWith('/') || rel.includes('\\') || rel.includes('//')) {
    fail(where, 'must use forward slashes and no leading slash: ' + rel)
    return
  }
  const segments = rel.split('/')
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    fail(where, 'has an empty, "." or ".." segment: ' + rel)
    return
  }
  if (extensions) {
    const lower = rel.toLowerCase()
    if (!extensions.some((ext) => lower.endsWith(ext))) {
      fail(where, 'must end with ' + extensions.join(' / ') + ': ' + rel)
      return
    }
  }
  const abs = resolve(packageRoot, rel)
  if (!abs.startsWith(packageRoot + sep)) {
    fail(where, 'resolves outside the package root: ' + rel)
    return
  }
  if (!existsSync(abs)) {
    fail(where, 'file is missing: ' + rel)
    return
  }
  const size = statSync(abs).size
  if (maxBytes && size > maxBytes) fail(where, 'is ' + size + ' bytes, limit ' + maxBytes + ': ' + rel)
}

const manifest = readJson('package.json') ?? {}

const repo = manifest.repository?.url?.match(/^git\+https:\/\/github\.com\/([a-z\d-]+)\/([a-z\d._-]+)\.git$/i)
if (!repo) fail('package.json#repository.url', 'expected a GitHub repository URL')
const homepage = repo && 'https://github.com/' + repo[1] + '/' + repo[2]
if (manifest.homepage !== homepage + '#readme') fail('package.json#homepage', 'must match repository')
if (manifest.bugs?.url !== homepage + '/issues') fail('package.json#bugs.url', 'must match repository')
for (const rel of ['package.json', 'market/index.json', 'README.md', 'README.en.md', 'LICENSE', 'PUBLISHING.md', 'CONTRIBUTING.md', 'CONFIGURATION.md', 'SECURITY.md', 'CHANGELOG.md']) {
  if (!existsSync(join(packageRoot, rel))) { fail(rel, 'missing'); continue }
  if (/\bYOUR_[A-Z_]+\b/i.test(readFileSync(join(packageRoot, rel), 'utf8'))) fail(rel, 'replace release placeholders')
}

// ---- manifest display metadata -------------------------------------------------
if (manifest.icon !== undefined) {
  checkAssetPath('package.json#icon', manifest.icon, { extensions: ['.svg', '.png', '.jpg', '.jpeg', '.webp'], maxBytes: 256 * 1024 })
  const files = Array.isArray(manifest.files) ? manifest.files : []
  const iconPath = String(manifest.icon).replace(/^\.\//, '')
  if (!files.some((entry) => entry === iconPath || entry === 'icons' || entry === 'icons/')) {
    fail('package.json#files', 'must include the declared icon (' + iconPath + ')')
  }
}
{
  const exportsMap = manifest.exports ?? {}
  if (exportsMap['./locale/*.json'] === undefined) fail('package.json#exports', 'must export "./locale/*.json" so locale metadata resolves')
  if (exportsMap['./package.json'] === undefined) fail('package.json#exports', 'must export "./package.json" for manifest fallbacks')
  const files = Array.isArray(manifest.files) ? manifest.files : []
  if (!files.some((entry) => entry === 'locale' || entry === 'locale/*.json')) fail('package.json#files', 'must ship locale/')
}

// ---- locale files -------------------------------------------------------------
const LOCALE_FILES = ['locale/en.json', 'locale/zh.json']
const localeMeta = {}
for (const rel of LOCALE_FILES) {
  const data = readJson(rel)
  if (!data) continue
  const meta = data.meta
  if (typeof meta !== 'object' || meta === null) {
    fail(rel + '#meta', 'must be an object')
    continue
  }
  localeMeta[rel] = meta
  for (const key of ['title', 'description']) {
    if (meta[key] !== undefined && !isNonEmptyString(meta[key])) fail(rel + '#meta.' + key, 'must be a non-empty string')
  }
  if (meta.detail !== undefined) {
    checkAssetPath(rel + '#meta.detail', meta.detail, { extensions: ['.md', '.markdown'] })
  }
}
if (localeMeta['locale/en.json'] && !isNonEmptyString(localeMeta['locale/en.json'].title)) {
  fail('locale/en.json#meta.title', 'is required')
}
if (localeMeta['locale/en.json'] && !isNonEmptyString(localeMeta['locale/en.json'].description)) {
  fail('locale/en.json#meta.description', 'is required')
}
// English copy is sentence case: a capitalized second word that is not a proper noun is a smell.
{
  const en = localeMeta['locale/en.json']
  if (en) {
    for (const key of ['title', 'description']) {
      const text = typeof en[key] === 'string' ? en[key] : ''
      if (/^[A-Z][a-z]+ [A-Z][a-z]+/.test(text)) {
        skipped.push('locale/en.json#meta.' + key + ': sentence-case reminder, verify capitalization by eye -> ' + text)
      }
    }
  }
}

// ---- market/index.json --------------------------------------------------------
const index = readJson('market/index.json')
if (index) {
  if (index.format !== 1) fail('market/index.json#format', 'must be 1')
  checkLocalizedText('market/index.json#title', index.title)
  if (!Array.isArray(index.plugins) || index.plugins.length === 0) {
    fail('market/index.json#plugins', 'must be a non-empty array')
  } else {
    const seen = new Set()
    index.plugins.forEach((plugin, pluginIndex) => {
      const at = 'market/index.json#plugins[' + pluginIndex + ']'
      if (!isNonEmptyString(plugin?.name)) {
        fail(at + '.name', 'is required')
        return
      }
      if (seen.has(plugin.name)) fail(at + '.name', 'duplicate plugin name: ' + plugin.name)
      seen.add(plugin.name)
      checkLocalizedText(at + '.title', plugin.title)
      checkLocalizedText(at + '.description', plugin.description)
      if (plugin.icon !== undefined && !/^data:/i.test(String(plugin.icon))) {
        if (/^https:/i.test(String(plugin.icon))) {
          // absolute icons must be https
        } else {
          // A relative index icon resolves against the index URL, which lives in market/.
          checkAssetPath(at + '.icon', 'market/' + String(plugin.icon).replace(/^\.\//, ''), { extensions: ['.svg', '.png', '.jpg', '.jpeg', '.webp'], maxBytes: 256 * 1024 })
        }
      }
      if (plugin.homepage !== undefined && !/^https:\/\//i.test(String(plugin.homepage))) fail(at + '.homepage', 'must be an https URL')
      if (plugin.repository !== undefined) {
        if (!isNonEmptyString(plugin.repository?.url)) fail(at + '.repository.url', 'is required')
        else if (!/^(https:\/\/|git\+https:\/\/)/i.test(plugin.repository.url)) fail(at + '.repository.url', 'must be an https git URL')
      }
      if (!Array.isArray(plugin.versions) || plugin.versions.length === 0) {
        fail(at + '.versions', 'must be a non-empty array')
        return
      }
      const versions = new Set()
      plugin.versions.forEach((entry, versionIndex) => {
        const vat = at + '.versions[' + versionIndex + ']'
        if (!isNonEmptyString(entry?.version) || !SEMVER.test(entry.version)) {
          fail(vat + '.version', 'must be an exact SemVer: ' + String(entry?.version))
        } else if (versions.has(entry.version)) {
          fail(vat + '.version', 'duplicate version: ' + entry.version)
        } else {
          versions.add(entry.version)
        }
        if (!Number.isInteger(entry?.publishTimestamp) || entry.publishTimestamp <= 0) {
          fail(vat + '.publishTimestamp', 'must be Unix seconds')
        }
        const source = entry?.source
        if (typeof source !== 'object' || source === null) {
          fail(vat + '.source', 'is required')
        } else if (source.type === 'npm') {
          if (source.registry !== undefined && !/^https:\/\//i.test(String(source.registry))) fail(vat + '.source.registry', 'must be an https URL')
        } else if (source.type === 'git') {
          if (!isNonEmptyString(source.url) || !/^(https:\/\/|git\+https:\/\/)/i.test(source.url)) fail(vat + '.source.url', 'must be an https git URL')
          if (!isNonEmptyString(source.commit) || !COMMIT.test(source.commit)) fail(vat + '.source.commit', 'must be a 40-character lowercase commit hash')
          if (source.path !== undefined && !/^\/[^/]/.test(String(source.path))) fail(vat + '.source.path', 'must start with "/": ' + String(source.path))
        } else {
          fail(vat + '.source.type', 'must be "npm" or "git"')
        }
        if (entry?.engines?.dsh !== undefined && !isNonEmptyString(entry.engines.dsh)) fail(vat + '.engines.dsh', 'must be a non-empty SemVer range')
      })
      // Cross-check the manifest so index and package never drift.
      if (plugin.name === manifest.name) {
        try {
          verifyCandidate(manifest, plugin.versions)
        } catch (error) {
          fail(at + '.versions', error.message)
        }
        if (plugin.author !== repo?.[1]) fail(at + '.author', 'must match repository owner')
        if (plugin.homepage !== homepage || plugin.repository?.url !== homepage + '.git') {
          fail(at, 'homepage and repository must match package.json')
        }
      }
    })
    if (manifest.name && !seen.has(manifest.name)) {
      fail('market/index.json#plugins', 'must contain an entry for ' + String(manifest.name))
    }
  }
}

// Local checks stay offline. CI and maintainers can verify real publication records.
if (process.argv.includes('--registry') && failures.length === 0) {
  try {
    const response = await fetch('https://registry.npmjs.org/' + encodeURIComponent(manifest.name), {
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    })
    if (!response.ok) throw Error('npm registry returned HTTP ' + response.status)
    const metadata = await response.json()
    const plugin = index.plugins.find(row => row.name === manifest.name)
    verifyPublished(manifest.name, plugin.versions, metadata)
    console.log('Verified npm latest and publication records for ' + manifest.name + '@' + metadata['dist-tags'].latest)
  } catch (error) {
    fail('npm registry', error.message)
  }
}

// ---- report -------------------------------------------------------------------
if (failures.length === 0) {
  console.log(JSON.stringify({ script: 'verify-index', allPass: true, failures: [], skipped }, null, 2))
} else {
  for (const failure of failures) console.error('  x ' + failure)
  console.log(JSON.stringify({ script: 'verify-index', allPass: false, failures, skipped }, null, 2))
  process.exitCode = 1
}
