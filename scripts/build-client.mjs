#!/usr/bin/env node
/**
 * Bundle the browser half and wrap it in the DSH client-module envelope.
 *
 * The shell serves every `dsh.client` bundle as one lazy registration:
 *
 *     window.__ModuleLoader__.load({ id, factory: (require) => module.exports })
 *
 * The envelope's `require` only resolves the browser module table, so a relative
 * `require('./api.js')` would not resolve at runtime. esbuild therefore bundles
 * `src/client/index.tsx` and its relative imports into one CommonJS body,
 * keeping the baseline React modules external.
 */

import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(root, 'src', 'client', 'index.tsx')
const output = join(root, 'lib', 'client.js')

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))

const result = await build({
  entryPoints: [entry],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  // React comes from the browser module table; nothing else may be external,
  // because the envelope cannot resolve a second module.
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'],
  write: false,
  logLevel: 'warning',
  legalComments: 'none',
  // AUTOMATIC, and that is a correctness rule, not a preference.
  //
  // The classic runtime ('transform') emits `React.createElement(...)` and
  // expects a `React` binding in scope. The sources use the automatic runtime
  // (tsconfig's `"jsx": "react-jsx"`), so they never import React — the
  // browser module table has no global `React` either. The bundle therefore
  // threw `ReferenceError: React is not defined` on the first render, the slot
  // error boundary swallowed it, and the right-sidebar pane painted as an
  // empty div. That was the reported blank panel in 0.1.0 through 0.1.3.
  //
  // The automatic runtime emits `require('react/jsx-runtime')` instead, which
  // the browser module table does resolve (the shipped sidebar packages use
  // the same import), so no global is needed.
  jsx: 'automatic',
})

const bundle = result.outputFiles?.[0]?.text
if (typeof bundle !== 'string' || bundle === '') throw new Error('esbuild produced no client bundle')

/**
 * Fail the build if the bundle references `React` without binding it.
 *
 * This is the guard for the defect above: it catches the class of mistake
 * (a JSX transform that needs a global this bundle does not have) instead of
 * the one spelling of it, and it runs before the broken file can be published.
 * The automatic runtime emits `React.createElement` only when it was asked for
 * the classic one, so any bare reference here means the transform regressed.
 */
if (/\bReact\.createElement\b/.test(bundle)) {
  throw new Error(
    'build-client: the bundle calls React.createElement without a React binding '
    + '(the JSX transform must be the automatic runtime); it would throw '
    + '"React is not defined" at the first render and blank the panel',
  )
}

/**
 * The bundle is embedded VERBATIM, and that is a correctness rule, not laziness.
 *
 * esbuild prints a `\n` inside a template literal as a REAL newline, so
 * indenting body lines would inject whitespace into strings the code builds at
 * runtime. The guard below fails the build if the body was rewritten.
 */
const envelope = `window.__ModuleLoader__.load({
\tid: ${JSON.stringify(pkg.name)},
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;
${bundle}
\t\treturn module.exports;
\t}
});
`

await mkdir(dirname(output), { recursive: true })
await writeFile(output, envelope, 'utf8')

if (!envelope.includes(bundle)) {
  throw new Error('build-client: the bundle was modified while wrapping it; embed it verbatim')
}

process.stdout.write(`built ${output} (${String(envelope.length)} bytes)\n`)
