import { log } from '../../app/logger'
import type { AccountRepository } from '../../accounts/account-repository'
import type { AuthHttp } from './http'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const MAX_SKIN_BYTES = 256 * 1024

/**
 * Skin textures are fetched by the main process (the renderer's CSP does not allow remote images) and handed
 * over as a data: URL, after checking it really is a PNG.
 */
export class SkinService {
  private readonly cache = new Map<string, { url: string; dataUrl: string }>()

  constructor(
    private readonly http: AuthHttp,
    private readonly accounts: AccountRepository
  ) {}

  async dataUrl(accountId: string): Promise<string | null> {
    const url = this.accounts.getSkinUrl(accountId)
    if (!url) return null
    const hit = this.cache.get(accountId)
    if (hit?.url === url) return hit.dataUrl
    try {
      const bytes = await this.http.getBytes(url, MAX_SKIN_BYTES)
      if (!bytes || bytes.length < PNG_SIGNATURE.length || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return null
      const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`
      this.cache.set(accountId, { url, dataUrl })
      return dataUrl
    } catch (error) {
      log.warn('skin.fetch_failed', { error: String(error) })
      return null
    }
  }
}
