import type { ChildProcess } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { ACTIVE_PHASES, type LaunchPhase, type LaunchState } from '@shared/launch'
import { log } from '../app/logger'
import { Log4jLineParser } from './log4j-format'

const MAX_LINES = 5000
const MAX_LINE_LENGTH = 8000
const FLUSH_MS = 100
const KILL_AFTER_MS = 8000

type StateListener = (states: LaunchState[]) => void
type LinesListener = (instanceId: string, lines: string[]) => void

/** Tracks game processes: lifecycle state, live console (bounded) and graceful-then-forced stop. */
export class GameProcessManager {
  private readonly states = new Map<string, LaunchState>()
  private readonly consoles = new Map<string, string[]>()
  private readonly children = new Map<string, ChildProcess>()
  private readonly stopRequested = new Set<string>()
  private readonly pending = new Map<string, string[]>()
  private readonly stateListeners = new Set<StateListener>()
  private readonly lineListeners = new Set<LinesListener>()
  private flushTimer: NodeJS.Timeout | null = null

  /** Instance is preparing, installing, starting or running (so it must not be deleted or relaunched). */
  isActive(instanceId: string): boolean {
    const s = this.states.get(instanceId)
    return !!s && ACTIVE_PHASES.includes(s.phase)
  }

  list(): LaunchState[] {
    return [...this.states.values()]
  }

  getConsole(instanceId: string): string[] {
    return [...(this.consoles.get(instanceId) ?? [])]
  }

  onState(l: StateListener): () => void {
    this.stateListeners.add(l)
    return () => this.stateListeners.delete(l)
  }

  onLines(l: LinesListener): () => void {
    this.lineListeners.add(l)
    return () => this.lineListeners.delete(l)
  }

  setPhase(instanceId: string, phase: LaunchPhase, message: string | null = null, extra: Partial<Pick<LaunchState, 'pid' | 'exitCode'>> = {}): void {
    this.states.set(instanceId, { instanceId, phase, message, pid: extra.pid ?? null, exitCode: extra.exitCode ?? null })
    this.emitState()
  }

  /** Starts a fresh console for a new launch attempt. */
  beginSession(instanceId: string): void {
    this.consoles.set(instanceId, [])
    this.stopRequested.delete(instanceId)
  }

  /** Launcher-originated console line (clearly marked so it is never confused with game output). */
  note(instanceId: string, text: string): void {
    this.pushLine(instanceId, `[VeloxMC] ${text}`)
  }

  attach(instanceId: string, child: ChildProcess): void {
    this.children.set(instanceId, child)
    this.setPhase(instanceId, 'running', null, { pid: child.pid ?? null })
    this.pipe(instanceId, child.stdout)
    this.pipe(instanceId, child.stderr)

    child.once('error', (error) => {
      this.children.delete(instanceId)
      log.error('game.process_error', { instanceId, error: String(error) })
      this.note(instanceId, `Process error: ${error.message}`)
      this.setPhase(instanceId, 'failed', `The game process could not be run: ${error.message}`)
    })
    child.once('exit', (code, signal) => {
      this.children.delete(instanceId)
      const requested = this.stopRequested.delete(instanceId)
      const clean = code === 0 || requested
      this.note(instanceId, signal ? `Game stopped (${signal})` : `Game exited with code ${code}`)
      log.info('game.exited', { instanceId, code, signal, requested })
      this.setPhase(
        instanceId,
        clean ? 'exited' : 'crashed',
        clean ? null : `Minecraft exited unexpectedly (code ${code ?? signal}). Check the console for details.`,
        { exitCode: code }
      )
    })
  }

  /** Politely terminate; force-kill if it has not exited shortly after. */
  stop(instanceId: string): boolean {
    const child = this.children.get(instanceId)
    if (!child) return false
    this.stopRequested.add(instanceId)
    const state = this.states.get(instanceId)
    this.setPhase(instanceId, 'stopping', null, { pid: state?.pid ?? null })
    child.kill()
    const timer = setTimeout(() => {
      if (this.children.get(instanceId) === child) child.kill('SIGKILL')
    }, KILL_AFTER_MS)
    timer.unref?.()
    child.once('exit', () => clearTimeout(timer))
    return true
  }

  stopAll(): void {
    for (const id of [...this.children.keys()]) this.stop(id)
  }

  // ---------------------------------------------------------------------------------------------

  private pipe(instanceId: string, stream: NodeJS.ReadableStream | null): void {
    if (!stream) return
    const decoder = new StringDecoder('utf8')
    const parser = new Log4jLineParser()
    const push = (line: string): void => {
      for (const out of parser.feed(line)) this.pushLine(instanceId, out)
    }
    let carry = ''
    const feed = (text: string): void => {
      carry += text
      const parts = carry.split(/\r?\n/)
      carry = parts.pop() ?? ''
      for (const line of parts) push(line)
    }
    stream.on('data', (chunk: Buffer) => feed(decoder.write(chunk)))
    stream.on('end', () => {
      feed(decoder.end())
      if (carry) push(carry)
      carry = ''
      for (const out of parser.flush()) this.pushLine(instanceId, out)
    })
  }

  private pushLine(instanceId: string, raw: string): void {
    const line = raw.length > MAX_LINE_LENGTH ? `${raw.slice(0, MAX_LINE_LENGTH)}… [truncated]` : raw
    let buf = this.consoles.get(instanceId)
    if (!buf) this.consoles.set(instanceId, (buf = []))
    buf.push(line)
    if (buf.length > MAX_LINES) buf.splice(0, buf.length - MAX_LINES)
    const pend = this.pending.get(instanceId)
    if (pend) pend.push(line)
    else this.pending.set(instanceId, [line])
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flushLines(), FLUSH_MS)
      this.flushTimer.unref?.()
    }
  }

  private flushLines(): void {
    this.flushTimer = null
    for (const [id, lines] of this.pending) for (const l of this.lineListeners) l(id, lines)
    this.pending.clear()
  }

  private emitState(): void {
    const list = this.list()
    for (const l of this.stateListeners) l(list)
  }
}
