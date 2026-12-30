import {
  type AccountGacha,
  accountStarlight,
  accountWarpPasses,
  type AccountWarpPity,
  type AccountWarpSnapshot,
  applyGachaResultPity,
  EMPTY_ACCOUNT_WARP_PITY,
  parseAccountGacha,
  passBudgetTickets,
  resolveAccountValues,
} from 'lib/tabs/tabWarp/warpAccountPity'
import {
  describe,
  expect,
  test,
} from 'vitest'

/** A snapshot with the given banner pity; jades/passes/starlight default to unread (null) */
function accountSnapshot(overrides: Partial<AccountWarpSnapshot> = {}): AccountWarpSnapshot {
  return { ...EMPTY_ACCOUNT_WARP_PITY, jades: null, passes: null, starlightCount: null, ...overrides }
}

/** A planner request with every field the resolver looks at filled in with typed values */
function typedValues(): {
  pityCharacter: number | null,
  guaranteedCharacter: boolean,
  pityLightCone: number | null,
  guaranteedLightCone: boolean,
  jades: number | null,
  passes: number | null,
  starlightCount: number | null,
} {
  return {
    pityCharacter: 0,
    guaranteedCharacter: false,
    pityLightCone: 0,
    guaranteedLightCone: false,
    jades: 0,
    passes: 0,
    starlightCount: 0,
  }
}

// A realistic slice of GET /accounts/{uid}/gacha: the pools the archiver reports, of which only
// the character (11) and light cone (12) warps matter to the planner
function gachaBody(overrides: {
  pools?: unknown,
  funds?: unknown,
} = {}): unknown {
  return {
    uid: 701456212,
    funds: 'funds' in overrides ? overrides.funds : { stellar_jade: 1234, oneric_shards: 56, standard_passes: 3, special_passes: 12, starlight: 34 },
    pools: overrides.pools ?? [
      { gacha_type: 11, total: 3439, pity5: 8, pity4: 7, guarantee5: false, guarantee4: true, count5: 54, count4: 438 },
      { gacha_type: 12, total: 170, pity5: 8, pity4: 3, guarantee5: false, guarantee4: false, count5: 5, count4: 25 },
      { gacha_type: 1, total: 765, pity5: 4, pity4: 0, guarantee5: null, guarantee4: null, count5: 12, count4: 99 },
      { gacha_type: 2, total: 50, pity5: 0, pity4: 9, guarantee5: null, guarantee4: null, count5: 1, count4: 6 },
    ],
  }
}

describe('parseAccountGacha', () => {
  /** Parses a body whose pools list is readable — a standing — and hands the standing back */
  function standingOf(body: unknown): AccountGacha {
    const gacha = parseAccountGacha(body)
    if (gacha == null) throw new Error('the body should read as a standing')
    return gacha
  }

  test('reads the character and light cone pools, ignoring the rest', () => {
    expect(parseAccountGacha(gachaBody())).toEqual({
      pity: {
        character: { pity: 8, guaranteed: false },
        lightCone: { pity: 8, guaranteed: false },
      },
      funds: { jades: 1290, passes: 12, starlight: 34 },
    })
  })

  test('reads a guaranteed next 5★', () => {
    const body = gachaBody({
      pools: [
        { gacha_type: 11, pity5: 40, guarantee5: true },
        { gacha_type: 12, pity5: 0, guarantee5: true },
      ],
    })
    expect(standingOf(body).pity).toEqual({
      character: { pity: 40, guaranteed: true },
      lightCone: { pity: 0, guaranteed: true },
    })
  })

  test('a null guarantee reads as not guaranteed', () => {
    const body = gachaBody({ pools: [{ gacha_type: 11, pity5: 3, guarantee5: null }] })
    expect(standingOf(body).pity.character).toEqual({ pity: 3, guaranteed: false })
  })

  test('a missing pool is null rather than a guess', () => {
    const body = gachaBody({ pools: [{ gacha_type: 11, pity5: 3, guarantee5: false }] })
    expect(standingOf(body).pity).toEqual({
      character: { pity: 3, guaranteed: false },
      lightCone: null,
    })
  })

  test('an unreadable pity leaves the pool null', () => {
    const body = gachaBody({
      pools: [
        { gacha_type: 11, pity5: 'eight', guarantee5: false },
        { gacha_type: 12, guarantee5: false },
      ],
    })
    expect(standingOf(body).pity).toEqual(EMPTY_ACCOUNT_WARP_PITY)
  })

  test('a negative pity is unreadable', () => {
    const body = gachaBody({ pools: [{ gacha_type: 11, pity5: -1, guarantee5: false }] })
    expect(standingOf(body).pity.character).toBeNull()
  })

  test('counts the warps the bag holds as jades, passes and starlight', () => {
    const body = gachaBody({
      funds: { stellar_jade: 1234, oneric_shards: 56, standard_passes: 3, special_passes: 12, starlight: 34 },
    })
    expect(standingOf(body).funds).toEqual({ jades: 1290, passes: 12, starlight: 34 })
  })

  test('stands unreadable or missing funds at none', () => {
    expect(standingOf(gachaBody({ funds: { stellar_jade: 'lots' } })).funds).toEqual({ jades: 0, passes: 0, starlight: 0 })
    expect(standingOf(gachaBody({ funds: null })).funds).toEqual({ jades: 0, passes: 0, starlight: 0 })
  })

  test('a missing or malformed pools list reads as no standing', () => {
    expect(parseAccountGacha(null)).toBeNull()
    expect(parseAccountGacha({})).toBeNull()
    expect(parseAccountGacha({ pools: 'nope' })).toBeNull()
  })

  test('unreadable pool entries stand as pools the record can\'t read', () => {
    const body = gachaBody({ pools: [null, 3, 'x', { gacha_type: 11, pity5: 3, guarantee5: false }] })
    expect(standingOf(body).pity).toEqual({
      character: { pity: 3, guaranteed: false },
      lightCone: null,
    })
  })
})

describe('applyGachaResultPity', () => {
  const snapshot: AccountWarpPity = {
    character: { pity: 8, guaranteed: false },
    lightCone: { pity: 20, guaranteed: true },
  }

  test('an increment climbs the counter and keeps the guarantee', () => {
    expect(applyGachaResultPity(snapshot, 'Character', { kind: 'AddPity', amount: 4 })).toEqual({
      character: { pity: 12, guaranteed: false },
      lightCone: snapshot.lightCone,
    })
  })

  test('a reset takes the batch counter and the guarantee the 5★ set', () => {
    expect(applyGachaResultPity(snapshot, 'Character', { kind: 'ResetPity', amount: 1, set_guarantee: true })).toEqual({
      character: { pity: 1, guaranteed: true },
      lightCone: snapshot.lightCone,
    })
  })

  test('the light cone banner moves its own slot', () => {
    expect(applyGachaResultPity(snapshot, 'LightCone', { kind: 'AddPity', amount: 1 })).toEqual({
      character: snapshot.character,
      lightCone: { pity: 21, guaranteed: true },
    })
  })

  test('with no snapshot yet, an increment starts from the event amount', () => {
    expect(applyGachaResultPity(EMPTY_ACCOUNT_WARP_PITY, 'Character', { kind: 'AddPity', amount: 4 })).toEqual({
      character: { pity: 4, guaranteed: false },
      lightCone: null,
    })
  })

  test('a reset with no snapshot takes the event outright', () => {
    expect(applyGachaResultPity(EMPTY_ACCOUNT_WARP_PITY, 'LightCone', { kind: 'ResetPity', amount: 0, set_guarantee: false })).toEqual({
      character: null,
      lightCone: { pity: 0, guaranteed: false },
    })
  })

  test('standard banners and unreadable updates leave the snapshot as it was', () => {
    expect(applyGachaResultPity(snapshot, 'Standard', { kind: 'AddPity', amount: 4 })).toBe(snapshot)
    expect(applyGachaResultPity(snapshot, 'Character', undefined)).toBe(snapshot)
    expect(applyGachaResultPity(snapshot, 'Character', { kind: 'AddPity', amount: Number.NaN })).toBe(snapshot)
    expect(applyGachaResultPity(snapshot, 'Character', { kind: 'AddPity', amount: -1 })).toBe(snapshot)
  })
})

describe('resolveAccountValues', () => {
  // The account holds 7 Pass tickets and 41 Undying Starlight — worth 7 + floor(41/20) = 9 passes
  const account: AccountWarpSnapshot = {
    character: { pity: 8, guaranteed: true },
    lightCone: null,
    jades: 12345,
    passes: 7,
    starlightCount: 41,
  }

  test('an empty pity box takes the account state, guarantee included', () => {
    expect(resolveAccountValues(
      { pityCharacter: null, guaranteedCharacter: false, pityLightCone: null, guaranteedLightCone: false, jades: null, passes: null, starlightCount: null },
      account,
    )).toEqual({
      pityCharacter: 8,
      guaranteedCharacter: true,
      pityLightCone: 0,
      guaranteedLightCone: false,
      jades: 12345,
      passes: 9,
      starlightCount: 41,
    })
  })

  test('with no account, an empty box falls back to the field’s own guarantee and zero pity', () => {
    expect(resolveAccountValues(
      { pityCharacter: null, guaranteedCharacter: true, pityLightCone: null, guaranteedLightCone: false, jades: null, passes: null, starlightCount: null },
      accountSnapshot(),
    )).toEqual({
      pityCharacter: 0,
      guaranteedCharacter: true,
      pityLightCone: 0,
      guaranteedLightCone: false,
      jades: 0,
      passes: 0,
      starlightCount: 0,
    })
  })

  test('a typed number wins over the account, on its own banner', () => {
    expect(resolveAccountValues(
      { pityCharacter: 50, guaranteedCharacter: false, pityLightCone: null, guaranteedLightCone: false, jades: null, passes: null, starlightCount: null },
      account,
    )).toEqual({
      pityCharacter: 50,
      guaranteedCharacter: false,
      pityLightCone: 0,
      guaranteedLightCone: false,
      jades: 12345,
      passes: 9,
      starlightCount: 41,
    })
  })

  test('each banner resolves independently', () => {
    // Character typed, light cone empty with no account data for it
    expect(resolveAccountValues(
      { pityCharacter: 12, guaranteedCharacter: true, pityLightCone: null, guaranteedLightCone: true, jades: null, passes: null, starlightCount: null },
      account,
    )).toEqual({
      pityCharacter: 12,
      guaranteedCharacter: true,
      pityLightCone: 0,
      guaranteedLightCone: true,
      jades: 12345,
      passes: 9,
      starlightCount: 41,
    })
  })

  test('an empty budget takes the account’s jades, passes, and starlight', () => {
    expect(resolveAccountValues(
      { ...typedValues(), jades: null, passes: null, starlightCount: null },
      account,
    )).toMatchObject({ jades: 12345, passes: 9, starlightCount: 41 })
  })

  test('a typed budget wins over the account', () => {
    expect(resolveAccountValues(
      { ...typedValues(), jades: 500, passes: 3, starlightCount: 0 },
      account,
    )).toMatchObject({ jades: 500, passes: 3, starlightCount: 0 })
  })

  test('the pass budget is the tickets plus the starlight converted at 20 per pass', () => {
    expect(resolveAccountValues(
      { ...typedValues(), passes: 3, starlightCount: 39 },
      account,
    )).toMatchObject({ passes: 4, starlightCount: 39 })
  })

  test('an empty starlight box takes the account’s starlight even with typed tickets', () => {
    expect(resolveAccountValues(
      { ...typedValues(), passes: 3, starlightCount: null },
      account,
    )).toMatchObject({ passes: 5, starlightCount: 41 })
  })

  test('with no account, an empty budget falls back to zero', () => {
    expect(resolveAccountValues(
      { ...typedValues(), jades: null, passes: null, starlightCount: null },
      accountSnapshot(),
    )).toMatchObject({ jades: 0, passes: 0, starlightCount: 0 })
  })
})

describe('passBudgetTickets', () => {
  test('splits the engine’s combined budget back into its ticket portion', () => {
    // resolveAccountValues composes 7 tickets + floor(41/20) starlight into 9 passes
    expect(passBudgetTickets(9, 41)).toBe(7)
    expect(passBudgetTickets(4, 39)).toBe(3)
    expect(passBudgetTickets(0, 0)).toBe(0)
  })

  test('a request that never went through the resolver never goes negative', () => {
    expect(passBudgetTickets(0, 100)).toBe(0)
  })
})

describe('accountWarpPasses and accountStarlight', () => {
  function material(id: string, count: number) {
    return { id, name: id, count }
  }

  const materials = { '102': material('102', 5), '252': material('252', 41) }

  test('accountWarpPasses reads the Pass tickets only', () => {
    expect(accountWarpPasses(materials)).toBe(5)
  })

  test('accountStarlight reads the raw Undying Starlight, unconverted', () => {
    expect(accountStarlight(materials)).toBe(41)
  })

  test('missing materials count as none', () => {
    expect(accountWarpPasses({})).toBe(0)
    expect(accountStarlight({})).toBe(0)
  })
})
