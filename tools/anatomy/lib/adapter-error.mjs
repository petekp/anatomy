// The message an adapter's failed run leaves on stderr, without Node's crash framing: the source excerpt, the stack and
// the version line. An adapter that is not a Node script writes its own text, which is returned whole.

export function adapterMessage(stderr) {
  const text = String(stderr).trim()
  const hasStack = /^\s+at /m.test(text)
  const line = hasStack ? text.match(/^\w*Error(?: \[\w+\])?: (.*)$/m) : null
  return line ? line[1] : text
}
