import { describe, expect, it } from 'vitest'
import { Log4jLineParser } from '../src/main/launch/log4j-format'

const feedAll = (lines: string[]): string[] => {
  const p = new Log4jLineParser()
  return [...lines.flatMap((l) => p.feed(l)), ...p.flush()]
}

const ev = (msg: string, extra = ''): string[] => [
  '  <log4j:Event logger="net.minecraft.client.Minecraft" timestamp="1796763167640" level="INFO" thread="Render thread">',
  `    <log4j:Message><![CDATA[${msg}]]></log4j:Message>`,
  ...(extra ? [extra] : []),
  '  </log4j:Event>'
]

describe('Log4jLineParser', () => {
  it('turns an event into one readable line', () => {
    const out = feedAll(ev('Setting user: Steve'))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatch(/^\[\d\d:\d\d:\d\d\] \[Render thread\/INFO\] \(Minecraft\) Setting user: Steve$/)
  })

  it('passes plain lines through untouched, in order', () => {
    expect(feedAll(['hello', ...ev('x'), 'world'])).toEqual([expect.stringContaining('hello') && 'hello', expect.stringContaining('x'), 'world'])
  })

  it('keeps multi-line messages and stack traces, and unescapes split CDATA terminators', () => {
    const lines = [
      '<log4j:Event logger="a.B" timestamp="1796763167640" level="ERROR" thread="main">',
      '<log4j:Message><![CDATA[first]]]]><![CDATA[> still first',
      'second line]]></log4j:Message>',
      '<log4j:Throwable><![CDATA[java.lang.Exception: boom',
      '\tat a.B.c(B.java:1)]]></log4j:Throwable>',
      '</log4j:Event>'
    ]
    const out = feedAll(lines)
    expect(out[0]).toContain('first]]> still first')
    expect(out).toContain('second line')
    expect(out).toContain('java.lang.Exception: boom')
    expect(out.some((l) => l.includes('at a.B.c(B.java:1)'))).toBe(true)
  })

  it('never drops an incomplete event when the stream ends', () => {
    const half = ev('cut off').slice(0, 2)
    expect(feedAll(half)).toEqual(half)
  })

  it('emits an oversized or malformed event raw instead of swallowing output', () => {
    const lines = ['<log4j:Event garbage', ...Array.from({ length: 450 }, (_, i) => `line ${i}`)]
    const out = feedAll(lines)
    expect(out).toHaveLength(lines.length)
    expect(out[0]).toBe('<log4j:Event garbage')
  })
})
