import {
  availableBanners,
  collapseThreeStar,
  mergePulls,
  parseBanners,
  parsePullsJson,
  poolOfGachaId,
  type ThreeStarRun,
  type WarpHistoryPull,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import {
  describe,
  expect,
  it,
} from 'vitest'

function makePull(overrides: Partial<WarpHistoryPull> = {}): WarpHistoryPull {
  return {
    key: `id-${Math.random()}`,
    id: '1777245000000166886',
    gachaType: 11,
    gachaId: 2142,
    itemId: 1511,
    name: 'Aeon ★ Aha',
    rarity: 5,
    time: Date.parse('2026-05-01T12:00:00Z'),
    result: 'won',
    optimistic: false,
    ...overrides,
  }
}

/** One record of the archiver's JSON history, as GET /accounts/{uid}/pulls sends it */
function makeRecord(overrides: Record<string, unknown> = {}): unknown {
  return {
    id: '1777245000000166886',
    uid: 800123456,
    gacha_type: 11,
    pool: 'Character',
    gacha_id: 2142,
    item_id: 1511,
    name: 'Aeon ★ Aha',
    rarity: 5,
    time: '2026-05-01T12:00:00Z',
    request_no: 1576,
    batch_index: 0,
    result: 'won',
    ...overrides,
  }
}

describe('parsePullsJson', () => {
  it('reads the archiver\'s records', () => {
    const pulls = parsePullsJson([makeRecord()])
    expect(pulls).toHaveLength(1)
    expect(pulls[0]).toMatchObject({
      key: 'id-1777245000000166886',
      id: '1777245000000166886',
      gachaType: 11,
      gachaId: 2142,
      itemId: 1511,
      name: 'Aeon ★ Aha',
      rarity: 5,
      time: Date.parse('2026-05-01T12:00:00Z'),
      result: 'won',
      optimistic: false,
    })
  })

  it('keeps pulls the history has no id for, as live pulls', () => {
    const pulls = parsePullsJson([makeRecord({ id: null, result: null, item_id: 20011, name: 'Moze', rarity: 4 })])
    expect(pulls).toHaveLength(1)
    expect(pulls[0].id).toBeNull()
    expect(pulls[0].result).toBeNull()
  })

  it('falls back to the item id for an empty name and zero for an unknown rarity', () => {
    const pulls = parsePullsJson([makeRecord({ id: null, name: '', rarity: null, item_id: 777777 })])
    expect(pulls[0].name).toBe('#777777')
    expect(pulls[0].rarity).toBe(0)
  })

  it('skips records it can\'t read', () => {
    const pulls = parsePullsJson([
      makeRecord(),
      { gacha_type: 11 }, // no item, id or time
      null,
    ])
    expect(pulls).toHaveLength(1)
  })

  it('throws when the history isn\'t a list', () => {
    expect(() => parsePullsJson({ pulls: [] })).toThrow(/not a list/)
  })

  it('returns nothing for an empty history', () => {
    expect(parsePullsJson([])).toEqual([])
  })
})

describe('parseBanners', () => {
  it('reads the title and rate ups the archiver knows of each banner', () => {
    const banners = parseBanners([
      {
        gacha_id: 2142,
        gacha_type: 11,
        pool: 'Character',
        title: 'Character — Silver Wolf',
        rate_up: [
          { item_id: 1006, name: 'Silver Wolf', rarity: 5 },
          { item_id: 1202, name: 'Some 4-star', rarity: 4 },
        ],
        off: [{ item_id: 1217, name: 'Some other 5-star', rarity: 5 }],
      },
      { gacha_id: 3116, gacha_type: 12, pool: 'LightCone', title: 'Light Cone — Echoes of the End' },
    ])
    expect(banners).toEqual({
      2142: {
        title: 'Character — Silver Wolf',
        rateUp: [
          { name: 'Silver Wolf', rarity: 5 },
          { name: 'Some 4-star', rarity: 4 },
        ],
      },
      3116: { title: 'Light Cone — Echoes of the End', rateUp: [] },
    })
  })

  it('reads rate up items leniently', () => {
    const banners = parseBanners([
      {
        gacha_id: 2142,
        title: 'Character — Someone',
        rate_up: [
          { name: '', rarity: null }, // the data doesn't know the item
          { name: 'No rarity' },
          null,
        ],
      },
    ])
    expect(banners[2142].rateUp).toEqual([
      { name: '', rarity: null },
      { name: 'No rarity', rarity: null },
      { name: '', rarity: null },
    ])
  })

  it('skips entries without an id or a title', () => {
    const banners = parseBanners([
      { gacha_id: 2142, title: 'Character — Silver Wolf' },
      { gacha_id: 3116 },
      { title: 'Nameless' },
      null,
    ])
    expect(Object.keys(banners)).toEqual(['2142'])
  })

  it('throws when the banner list isn\'t a list', () => {
    expect(() => parseBanners({ banners: [] })).toThrow(/not a list/)
  })
})

describe('poolOfGachaId', () => {
  it('numbers pools as the archiver does', () => {
    expect(poolOfGachaId(1001)).toBe(1)
    expect(poolOfGachaId(4001)).toBe(2)
    expect(poolOfGachaId(2142)).toBe(11)
    expect(poolOfGachaId(3116)).toBe(12)
    expect(poolOfGachaId(5001)).toBe(21)
    expect(poolOfGachaId(6001)).toBe(22)
    expect(poolOfGachaId(7001)).toBeNull()
  })
})

describe('mergePulls', () => {
  it('lets the server\'s pulls replace what was there before', () => {
    const old = makePull({ key: 'old', time: 1000 })
    const server = [makePull({ key: 'new', time: 2000 })]
    expect(mergePulls(server, [old])).toEqual(server)
  })

  it('drops a placeholder the server\'s pulls confirm', () => {
    const placeholder = makePull({
      key: 'placeholder-0-0',
      id: null,
      optimistic: true,
      time: Date.now() - 10 * 1000,
    })
    const server = [makePull({ key: 'id-1', time: Date.now() - 5 * 1000 })]
    expect(mergePulls(server, [placeholder])).toEqual(server)
  })

  it('keeps a placeholder no server pull has confirmed yet', () => {
    const placeholder = makePull({
      key: 'placeholder-0-0',
      id: null,
      optimistic: true,
      itemId: 999999,
      time: Date.now() - 10 * 1000,
    })
    const server = [makePull({ key: 'id-1', time: Date.now() - 30 * 1000 })]
    expect(mergePulls(server, [placeholder])).toEqual([placeholder, ...server])
  })

  it('drops a placeholder older than it can be confirmed', () => {
    const stale = makePull({ key: 'placeholder-0-0', id: null, optimistic: true, time: Date.now() - 11 * 60 * 1000 })
    expect(mergePulls([], [stale])).toEqual([])
  })

  it('keeps the newest pull first', () => {
    const older = makePull({ key: 'older', time: 1000 })
    const newer = makePull({ key: 'newer', time: 2000 })
    expect(mergePulls([older, newer], [])).toEqual([newer, older])
  })
})

describe('collapseThreeStar', () => {
  it('keeps every non-3★ pull and the newest twenty 3★ pulls as rows', () => {
    const pulls = [
      makePull({ key: 'four', rarity: 4 }),
      ...Array.from({ length: 25 }, (_, i) => makePull({ key: `three-${i}`, rarity: 3 })),
      makePull({ key: 'five', rarity: 5 }),
    ]

    const lines = collapseThreeStar(pulls)

    const pullKeys = lines.filter((line) => line.kind === 'pull').map((line) => line.pull.key)
    expect(pullKeys).toHaveLength(22) // the 4★, the 5★, and twenty 3★
    expect(pullKeys).toContain('four')
    expect(pullKeys).toContain('five')
    expect(pullKeys).toContain('three-0')
    expect(pullKeys).not.toContain('three-24')
  })

  it('marks each older stretch of 3★ where it happened', () => {
    const pulls = [
      ...Array.from({ length: 21 }, (_, i) => makePull({ key: `three-${i}`, rarity: 3, time: 30000 - i })),
      makePull({ key: 'four', rarity: 4, time: 9000 }),
      ...Array.from({ length: 3 }, (_, i) => makePull({ key: `old-${i}`, rarity: 3, time: 8000 - i * 1000 })),
    ]

    const lines = collapseThreeStar(pulls)

    const signature = lines.map((line) => line.kind === 'pull' ? line.pull.key : `run:${line.run.count}`)
    expect(signature).toEqual([
      ...Array.from({ length: 20 }, (_, i) => `three-${i}`),
      'run:1',
      'four',
      'run:3',
    ])

    const runs = lines.filter((line): line is { kind: 'run', run: ThreeStarRun } => line.kind === 'run')
    // Each marker carries its stretch's newest pull time
    expect(runs.map((line) => line.run.time)).toEqual([29980, 8000])
  })

  it('folds nothing when there are twenty 3★ pulls or fewer', () => {
    const pulls = Array.from({ length: 20 }, (_, i) => makePull({ key: `three-${i}`, rarity: 3 }))
    expect(collapseThreeStar(pulls)).toEqual(pulls.map((pull) => ({ kind: 'pull', pull })))
  })

  it('handles an empty pool', () => {
    expect(collapseThreeStar([])).toEqual([])
  })
})

describe('availableBanners', () => {
  it('lists every banner when no pool is picked', () => {
    const pulls = [
      makePull({ gachaId: 3116, gachaType: 12 }),
      makePull({ gachaId: 2142, gachaType: 11 }),
    ]
    expect(availableBanners(pulls, null)).toEqual([2142, 3116])
  })

  it('lists only the picked pool\'s banners', () => {
    const pulls = [
      makePull({ gachaId: 2142, gachaType: 11 }),
      makePull({ gachaId: 3116, gachaType: 12 }),
      makePull({ gachaId: 1001, gachaType: 1 }),
    ]
    expect(availableBanners(pulls, 11)).toEqual([2142])
  })
})
