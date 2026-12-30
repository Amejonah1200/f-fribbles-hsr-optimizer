// Prefers crypto.randomUUID, which only exists in secure contexts (HTTPS or localhost).
// Falls back to crypto.getRandomValues — available in every context — so id creation keeps
// working over plain HTTP on a LAN address (the `start:mobile` dev workflow), where calling
// crypto.randomUUID() would throw.
export function uuid(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : randomUuidV4()
}

// RFC 4122 UUID version 4 built from crypto.getRandomValues (no secure-context requirement).
function randomUuidV4(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // variant 10xx
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Validates a 9-digit numeric UID string. Returns trimmed UID or null. */
export function validateUuid(uid: string): string | null {
  const trimmed = uid.trim()
  return /^\d{9}$/.test(trimmed) ? trimmed : null
}

/** Convert milliseconds to "MM:SS" or "H:MM:SS" string. */
export function msToReadable(duration: number): string {
  const seconds = Math.floor((duration / 1000) % 60)
  const minutes = Math.floor((duration / (1000 * 60)) % 60)
  const hours = Math.floor(duration / (1000 * 60 * 60))

  const hoursS = hours > 0 ? `${hours}:` : ''
  const minutesS = (minutes < 10) ? `0${minutes}` : `${minutes}`
  const secondsS = (seconds < 10) ? `0${seconds}` : `${seconds}`

  return `${hoursS}${minutesS}:${secondsS}`
}

export function consoleWarnWrapper(err: unknown): void {
  if (err instanceof Error) {
    console.warn(err.name, err.message)
  } else {
    console.warn('An unknown error occurred', err)
  }
}

/**
 * Compare two semver strings (e.g. 'v4.0.4', 'v4.0.5').
 * Returns true if `current` is older than `latest`.
 */
export function isVersionOutdated(current: string, latest: string): boolean {
  const pa = current.replace(/^v/, '').split('.').map(Number)
  const pb = latest.replace(/^v/, '').split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) < (pb[i] || 0)) return true
    if ((pa[i] || 0) > (pb[i] || 0)) return false
  }
  return false
}
