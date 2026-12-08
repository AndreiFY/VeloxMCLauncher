import { describe, expect, it } from 'vitest'
import { ExternalUrlSchema, ipcContract, isAllowedExternalUrl } from '@shared/ipc'

describe('isAllowedExternalUrl', () => {
  it.each(['https://modrinth.com', 'https://api.modrinth.com/v2', 'https://www.curseforge.com/x'])('allows %s', (u) => {
    expect(isAllowedExternalUrl(u)).toBe(true)
  })
  it.each([
    'http://modrinth.com',
    'https://evilmodrinth.com',
    'https://modrinth.com.evil.io',
    'https://user:pw@modrinth.com',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'not a url',
    ''
  ])('rejects %s', (u) => {
    expect(isAllowedExternalUrl(u)).toBe(false)
  })
  it('schema rejects overlong input', () => {
    expect(ExternalUrlSchema.safeParse('https://modrinth.com/' + 'a'.repeat(3000)).success).toBe(false)
  })
})

describe('ipcContract', () => {
  it('app:getInfo takes no input', () => {
    expect(ipcContract['app:getInfo'].input.safeParse(undefined).success).toBe(true)
    expect(ipcContract['app:getInfo'].input.safeParse({ a: 1 }).success).toBe(false)
  })
})
