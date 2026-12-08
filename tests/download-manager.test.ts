import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DownloadManager } from '../src/main/downloads/download-manager'
import { createUrlPolicy } from '../src/main/downloads/url-policy'

const BODY = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251))
const sha1 = createHash('sha1').update(BODY).digest('hex')

let server: Server
let base: string
let failFirst = 0 // respond 503 this many times
let slow = false // trickle the body so pause/cancel can interleave
let cutOnce = false // drop the connection halfway once
let hits: { range: string | undefined; path: string }[] = []

function handler(req: IncomingMessage, res: ServerResponse): void {
  hits.push({ range: req.headers.range, path: req.url ?? '' })
  if (req.url === '/redirect') { res.writeHead(302, { location: 'http://evil.invalid/x' }).end(); return }
  if (req.url === '/missing') { res.writeHead(404).end(); return }
  if (failFirst > 0) { failFirst--; res.writeHead(503).end(); return }
  let start = 0
  const m = /bytes=(\d+)-/.exec(req.headers.range ?? '')
  if (m) start = Number(m[1])
  const body = BODY.subarray(start)
  if (start > 0) res.writeHead(206, { 'content-range': `bytes ${start}-${BODY.length - 1}/${BODY.length}`, 'content-length': body.length })
  else res.writeHead(200, { 'content-length': body.length })
  if (cutOnce && start === 0) {
    cutOnce = false
    res.write(body.subarray(0, 80_000))
    setTimeout(() => res.destroy(), 20)
    return
  }
  if (slow) {
    let i = 0
    const timer = setInterval(() => {
      if (res.destroyed) return clearInterval(timer)
      if (i >= body.length) { clearInterval(timer); res.end(); return }
      res.write(body.subarray(i, i + 10_000)); i += 10_000
    }, 25)
    res.on('close', () => clearInterval(timer))
    return
  }
  res.end(body)
}

beforeAll(async () => {
  server = createServer(handler)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise<void>((r) => server.close(() => r())))

let root: string
let mgr: DownloadManager
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'velox-dl-'))
  failFirst = 0; slow = false; cutOnce = false; hits = []
  mgr = new DownloadManager({
    allowedRoot: root,
    concurrency: 2,
    // Test policy: plain http to the local test server only.
    urlPolicy: (u) => u.protocol === 'http:' && u.hostname === '127.0.0.1',
    retryDelayMs: 5
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const req = (name: string, extra: object = {}) => ({ url: `${base}/file`, destination: join(root, name), label: name, ...extra })

describe('DownloadManager', () => {
  it('downloads, verifies the hash and renames atomically', async () => {
    const { done } = mgr.enqueue(req('a.bin', { hash: { algorithm: 'sha1', hex: sha1 } }))
    await done
    expect(readFileSync(join(root, 'a.bin')).equals(BODY)).toBe(true)
    expect(existsSync(join(root, 'a.bin.part'))).toBe(false)
    expect(mgr.list()[0]).toMatchObject({ status: 'completed', receivedBytes: BODY.length, totalBytes: BODY.length })
  })

  it('fails and deletes the file on checksum mismatch', async () => {
    const { done } = mgr.enqueue(req('bad.bin', { hash: { algorithm: 'sha1', hex: '0'.repeat(40) } }))
    await expect(done).rejects.toThrow(/Integrity check failed/)
    expect(existsSync(join(root, 'bad.bin'))).toBe(false)
    expect(existsSync(join(root, 'bad.bin.part'))).toBe(false)
    expect(mgr.list()[0]?.status).toBe('failed')
  })

  it('does not download again when a verified file already exists', async () => {
    writeFileSync(join(root, 'have.bin'), BODY)
    const { done } = mgr.enqueue(req('have.bin', { hash: { algorithm: 'sha1', hex: sha1 } }))
    await done
    expect(hits.length).toBe(0)
    expect(mgr.list()[0]).toMatchObject({ status: 'completed', skipped: true })
  })

  it('re-downloads when the existing file is corrupt', async () => {
    writeFileSync(join(root, 'old.bin'), 'corrupt')
    await mgr.enqueue(req('old.bin', { hash: { algorithm: 'sha1', hex: sha1 } })).done
    expect(readFileSync(join(root, 'old.bin')).equals(BODY)).toBe(true)
  })

  it('dedupes the same destination and rejects a conflicting URL', async () => {
    slow = true
    const a = mgr.enqueue(req('d.bin'))
    const b = mgr.enqueue(req('d.bin'))
    expect(b.id).toBe(a.id)
    expect(() => mgr.enqueue({ ...req('d.bin'), url: `${base}/other` })).toThrow(/different download/)
    mgr.cancel(a.id)
    await expect(a.done).rejects.toThrow(/cancelled/)
  })

  it('retries transient 5xx automatically', async () => {
    failFirst = 2
    await mgr.enqueue(req('r.bin')).done
    expect(hits.length).toBe(3)
  })

  it('does not retry 404', async () => {
    const { done } = mgr.enqueue({ ...req('x.bin'), url: `${base}/missing` })
    await expect(done).rejects.toThrow(/HTTP 404/)
    expect(hits.length).toBe(1)
  })

  it('resumes a dropped connection with a Range request', async () => {
    cutOnce = true
    await mgr.enqueue(req('cut.bin', { hash: { algorithm: 'sha1', hex: sha1 } })).done
    expect(hits.some((h) => h.range?.startsWith('bytes='))).toBe(true)
    expect(readFileSync(join(root, 'cut.bin')).equals(BODY)).toBe(true)
  })

  it('pauses keeping the partial file, then resumes to completion', async () => {
    slow = true
    const { id, done } = mgr.enqueue(req('p.bin', { hash: { algorithm: 'sha1', hex: sha1 } }))
    await new Promise((r) => setTimeout(r, 150))
    expect(mgr.pause(id)).toBe(true)
    await new Promise((r) => setTimeout(r, 100))
    expect(mgr.list()[0]?.status).toBe('paused')
    const partial = statSync(join(root, 'p.bin.part')).size
    expect(partial).toBeGreaterThan(0)
    slow = false
    expect(mgr.resume(id)).toBe(true)
    await done
    expect(hits.at(-1)?.range).toBe(`bytes=${partial}-`)
    expect(readFileSync(join(root, 'p.bin')).equals(BODY)).toBe(true)
  })

  it('cancel removes partial data; retry restarts from scratch', async () => {
    slow = true
    const { id, done } = mgr.enqueue(req('c.bin'))
    await new Promise((r) => setTimeout(r, 100))
    mgr.cancel(id)
    await expect(done).rejects.toThrow(/cancelled/)
    expect(existsSync(join(root, 'c.bin.part'))).toBe(false)
    slow = false
    expect(mgr.retry(id)).toBe(true)
    await new Promise((r) => setTimeout(r, 200))
    expect(mgr.list()[0]?.status).toBe('completed')
  })

  it('cancel in the same tick as enqueue never starts the transfer', async () => {
    slow = true
    const { id, done } = mgr.enqueue(req('early.bin'))
    expect(mgr.cancel(id)).toBe(true)
    await expect(done).rejects.toThrow(/cancelled/)
    await new Promise((r) => setTimeout(r, 150))
    expect(hits.length).toBe(0)
    expect(existsSync(join(root, 'early.bin.part'))).toBe(false)
    expect(mgr.list()[0]?.status).toBe('cancelled')
  })

  it('pause in the same tick as enqueue holds the task, and resume then completes it', async () => {
    const { id, done } = mgr.enqueue(req('earlyp.bin'))
    expect(mgr.pause(id)).toBe(true)
    await new Promise((r) => setTimeout(r, 150))
    expect(mgr.list()[0]?.status).toBe('paused')
    expect(hits.length).toBe(0)
    expect(mgr.resume(id)).toBe(true)
    await done
    expect(readFileSync(join(root, 'earlyp.bin')).equals(BODY)).toBe(true)
  })

  it('respects the concurrency limit', async () => {
    slow = true
    const ids = ['1', '2', '3', '4'].map((n) => mgr.enqueue(req(`q${n}.bin`)).id)
    await new Promise((r) => setTimeout(r, 100))
    const statuses = mgr.list().map((s) => s.status)
    expect(statuses.filter((s) => s === 'downloading').length).toBe(2)
    expect(statuses.filter((s) => s === 'queued').length).toBe(2)
    ids.forEach((id) => mgr.cancel(id))
  })

  it('rejects destinations outside the allowed root', () => {
    expect(() => mgr.enqueue({ ...req('x'), destination: join(root, '..', 'escape.bin') })).toThrow(/escapes/)
  })

  it('blocks redirects to hosts outside the policy before contacting them', async () => {
    const { done } = mgr.enqueue({ ...req('red.bin'), url: `${base}/redirect` })
    await expect(done).rejects.toThrow(/URL policy/)
    expect(hits.length).toBe(1)
  })

  it('reports progress via onChange', async () => {
    const seen = new Set<string>()
    mgr.onChange((list) => list.forEach((d) => seen.add(d.status)))
    await mgr.enqueue(req('o.bin', { hash: { algorithm: 'sha1', hex: sha1 } })).done
    expect(seen).toContain('downloading')
    expect(seen).toContain('completed')
  })
})

describe('createUrlPolicy', () => {
  const p = createUrlPolicy()
  it('allows allowlisted https hosts and subdomains only', () => {
    expect(p(new URL('https://piston-data.mojang.com/x'))).toBe(true)
    expect(p(new URL('https://cdn.modrinth.com/data/x'))).toBe(true)
    expect(p(new URL('http://piston-data.mojang.com/x'))).toBe(false)
    expect(p(new URL('https://evil.com/x'))).toBe(false)
    expect(p(new URL('https://piston-data.mojang.com.evil.com/x'))).toBe(false)
    expect(p(new URL('https://u:p@cdn.modrinth.com/x'))).toBe(false)
  })
})
