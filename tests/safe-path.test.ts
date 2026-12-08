import { resolve, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isInside, PathEscapeError, resolveInside } from '../src/main/fs/safe-path'

const base = resolve('tmp-base')

describe('safe-path', () => {
  it('accepts children and the base itself', () => {
    expect(isInside(base, base)).toBe(true)
    expect(isInside(base, join(base, 'a', 'b'))).toBe(true)
    expect(resolveInside(base, 'a', 'b.txt')).toBe(join(base, 'a', 'b.txt'))
  })
  it('rejects traversal and siblings with a shared prefix', () => {
    expect(isInside(base, join(base, '..', 'x'))).toBe(false)
    expect(isInside(base, base + '-evil')).toBe(false)
    expect(() => resolveInside(base, '..', 'x')).toThrow(PathEscapeError)
    expect(() => resolveInside(base, 'a/../../x')).toThrow(PathEscapeError)
  })
  it('rejects absolute segments outside base and NUL bytes', () => {
    expect(() => resolveInside(base, resolve('other', 'x'))).toThrow(PathEscapeError)
    expect(() => resolveInside(base, 'a\0b')).toThrow(PathEscapeError)
  })
})
