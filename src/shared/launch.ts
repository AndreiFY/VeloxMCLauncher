import { z } from 'zod'

export const LaunchPhaseSchema = z.enum([
  'preparing', // validating, checking installation
  'installing', // downloading game files / Java (see Downloads)
  'starting', // process being spawned
  'running',
  'stopping',
  'exited', // clean exit
  'crashed', // non-zero exit
  'failed' // could not start
])
export type LaunchPhase = z.infer<typeof LaunchPhaseSchema>

export const LaunchStateSchema = z.object({
  instanceId: z.string(),
  phase: LaunchPhaseSchema,
  message: z.string().nullable(),
  pid: z.number().nullable(),
  exitCode: z.number().nullable()
})
export type LaunchState = z.infer<typeof LaunchStateSchema>

export const ACTIVE_PHASES: readonly LaunchPhase[] = ['preparing', 'installing', 'starting', 'running', 'stopping']

export const ConsoleLinesSchema = z.object({ instanceId: z.string(), lines: z.array(z.string()) })
export type ConsoleLines = z.infer<typeof ConsoleLinesSchema>
