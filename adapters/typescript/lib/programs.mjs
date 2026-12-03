// The programs a file starts: an argument list given to a child_process function, to Bun.spawn or to a host's process
// call, and the program a shell runs as $0.

/* child_process functions that take a shell command line, whose first word is the program. */
const SHELL_CALLS = new Set(['exec', 'execSync'])
export const PROCESS_CALLS = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'run'])
const SHELLS = new Set(['sh', 'bash', 'zsh'])

/** The program rules for one file. The helpers are scanFile's own. */
export function programRules({ K, checker, ctx, file, config, out, ev, unseen, literal, valueEvidence }) {
  const programs = config.systems?.programs ?? {}
  const programVariables = config.systems?.programVariables ?? {}
  /** The program an argument list starts, as in ['gh', 'pr', 'view']. */
  function programCall(argv) {
    if (!argv || argv.kind !== K.ArrayLiteralExpression || !argv.elements.length) return null
    const first = argv.elements[0]
    const found = programName(first)
    if (!found) { if (first.kind === K.Identifier) unseen('value-not-fixed', first, `program <${first.text}>`); return null }
    const shell = shellProgram(found.name, [...argv.elements])
    if (shell) return shell
    const words = [found.name.split('/').pop()]
    for (const el of [...argv.elements].slice(1, 3)) { const l = literal(el); if (l === null || l.startsWith('-')) break; words.push(l) }
    return { program: words[0], label: words.join(' '), inferred: found.inferred, evidence: found.evidence }
  }
  /* The program an expression names: a string, a variable whose type is a set of string literals, as a list of candidate
     paths is, or a variable named in programVariables. */
  function programName(node) {
    const name = literal(node)
    if (name !== null) return { name, inferred: false, evidence: [ev(node, [name, name.split('/').pop()])] }
    if (node.kind === K.Identifier) {
      const t = checker.getTypeAtLocation(node)
      const lits = (t ? checker.typeToString(t) : '').match(/^"([^"]+)"(?: \| "[^"]+")*$/)
      const named = lits ? lits[1] : programVariables[`${file}#${node.text}`]
      if (named) return { name: named, inferred: !lits, evidence: valueEvidence(node, node, [named, named.split('/').pop()]) }
    }
    return null
  }
  /* A shell running a script on a program it is passed, as in ['/bin/sh', '-c', '"$0" connect', hc]: the program is the one passed.
     els are the shell and its arguments. */
  function shellProgram(name, els) {
    if (!SHELLS.has(name.split('/').pop()) || literal(els[1]) !== '-c' || !els[3]) return null
    const script = literal(els[2])
    if (script === null || !/"?\$0"?/.test(script)) return null
    let program = literal(els[3])
    const evidence = [ev(els[0], [name, name.split('/').pop()])]
    if (program !== null) evidence.push(ev(els[3], [program, program.split('/').pop()]))
    if (program === null && els[3].kind === K.Identifier) {
      program = programVariables[`${file}#${els[3].text}`] ?? null
      if (program === null) { unseen('value-not-fixed', els[3], `program <${els[3].text}>`); return null }
      evidence.push(...valueEvidence(els[3], els[3], [program, program.split('/').pop()]))
    }
    if (program === null) return null
    const after = script.split(/"?\$0"?/)[1].trim().split(/\s+/).filter(w => /^[\w-]+$/.test(w)).slice(0, 2)
    return { program: program.split('/').pop(), label: [program.split('/').pop(), ...after].join(' '), inferred: true, evidence }
  }
  function addProgram(p) {
    if (!p) return
    const system = programs[p.program]
    const fileOp = config.systems?.filePrograms?.[p.program]
    if (system) out.calls.push({ kind: 'call', to: system, items: [p.label], inferred: p.inferred, via: 'program', evidence: p.evidence })
    else if (fileOp) out.calls.push({ kind: fileOp, to: config.systems.files, items: [p.label], inferred: p.inferred, via: 'program', evidence: p.evidence })
    else ctx.unseen.push({ kind: 'system-not-mapped', path: file, line: p.evidence[0].line, detail: p.label })
    for (const s of config.eventStreams ?? []) if (s.program === p.program && p.label.split(' ')[1] === s.subcommand) out.streams.push({ system: s.system, field: s.field, label: p.label, evidence: p.evidence })
  }
  /** A call of a function named like a child_process one, or of Bun.spawn: an argument list, or a program and its arguments.
      last is the function's name. */
  function processCall(args, last, fromChildProcess) {
    const a0 = args[0]
    if (a0 && a0.kind === K.ArrayLiteralExpression) addProgram(programCall(a0))
    else if (a0 && literal(a0) !== null && args[1] && args[1].kind === K.ArrayLiteralExpression) {
      const name = literal(a0)
      const fake = { program: name.split('/').pop(), label: [name.split('/').pop(), ...[...args[1].elements].slice(0, 2).map(literal).filter(x => x && !x.startsWith('-'))].join(' '), inferred: false, evidence: [ev(a0, [name, name.split('/').pop()])] }
      addProgram(shellProgram(name, [a0, ...args[1].elements]) ?? fake)
    } else if (a0 && literal(a0) === null && fromChildProcess) {
      // A program chosen at run time, as in execFileSync(argv[0], argv.slice(1)).
      const found = programName(a0)
      const program = found && (SHELL_CALLS.has(last) ? found.name.split(/\s+/)[0] : found.name).split('/').pop()
      if (found) addProgram({ program, label: program, inferred: found.inferred, evidence: found.evidence })
      else unseen('value-not-fixed', a0, `program <${a0.getText()}>`)
    }
  }
  return { addProgram, programCall, processCall }
}
