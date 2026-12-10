# AGENTS.md — dsh-plugin-mind-map

## Identity

- npm: `@skillre/dsh-plugin-mind-map`
- GitHub: `skillre/dsh-plugin-mind-map`
- Row ID: `skillre-mind-map`

## Building this plugin

Use the official **`dsh-doc`** skill and live **`cordis_inspect_*`** tools for
every DSH API fact — Service signatures, Event modes, Slot names, tool
registration, theme tokens, manifest fields. Never take an API from another
plugin, from memory, or from an older README.

## Release

Push to `main`. `release.yml` bumps the patch version, runs `npm run check`,
waits for one approval on the `npm-publish` environment, publishes with npm
Trusted Publishing, then tags.

A breaking change needs a human to raise the major version before pushing —
automation only moves the patch digit.

## Rules

- No `file:` / `link:` / `workspace:` dependency specs. They hide API drift
  between the plugin's own `node_modules` and the host's.
- Never test-install into the user's own DSH profile. Use a throwaway `DSH_HOME`.
- `package.json#files` must cover `lib/`, `cordis.patch.yml`, `locale/*.json` and
  `icon.svg`, or the package will not load after install.
- Do not edit the DSH installation or shipped presets.

## Local checks

```sh
npm install
npm run check      # typecheck + test + pack
```
