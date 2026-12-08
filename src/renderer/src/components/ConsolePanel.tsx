import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Button } from './ui'

const MAX_RENDERED = 2000

/** Live game console for one instance: history on open, then streamed batches. */
export function ConsolePanel({ instanceId }: { instanceId: string }): ReactElement {
  const [lines, setLines] = useState<string[]>([])
  const [copied, setCopied] = useState(false)
  const box = useRef<HTMLPreElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    let live = true
    void window.velox.launch.console(instanceId).then((l) => live && setLines(l.slice(-MAX_RENDERED)))
    const off = window.velox.launch.onConsoleLines((d) => {
      if (live && d.instanceId === instanceId) setLines((prev) => [...prev, ...d.lines].slice(-MAX_RENDERED))
    })
    return () => { live = false; off() }
  }, [instanceId])

  useEffect(() => {
    const el = box.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines])

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(lines.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="console">
      <div className="row">
        <small className="muted">Console ({lines.length} lines{lines.length >= MAX_RENDERED ? ', showing latest' : ''})</small>
        <Button onClick={() => void copy()} disabled={lines.length === 0}>{copied ? 'Copied' : 'Copy log'}</Button>
      </div>
      <pre
        ref={box}
        tabIndex={0}
        aria-label="Game console output"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}
      >{lines.length === 0 ? 'No output yet.' : lines.join('\n')}</pre>
    </div>
  )
}
