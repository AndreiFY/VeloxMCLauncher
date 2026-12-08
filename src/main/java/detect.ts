import { execFile } from 'node:child_process'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, join } from 'node:path'
import type { JavaInstall } from '@shared/java'
import { log } from '../app/logger'

/** "1.8.0_392" -> 8, "17.0.9" -> 17, "21" -> 21, "9-ea" -> 9. Returns 0 if unparseable. */
export function majorFromVersion(version: string): number {
  const m = /^(?:1\.)?(\d+)/.exec(version.trim())
  return m ? Number(m[1]) : 0
}

export interface JavaProbe {
  version: string
  major: number
  vendor: string | null
  arch: string | null
}

/** Parses the output of `java -XshowSettings:properties -version` (written to stderr). */
export function parseJavaProperties(output: string): JavaProbe | null {
  const prop = (name: string): string | null => {
    const m = new RegExp('^\s*' + name.replace('.', '\.') + ' = (.+)$', 'm').exec(output)
    return m?.[1]?.trim() ?? null
  }
  const version = prop('java.version')
  if (!version) return null
  const major = majorFromVersion(version)
  if (major === 0) return null
  return { version, major, vendor: prop('java.vendor'), arch: prop('os.arch') }
}

const ALLOWED_NAMES = new Set(['java', 'java.exe', 'javaw.exe'])

/** Only ever executes a binary literally named java/java.exe: a stray setting cannot launch arbitrary programs. */
export function probeJava(path: string, timeoutMs = 10_000): Promise<JavaProbe | null> {
  if (!ALLOWED_NAMES.has(basename(path).toLowerCase())) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(path, ['-XshowSettings:properties', '-version'], { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (_err, stdout, stderr) => {
      resolve(parseJavaProperties(`${stderr}\n${stdout}`))
    })
  })
}

function childDirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(dir, d.name))
  } catch {
    return []
  }
}

/** Directories whose immediate children are JDK/JRE homes (each containing bin/java). */
export function javaHomeParents(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  if (platform === 'win32') {
    const roots = [env['ProgramFiles'], env['ProgramFiles(x86)'], env['ProgramW6432'], env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'Programs')].filter((x): x is string => !!x)
    const vendors = ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru', 'AdoptOpenJDK', 'Eclipse Foundation']
    return roots.flatMap((r) => vendors.map((v) => join(r, v)))
  }
  if (platform === 'darwin') return [] // handled by macHomes()
  return ['/usr/lib/jvm', '/usr/lib64/jvm', '/usr/java', '/opt/java', join(home, '.jdks'), join(home, '.sdkman/candidates/java')]
}

function macHomes(home: string): string[] {
  return ['/Library/Java/JavaVirtualMachines', join(home, 'Library/Java/JavaVirtualMachines')]
    .flatMap(childDirs)
    .map((d) => join(d, 'Contents/Home'))
}

/** Candidate java executables on this machine (not yet verified). */
export function candidateExecutables(platform = process.platform, env = process.env, home = homedir()): string[] {
  const out = new Set<string>()
  const addHome = (h: string): void => void out.add(join(h, 'bin', platform === 'win32' ? 'java.exe' : 'java'))

  if (env['JAVA_HOME']) addHome(env['JAVA_HOME'])
  for (const dir of (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean)) out.add(join(dir, platform === 'win32' ? 'java.exe' : 'java'))

  if (platform === 'darwin') macHomes(home).forEach(addHome)
  else for (const parent of javaHomeParents(platform, env, home)) childDirs(parent).forEach(addHome)

  // Runtimes downloaded by the official Minecraft launcher.
  const mcRuntime =
    platform === 'win32' ? env['APPDATA'] && join(env['APPDATA'], '.minecraft', 'runtime')
    : platform === 'darwin' ? join(home, 'Library/Application Support/minecraft/runtime')
    : join(home, '.minecraft/runtime')
  if (mcRuntime) {
    for (const component of childDirs(mcRuntime)) {
      for (const plat of childDirs(component)) {
        for (const root of childDirs(plat)) addHome(platform === 'darwin' ? join(root, 'jre.bundle/Contents/Home') : root)
      }
    }
  }
  return [...out].filter((p) => existsSync(p))
}

/** Finds and verifies Java installations already present on the system (de-duplicated by real path). */
export async function detectSystemJava(): Promise<JavaInstall[]> {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const p of candidateExecutables()) {
    let real = p
    try { real = realpathSync(p) } catch { /* keep path */ }
    const key = process.platform === 'win32' ? real.toLowerCase() : real
    if (!seen.has(key)) { seen.add(key); unique.push(p) }
  }
  const probes = await Promise.all(unique.map(async (path) => ({ path, probe: await probeJava(path) })))
  const found: JavaInstall[] = []
  for (const { path, probe } of probes) {
    if (!probe) { log.debug('java.probe_failed', { path }); continue }
    found.push({ path, major: probe.major, version: probe.version, vendor: probe.vendor, arch: probe.arch, source: 'system' })
  }
  return found.sort((a, b) => b.major - a.major)
}
