import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { splitArgs } from '../src/main/launch/args'
import { GameProcessManager } from '../src/main/launch/process-manager'

describe('splitArgs', () => {
  it('splits on whitespace and honours quotes', () => {
    expect(splitArgs('-Xmx2G -XX:+UseG1GC')).toEqual(['-Xmx2G', '-XX:+UseG1GC'])
    expect(splitArgs(`-Dname="a b" 'c d'`)).toEqual(['-Dname=a b', 'c d'])
    expect(splitArgs('   ')).toEqual([])
    expect(splitArgs('""')).toEqual([''])
  })
  it('rejects unclosed quotes and never interprets shell syntax', () => {
    expect(() => splitArgs('-Dx="oops')).toThrow(/Unclosed/)
    expect(splitArgs('a; rm -rf / $(x)')).toEqual(['a;', 'rm', '-rf', '/', '$(x)'])
  })
})

function fakeChild(): ChildProcess & { stdout: PassThrough; stderr: PassThrough } {
  const e = new EventEmitter() as ChildProcess & { stdout: PassThrough; stderr: PassThrough }
  e.stdout = new PassThrough()
  e.stderr = new PassThrough()
  ;(e as { pid: number }).pid = 4242
  e.kill = vi.fn(() => { setTimeout(() => e.emit('exit', null, 'SIGTERM'), 5); return true })
  return e
}
const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms))

describe('GameProcessManager', () => {
  it('captures stdout/stderr lines, handling split chunks and CRLF', async () => {
    const pm = new GameProcessManager()
    const batches: string[][] = []
    pm.onLines((_id, lines) => batches.push(lines))
    const child = fakeChild()
    pm.beginSession('i')
    pm.attach('i', child)
    child.stdout.write('hel')
    child.stdout.write('lo\r\nsecond line\npart')
    child.stderr.write('oops\n')
    child.stdout.end('ial')
    await tick()
    expect(pm.getConsole('i')).toEqual(expect.arrayContaining(['hello', 'second line', 'oops', 'partial']))
    expect(batches.flat()).toContain('hello')
    expect(pm.list()[0]).toMatchObject({ phase: 'running', pid: 4242 })
  })

  it('non-zero exit is reported as crashed; zero as exited', async () => {
    const pm = new GameProcessManager()
    const a = fakeChild(); pm.attach('a', a); a.emit('exit', 1, null)
    const b = fakeChild(); pm.attach('b', b); b.emit('exit', 0, null)
    expect(pm.list().find((s) => s.instanceId === 'a')).toMatchObject({ phase: 'crashed', exitCode: 1 })
    expect(pm.list().find((s) => s.instanceId === 'b')).toMatchObject({ phase: 'exited' })
    expect(pm.isActive('a')).toBe(false)
  })

  it('a user-requested stop is a clean exit, not a crash', async () => {
    const pm = new GameProcessManager()
    const c = fakeChild(); pm.attach('c', c)
    expect(pm.isActive('c')).toBe(true)
    expect(pm.stop('c')).toBe(true)
    await tick(50)
    expect(pm.list()[0]).toMatchObject({ phase: 'exited' })
    expect(pm.stop('c')).toBe(false)
  })

  it('bounds the console size', () => {
    const pm = new GameProcessManager()
    pm.beginSession('x')
    for (let i = 0; i < 6000; i++) pm.note('x', String(i))
    const lines = pm.getConsole('x')
    expect(lines.length).toBe(5000)
    expect(lines.at(-1)).toBe('[VeloxMC] 5999')
  })
})
