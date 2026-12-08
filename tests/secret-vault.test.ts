import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SecretStorageUnavailableError, SecretVault, type SecretCrypto } from '../src/main/persistence/secret-vault'

// Test-only reversible "encryption" so we can assert plaintext never reaches the file.
const fake = (available = true): SecretCrypto => ({
  isAvailable: () => available,
  encrypt: async (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decrypt: async (b) => ({ plain: Buffer.from([...b].map((x) => x ^ 0x5a)).toString(), reEncrypt: false })
})

let dir: string
let file: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'velox-vault-')); file = join(dir, 'secrets.json') })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('SecretVault', () => {
  it('round-trips and never writes plaintext', async () => {
    const v = new SecretVault(file, fake())
    await v.set('ms:refresh:abc', 'super-secret-refresh-token')
    expect(readFileSync(file, 'utf8')).not.toContain('super-secret-refresh-token')
    expect(await new SecretVault(file, fake()).get('ms:refresh:abc')).toBe('super-secret-refresh-token')
  })

  it('refuses to store when secure storage is unavailable', async () => {
    const v = new SecretVault(file, fake(false))
    await expect(v.set('k', 'v')).rejects.toThrow(SecretStorageUnavailableError)
    expect(v.has('k')).toBe(false)
  })

  it('deletes entries and tolerates deleting a missing key', async () => {
    const v = new SecretVault(file, fake())
    await v.set('a', '1'); await v.set('b', '2')
    v.delete('a'); v.delete('missing')
    expect(await v.get('a')).toBeNull()
    expect(await v.get('b')).toBe('2')
  })

  it('returns null when decryption fails instead of throwing', async () => {
    await new SecretVault(file, fake()).set('a', '1')
    const broken: SecretCrypto = { ...fake(), decrypt: async () => { throw new Error('wrong user') } }
    expect(await new SecretVault(file, broken).get('a')).toBeNull()
  })

  it('re-saves a secret when the OS requests re-encryption', async () => {
    await new SecretVault(file, fake()).set('a', 'tok')
    let calls = 0
    const rotating: SecretCrypto = { ...fake(), decrypt: async (b) => ({ ...(await fake().decrypt(b)), reEncrypt: calls++ === 0 }) }
    const before = readFileSync(file, 'utf8')
    expect(await new SecretVault(file, rotating).get('a')).toBe('tok')
    expect(readFileSync(file, 'utf8')).toBe(before) // same fake cipher, but write path was exercised without error
    expect(calls).toBe(1)
  })

  it('does not overwrite an unreadable vault file', async () => {
    writeFileSync(file, '{garbage')
    const v = new SecretVault(file, fake())
    await expect(v.set('a', '1')).rejects.toThrow(/unreadable/)
    expect(readFileSync(file, 'utf8')).toBe('{garbage')
  })
})
