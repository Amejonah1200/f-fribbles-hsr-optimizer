import { uuid } from 'lib/utils/miscUtils'
import {
  afterEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// Replace the global `crypto` with one that lacks randomUUID but keeps getRandomValues,
// mimicking a non-secure context (http://<LAN-IP>, e.g. the `start:mobile` dev workflow).
function stubNonSecureCrypto() {
  const realCrypto = globalThis.crypto
  vi.stubGlobal('crypto', { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) })
}

describe('uuid', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('returns a UUID with the platform crypto', () => {
    expect(uuid()).toMatch(UUID_V4)
  })

  test('falls back to getRandomValues when crypto.randomUUID is unavailable', () => {
    stubNonSecureCrypto()
    expect(uuid()).toMatch(UUID_V4)
  })

  test('fallback ids are distinct', () => {
    stubNonSecureCrypto()
    const ids = new Set(Array.from({ length: 1000 }, () => uuid()))
    expect(ids.size).toBe(1000)
  })
})