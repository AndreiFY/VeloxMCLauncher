import type { VeloxApi } from '@shared/ipc'

declare global {
  interface Window {
    velox: VeloxApi
  }
}
export {}
