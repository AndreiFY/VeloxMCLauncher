/**
 * Runtime constants needed by the sandboxed preload. Must stay dependency-free:
 * a sandboxed preload cannot require npm packages such as zod.
 */
export const EVENT_CHANNELS = { downloadsChanged: 'downloads:changed' } as const
