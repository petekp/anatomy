// The files in a config's scope. docs/adapter.md says what include, exclude and generated mean.

/* An include entry names a file, which matches only itself, or a folder, which matches every path under it. An exclude
   pattern matches when "/" plus the path contains it, so "/dist/" also matches a dist folder at the root. */
export function inScope(config, path) {
  return config.include.some(p => path === p || path.startsWith(p.endsWith('/') ? p : p + '/')) && !(config.exclude ?? []).some(p => ('/' + path).includes(p)) &&
    !(config.generated ?? []).includes(path)
}
