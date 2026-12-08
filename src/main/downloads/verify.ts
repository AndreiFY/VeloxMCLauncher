import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

export type HashAlgorithm = 'sha1' | 'sha256' | 'sha512'
export interface ExpectedHash {
  algorithm: HashAlgorithm
  /** Lowercase or uppercase hex digest. */
  hex: string
}

export async function hashFile(path: string, algorithm: HashAlgorithm): Promise<string> {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export async function matchesHash(path: string, expected: ExpectedHash): Promise<boolean> {
  return (await hashFile(path, expected.algorithm)) === expected.hex.toLowerCase()
}
