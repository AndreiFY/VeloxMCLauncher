import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SecretStorageUnavailableError, SecretVault, type SecretCrypto } from '../src/main/persistence/secret-vault'

// Test-only reversible "encryption" so we can assert plaintext never reaches the file.
const fake = (available = true): SecretCrypto => ({
  isAvailable: () => available,
  encrypt: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decrypt: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString()
})

let dir: string
let file: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'velox-vault-')); file = join(dir, 'secrets.json') })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('SecretVault', () => {
  it('round-trips and never writes plaintext', () => {
    const v = new SecretVault(file, fake())
    v.set('ms:refresh:abc', 'super-secret-refresh-token')
    expect(readFileSync(file, 'utf8')).not.toContain('super-secret-refresh-token')
    expect(new SecretVault(file, fake()).get('ms:refresh:abc')).toBe('super-secret-refresh-token')
  })

  it('refuses to store when secure storage is unavailable', () => {
    const v = new SecretVault(file, fake(false))
    expect(() => v.set('k', 'v')).toThrow(SecretStorageUnavailableError)
    expect(v.has('k')).toBe(false)
  })

  it('deletes entries and tolerates deleting a missing key', () => {
    const v = new SecretVault(file, fake())
    v.set('a', '1'); v.set('b', '2')
    v.delete('a'); v.delete('missing')
    expect(v.get('a')).toBeNull()
    expect(v.get('b')).toBe('2')
  })

  it('returns null when decryption fails instead of throwing', () => {
    new SecretVault(file, fake()).set('a', '1')
    const broken: SecretCrypto = { ...fake(), decrypt: () => { throw new Error('wrong user') } }
    expect(new SecretVault(file, broken).get('a')).toBeNull()
  })

  it('does not overwrite an unreadable vault file', () => {
    writeFileSync(file, '{garbage')
    const v = new SecretVault(file, fake())
    expect(() => v.set('a', '1')).toThrow(/unreadable/)
    expect(readFileSync(file, 'utf8')).toBe('{garbage')
  })
})
