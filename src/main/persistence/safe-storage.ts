import { safeStorage } from 'electron'
import { log } from '../app/logger'
import type { SecretCrypto } from './secret-vault'

/**
 * Electron safeStorage adapter (DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux).
 * On Linux without a keyring Electron falls back to a hard-coded key ("basic_text"), which is not
 * secure storage, so we treat it as unavailable.
 * Must be used after app 'ready'.
 */
export const electronSecretCrypto: SecretCrypto = {
  isAvailable(): boolean {
    if (!safeStorage.isEncryptionAvailable()) return false
    if (process.platform === 'linux') {
      const backend = safeStorage.getSelectedStorageBackend()
      if (backend === 'basic_text' || backend === 'unknown') {
        log.warn('vault.weak_backend', { backend })
        return false
      }
    }
    return true
  },
  // The sync encryptString/decryptString are deprecated in Electron 45; use the async API.
  encrypt: (plain) => safeStorage.encryptStringAsync(plain),
  decrypt: async (cipher) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(cipher)
    return { plain: result, reEncrypt: shouldReEncrypt }
  }
}
