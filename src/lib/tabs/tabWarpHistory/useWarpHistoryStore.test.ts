import {
  availableBanners,
  collapseThreeStar,
  mergePulls,
  parsePullsCsv,
  poolOfGachaId,
  type ThreeStarRun,
  type WarpHistoryPull,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import {
  describe,
  expect,
  it,
} from 'vitest'

const HEADER = 'id,uid,gacha_type,pool,gacha_id,item_id,name,rarity,time,request_no,batch_index,result'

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

describe('parsePullsCsv', () => {
  it('reads the archiver\'s columns by name', () => {
    const csv = [
      HEADER,
      '1777245000000166886,800123456,11,Character,2142,1511,Aeon ★ Aha,5,2026-05-01T12:00:00Z,1576,0,won',
    ].join('\n')

    const pulls = parsePullsCsv(csv)
    expect(pulls).toHaveLength(1)
    expect(pulls[0]).toMatchObject({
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
    const csv = [
      HEADER,
      ',800123456,11,Character,2142,20011,Moze,4,2026-05-01T12:00:00Z,1577,3,',
    ].join('\n')

    const pulls = parsePullsCsv(csv)
    expect(pulls).toHaveLength(1)
    expect(pulls[0].id).toBeNull()
    expect(pulls[0].result).toBeNull()
  })

  it('reads columns in any order and ignores extra ones', () => {
    const csv = [
      'name,item_id,time,gacha_type,gacha_id,extra',
      'Arrows,20000,2026-05-01T12:00:00Z,12,3116,ignored',
    ].join('\n')

    const pulls = parsePullsCsv(csv)
    expect(pulls).toHaveLength(1)
    expect(pulls[0]).toMatchObject({ name: 'Arrows', itemId: 20000, gachaType: 12, gachaId: 3116 })
  })

  it('reads quoted fields with commas and doubled quotes', () => {
    const csv = [
      HEADER,
      '1,800123456,11,Character,2142,1503,"Name, with ""quotes""",4,2026-05-01T12:00:00Z,,,',
    ].join('\n')

    const pulls = parsePullsCsv(csv)
    expect(pulls).toHaveLength(1)
    expect(pulls[0].name).toBe('Name, with "quotes"')
  })

  it('strips a byte order mark', () => {
    const pulls = parsePullsCsv(`\u{feff}${HEADER}\n1,800123456,11,Character,2142,1511,A,5,2026-05-01T12:00:00Z,,,`)
    expect(pulls).toHaveLength(1)
  })

  it('falls back to the item id for a name and zero for an unknown rarity', () => {
    const csv = [
      HEADER,
      '1,800123456,11,Character,2142,777777,,,2026-05-01T12:00:00Z,,,',
    ].join('\n')

    const pulls = parsePullsCsv(csv)
    expect(pulls[0].name).toBe('#777777')
    expect(pulls[0].rarity).toBe(0)
  })

  it('throws when a required column is missing', () => {
    const csv = ['id,gacha_type,gacha_id,item_id', '1,11,2142,1511'].join('\n')
    expect(() => parsePullsCsv(csv)).toThrow(/no time column/)
  })

  it('returns nothing for an empty file', () => {
    expect(parsePullsCsv('')).toEqual([])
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
