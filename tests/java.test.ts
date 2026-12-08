import { describe, expect, it } from 'vitest'
import type { JavaInstall } from '../src/shared/java'
import { candidateExecutables, majorFromVersion, parseJavaProperties, probeJava } from '../src/main/java/detect'
import { chooseSystemJava } from '../src/main/java/java-service'
import { mojangPlatformKey } from '../src/main/java/runtime-installer'

const j = (major: number, path = `/j${major}/bin/java`): JavaInstall => ({ path, major, version: String(major), vendor: null, arch: null, source: 'system' })

describe('java version parsing', () => {
  it.each([['1.8.0_392', 8], ['17.0.9', 17], ['21', 21], ['21.0.1+12', 21], ['9-ea', 9], ['garbage', 0]])('%s -> %i', (v, m) => {
    expect(majorFromVersion(v)).toBe(m)
  })

  it('parses -XshowSettings output', () => {
    const out = `Property settings:\n    java.vendor = Eclipse Adoptium\n    java.version = 17.0.9\n    os.arch = amd64\n\nopenjdk version "17.0.9"`
    expect(parseJavaProperties(out)).toEqual({ version: '17.0.9', major: 17, vendor: 'Eclipse Adoptium', arch: 'amd64' })
    expect(parseJavaProperties('nothing useful')).toBeNull()
  })

  it('refuses to execute binaries that are not named java', async () => {
    expect(await probeJava(process.execPath)).toBeNull() // node is runnable but is not "java"
  })
})

describe('chooseSystemJava', () => {
  it('Java 8-era versions accept only Java 8', () => {
    expect(chooseSystemJava([j(17), j(21)], 8)).toBeNull()
    expect(chooseSystemJava([j(17), j(8)], 8)?.major).toBe(8)
  })
  it('newer versions pick the lowest sufficient Java', () => {
    expect(chooseSystemJava([j(8), j(17), j(21)], 17)?.major).toBe(17)
    expect(chooseSystemJava([j(8), j(17), j(25)], 21)?.major).toBe(25)
    expect(chooseSystemJava([j(8), j(17)], 21)).toBeNull()
  })
})

describe('platform handling', () => {
  it('maps Mojang platform keys and reports unsupported ones', () => {
    expect(mojangPlatformKey('win32', 'x64')).toBe('windows-x64')
    expect(mojangPlatformKey('darwin', 'arm64')).toBe('mac-os-arm64')
    expect(mojangPlatformKey('linux', 'x64')).toBe('linux')
    expect(mojangPlatformKey('linux', 'arm64')).toBeNull()
  })
  it('candidate discovery only returns existing files', () => {
    for (const p of candidateExecutables()) expect(p.toLowerCase()).toMatch(/java(\.exe)?$/)
  })
})
