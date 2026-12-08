const OPEN = '<log4j:Event'
const CLOSE = '</log4j:Event>'
const MAX_EVENT_LINES = 400

function attr(tag: string, name: string): string {
  const start = tag.indexOf(`${name}="`)
  if (start < 0) return ''
  const from = start + name.length + 2
  return tag.slice(from, tag.indexOf('"', from))
}

/** Text of the first <tag><![CDATA[ ... ]]></tag> block, with CDATA-splitting escapes undone. */
function cdata(xml: string, tag: string): string | null {
  const open = `<log4j:${tag}><![CDATA[`
  const close = `]]></log4j:${tag}>`
  const a = xml.indexOf(open)
  if (a < 0) return null
  const b = xml.indexOf(close, a)
  if (b < 0) return null
  return xml.slice(a + open.length, b).split(']]]]><![CDATA[>').join(']]>')
}

function two(n: number): string {
  return String(n).padStart(2, '0')
}

function formatEvent(xml: string): string[] {
  const head = xml.slice(0, xml.indexOf('>') + 1)
  const ts = Number(attr(head, 'timestamp'))
  const d = Number.isFinite(ts) && ts > 0 ? new Date(ts) : null
  const time = d ? `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` : '--:--:--'
  const message = cdata(xml, 'Message') ?? ''
  const logger = attr(head, 'logger').split('.').pop() ?? ''
  const lines = `[${time}] [${attr(head, 'thread')}/${attr(head, 'level')}] ${logger ? `(${logger}) ` : ''}${message}`.split('\n')
  const trace = cdata(xml, 'Throwable')
  if (trace) lines.push(...trace.split('\n').map((l) => l.trimEnd()).filter(Boolean))
  return lines
}

/**
 * Mojang's default client logging config writes every entry as multi-line log4j XML to stdout.
 * This turns complete events into readable lines and passes everything else (plain text, stderr,
 * crash output) through unchanged. Nothing is dropped: malformed or oversized events are emitted raw.
 */
export class Log4jLineParser {
  private buffer: string[] | null = null

  feed(line: string): string[] {
    if (this.buffer === null) {
      if (!line.includes(OPEN)) return [line]
      this.buffer = []
    }
    this.buffer.push(line)
    if (line.includes(CLOSE)) {
      const xml = this.buffer.join('\n')
      this.buffer = null
      try {
        return formatEvent(xml)
      } catch {
        return xml.split('\n')
      }
    }
    if (this.buffer.length > MAX_EVENT_LINES) return this.flush()
    return []
  }

  /** Emit any half-received event as-is (called when the stream ends). */
  flush(): string[] {
    const rest = this.buffer ?? []
    this.buffer = null
    return rest
  }
}
