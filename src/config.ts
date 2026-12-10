/**
 * Plugin configuration.
 *
 * Schemastery is the loader-facing schema: DSH resolves a row's `config`
 * through it before `apply` runs, so every tunable value has a declared
 * default and an out-of-range value fails loudly at mount time.
 */

import Schema from '@deepseek-ai/schemastery'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEFAULT_DIR_NAME } from './types.js'

/** Effective plugin configuration after schema resolution. */
export interface MindMapConfig {
  /**
   * Directory holding one subdirectory per workspace, each with one JSON file
   * per map.
   *
   * Empty means "follow the DSH home": `$DSH_HOME/mind-maps`, falling back to
   * `~/.dsh/mind-maps`. Following the harness home keeps an isolated profile's
   * maps inside that profile instead of in the user's real installation.
   */
  mapsDir: string
  /** Hard limit on stored maps across every workspace. */
  maxMaps: number
}

/** The schema DSH resolves a `skillre-mind-map` row's config through. */
export const Config: Schema<MindMapConfig> = Schema.object({
  mapsDir: Schema.string().default(''),
  maxMaps: Schema.number().min(1).max(5000).step(1).default(500),
})

/** Resolve raw row config, keeping the declared defaults authoritative. */
export function resolveConfig(raw: Partial<MindMapConfig> | undefined): MindMapConfig {
  const max = typeof raw?.maxMaps === 'number' && Number.isFinite(raw.maxMaps) && raw.maxMaps >= 1
    ? Math.min(Math.floor(raw.maxMaps), 5000)
    : 500
  return {
    mapsDir: typeof raw?.mapsDir === 'string' ? raw.mapsDir : '',
    maxMaps: max,
  }
}

/**
 * Resolve the maps directory.
 *
 * @param configured - the raw config value; empty follows the DSH home.
 * @param env - environment to read `DSH_HOME` from.
 * @param home - the user's home directory.
 * @returns an absolute path.
 */
export function resolveMapsDir(
  configured: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  home: string = homedir(),
): string {
  const value = configured.trim()
  if (value === '~') return home
  if (value.startsWith('~/')) return join(home, value.slice(2))
  if (value !== '' && resolve(value) === value) return value
  const dshHome = env.DSH_HOME !== undefined && env.DSH_HOME !== '' ? env.DSH_HOME : join(home, '.dsh')
  return resolve(dshHome, value === '' ? DEFAULT_DIR_NAME : value)
}
