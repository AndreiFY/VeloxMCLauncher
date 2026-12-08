import { ZodError } from 'zod'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { ipcContract, type IpcChannel, type IpcInput, type IpcOutput } from '@shared/ipc'
import { UserFacingError } from '../app/errors'
import { log } from '../app/logger'
import { isTrustedSender } from '../app/security'

type Handler<C extends IpcChannel> = (input: IpcInput<C>, event: IpcMainInvokeEvent) => Promise<IpcOutput<C>> | IpcOutput<C>

/** Registers a channel: checks sender, validates input and output against the contract. */
export function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.handle(channel, async (event, raw: unknown) => {
    if (!isTrustedSender(event)) {
      log.warn('ipc.rejected_sender', { channel, url: event.senderFrame?.url })
      throw new Error('FORBIDDEN: untrusted sender')
    }
    const contract = ipcContract[channel]
    const parsed = contract.input.safeParse(raw)
    if (!parsed.success) {
      log.warn('ipc.invalid_input', { channel, issues: parsed.error.issues.length })
      throw new Error(`VALIDATION: ${parsed.error.issues[0]?.message ?? 'invalid payload'}`)
    }
    try {
      const result = await handler(parsed.data as IpcInput<C>, event)
      return contract.output.parse(result)
    } catch (error) {
      if (error instanceof UserFacingError) throw new Error(`USER: ${error.message}`)
      if (error instanceof ZodError) throw new Error(`VALIDATION: ${error.issues[0]?.message ?? 'invalid value'}`)
      log.error('ipc.handler_failed', { channel, error: String(error) })
      throw new Error('INTERNAL: operation failed')
    }
  })
}
