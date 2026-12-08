import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { log } from '../app/logger'

/** Abstraction over OS-backed encryption (Electron safeStorage in production). */
export interface SecretCrypto {
  /** False when no OS-backed encryption exists (e.g. Linux without a keyring). */
  isAvailable(): boolean
  encrypt(plain: string): Promise<Buffer>
  /** `reEncrypt` is true when the OS asks for the value to be stored again (e.g. key rotation). */
  decrypt(cipher: Buffer): Promise<{ plain: string; reEncrypt: boolean }>
}

export class SecretStorageUnavailableError extends Error {
  constructor() {
    super('Secure credential storage is not available on this system. Tokens will not be stored in plaintext.')
    this.name = 'SecretStorageUnavailableError'
  }
}

interface VaultFile {
  version: 1
  entries: Record<string, string> // base64 ciphertext
}

/**
 * Stores secrets (e.g. Microsoft refresh tokens) encrypted with OS-backed crypto.
 * Plaintext never touches disk; if secure storage is unavailable, writes fail loudly.
 * This class is main-process only and has no IPC surface.
 */
export class SecretVault {
  constructor(
    private readonly file: string,
    private readonly crypto: SecretCrypto
  ) {}

  get available(): boolean {
    return this.crypto.isAvailable()
  }

  async set(key: string, value: string): Promise<void> {
    this.requireAvailable()
    const encrypted = await this.crypto.encrypt(value)
    const data = this.read() // read after the await so concurrent sets do not clobber each other
    data.entries[key] = encrypted.toString('base64')
    this.write(data)
  }

  /** Returns null if absent or undecryptable (e.g. different OS user); the latter is logged. */
  async get(key: string): Promise<string | null> {
    const encoded = this.read().entries[key]
    if (encoded === undefined) return null
    this.requireAvailable()
    try {
      const { plain, reEncrypt } = await this.crypto.decrypt(Buffer.from(encoded, 'base64'))
      if (reEncrypt) await this.set(key, plain)
      return plain
    } catch (error) {
      log.error('vault.decrypt_failed', { key, error: String(error) })
      return null
    }
  }

  delete(key: string): void {
    const data = this.read()
    if (!(key in data.entries)) return
    delete data.entries[key]
    this.write(data)
  }

  has(key: string): boolean {
    return key in this.read().entries
  }

  private requireAvailable(): void {
    if (!this.crypto.isAvailable()) throw new SecretStorageUnavailableError()
  }

  private read(): VaultFile {
    if (!existsSync(this.file)) return { version: 1, entries: {} }
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<VaultFile>
      if (parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
        return { version: 1, entries: { ...parsed.entries } }
      }
    } catch {
      /* handled below */
    }
    // Do not overwrite a file we cannot understand: surface it.
    throw new Error(`Secret vault file is unreadable: ${this.file}`)
  }

  /** Atomic write (temp file + rename) with owner-only permissions where supported. */
  private write(data: VaultFile): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
    renameSync(tmp, this.file)
    try {
      chmodSync(this.file, 0o600)
    } catch {
      /* not supported on some platforms */
    }
  }
}
