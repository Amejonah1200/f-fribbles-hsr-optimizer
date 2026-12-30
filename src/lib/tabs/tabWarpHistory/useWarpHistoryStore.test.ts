import {
  availableBanners,
  bannerTimeline,
  collapseThreeStar,
  currentBannerIds,
  isLightCone,
  isLightConeBanner,
  matchReveals,
  parseBannerArt,
  parseBanners,
  parseGacha,
  parsePullsJson,
  poolOfGachaId,
  type RecentBatch,
  type ThreeStarRun,
  type WarpHistoryPull,
  warpStats,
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
    requestNo: null,
    batchIndex: 0,
    pity: null,
    row: null,
    result: 'won',
    corrected: false,
    ...overrides,
  }
}

/** One record of the archiver's JSON history, as GET /accounts/{uid}/gacha/pulls sends it —
 * pure ids plus the facts only the server can compute */
function makeRecord(overrides: Record<string, unknown> = {}): unknown {
  return {
    id: '1777245000000166886',
    uid: 800123456,
    gacha_type: 11,
    gacha_id: 2142,
    item_id: 1511,
    time: '2026-05-01T12:00:00Z',
    request_no: 1576,
    batch_index: 0,
    pity: 42,
    row: 123,
    result: 'won',
    corrected: false,
    ...overrides,
  }
}

describe('parsePullsJson', () => {
  it('reads the archiver\'s records', () => {
    const pulls = parsePullsJson([makeRecord()])
    expect(pulls).toHaveLength(1)
    expect(pulls[0]).toMatchObject({
      key: 'row-123',
      id: '1777245000000166886',
      gachaType: 11,
      gachaId: 2142,
      itemId: 1511,
      time: Date.parse('2026-05-01T12:00:00Z'),
      requestNo: 1576,
      batchIndex: 0,
      pity: 42,
      row: 123,
      result: 'won',
      corrected: false,
    })
  })

  it('resolves the item\'s name and rarity from the bundled game data — the wire carries bare ids', () => {
    const pulls = parsePullsJson([makeRecord({ item_id: 20011 })])
    expect(pulls[0].name).toBe('Loop')
    expect(pulls[0].rarity).toBe(3)
  })

  it('falls back to the item id for an item the game data doesn\'t know, and rarity zero', () => {
    const pulls = parsePullsJson([makeRecord({ item_id: 777777 })])
    expect(pulls[0].name).toBe('#777777')
    expect(pulls[0].rarity).toBe(0)
  })

  it('keys a pull on its rowid, so its key holds when the history confirms it', () => {
    // The rowid is what corrections are pinned to, and it holds when a live pull gets its id —
    // so the row keeps its key, and its entrance animation doesn't restart, across the rewrite
    const before = parsePullsJson([makeRecord({ id: null, row: 55 })])
    const after = parsePullsJson([makeRecord({ id: '1777245000000166886', row: 55 })])
    expect(before[0].key).toBe('row-55')
    expect(after[0].key).toBe(before[0].key)
  })

  it('falls back to the game id for a pull the history hasn\'t kept a row for', () => {
    const pulls = parsePullsJson([makeRecord({ row: null })])
    expect(pulls[0].key).toBe('id-1777245000000166886')
  })

  it('falls back to what the confirmation never rewrites for a pull with neither', () => {
    const pulls = parsePullsJson([makeRecord({ id: null, row: null, request_no: null })])
    expect(pulls[0].key).toBe(`pull-2142-1511-x-0-${Date.parse('2026-05-01T12:00:00Z')}`)
  })

  it('keeps pulls the game\'s history hasn\'t confirmed, as live pulls', () => {
    const pulls = parsePullsJson([makeRecord({ id: null, row: null, pity: null, result: null, item_id: 20000 })])
    expect(pulls[0].id).toBeNull()
    expect(pulls[0].row).toBeNull()
    expect(pulls[0].pity).toBeNull()
    expect(pulls[0].result).toBeNull()
  })

  it('reads an unreadable pity, row or outcome as none', () => {
    const pulls = parsePullsJson([makeRecord({ pity: 'soon', row: 'soon', result: 'maybe' })])
    expect(pulls[0].pity).toBeNull()
    expect(pulls[0].row).toBeNull()
    expect(pulls[0].result).toBeNull()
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

describe('parseGacha', () => {
  it('reads each pool\'s standing by warp type, with its counts and averages', () => {
    const gacha = parseGacha({
      uid: 800123456,
      pools: [
        {
          gacha_type: 11,
          pity5: 42,
          pity4: 3,
          guarantee5: true,
          guarantee4: false,
          total: 500,
          count5: 8,
          count4: 45,
          avg_pity5: 62.3,
          avg_pity4: 4.7,
          won5: 4,
          lost5: 2,
          won4: 20,
          lost4: 15,
        },
        {
          gacha_type: 12,
          pity5: 7,
          pity4: 1,
          guarantee5: null,
          guarantee4: null,
          total: 90,
          count5: 1,
          count4: 8,
          avg_pity5: null,
          avg_pity4: 5.1,
          won5: 0,
          lost5: 1,
          won4: 3,
          lost4: 5,
        },
      ],
      unconfirmed: 2,
      request_counter: 1234,
    })
    expect(gacha.pools[11]).toEqual({
      pity5: 42,
      pity4: 3,
      guarantee5: true,
      guarantee4: false,
      total: 500,
      count5: 8,
      count4: 45,
      avgPity5: 62.3,
      avgPity4: 4.7,
      won5: 4,
      lost5: 2,
      won4: 20,
      lost4: 15,
    })
    expect(gacha.pools[12].guarantee5).toBeNull()
    expect(gacha.pools[12].avgPity5).toBeNull()
    expect(gacha.unconfirmed).toBe(2)
    expect(gacha.requestCounter).toBe(1234)
  })

  it('stands an account with no warps on record at nothing — the route never 404s', () => {
    const gacha = parseGacha({ uid: 800123456, pools: [], unconfirmed: 0, request_counter: null })
    expect(gacha.pools).toEqual({})
    expect(gacha.unconfirmed).toBe(0)
    expect(gacha.requestCounter).toBeNull()
  })

  it('stands unreadable counts at zero and skips pools without a warp type', () => {
    const gacha = parseGacha({
      pools: [
        { gacha_type: 11, pity5: 'soon', count5: -1, avg_pity5: 'soon' },
        { pity5: 3 },
        null,
      ],
    })
    expect(gacha.pools[11]).toMatchObject({ pity5: 0, count5: 0, avgPity5: null })
    expect(Object.keys(gacha.pools)).toEqual(['11'])
  })

  it('throws when the answer isn\'t a standing', () => {
    expect(() => parseGacha({ pools: 'nope' })).toThrow(/not a standing/)
    expect(() => parseGacha(null)).toThrow(/not a standing/)
    expect(() => parseGacha({})).toThrow(/not a standing/)
  })
})

describe('matchReveals', () => {
  /** A recent GachaResult event's signature, as the store keeps it */
  function makeBatch(overrides: Partial<RecentBatch> = {}): RecentBatch {
    return {
      gachaId: 2142,
      itemIds: new Set([1511, 1001, 1202]),
      seenAt: Date.now(),
      ...overrides,
    }
  }

  it('staggers the pulls a recent event announced, oldest first by their place in the request', () => {
    const now = Date.now()
    // The server serves newest first; the walk reveals the batch oldest first, by the position
    // within the request the pulls arrived in
    const server = [
      makePull({ key: 'row-3', itemId: 1202, rarity: 3, batchIndex: 2, time: now - 1000 }),
      makePull({ key: 'row-2', itemId: 1001, rarity: 4, batchIndex: 1, time: now - 1000 }),
      makePull({ key: 'row-1', itemId: 1511, rarity: 3, batchIndex: 0, time: now - 1000 }),
    ]
    expect(matchReveals(server, new Set(), [makeBatch({ seenAt: now - 5000 })], now)).toEqual({
      'row-1': 0,
      'row-2': 100,
      'row-3': 200,
    })
  })

  it('pauses the walk at the batch\'s 5★, so it reveals mid-sequence rather than last', () => {
    const now = Date.now()
    const server = [
      makePull({ key: 'row-3', itemId: 1202, rarity: 3, batchIndex: 2, time: now - 1000 }),
      makePull({ key: 'row-2', itemId: 1511, rarity: 5, batchIndex: 1, time: now - 1000 }),
      makePull({ key: 'row-1', itemId: 1001, rarity: 3, batchIndex: 0, time: now - 1000 }),
    ]
    expect(matchReveals(server, new Set(), [makeBatch({ seenAt: now - 5000 })], now)).toEqual({
      'row-1': 0,
      'row-2': 2100,
      'row-3': 2200,
    })
  })

  it('leaves alone the pulls the previous fetch already held', () => {
    const now = Date.now()
    const server = [
      makePull({ key: 'row-3', itemId: 1202, rarity: 3, batchIndex: 2, time: now - 1000 }),
      makePull({ key: 'row-2', itemId: 1001, rarity: 3, batchIndex: 1, time: now - 1000 }),
      makePull({ key: 'row-1', itemId: 1511, rarity: 3, batchIndex: 0, time: now - 1000 }),
    ]
    expect(matchReveals(server, new Set(['row-1']), [makeBatch({ seenAt: now - 5000 })], now)).toEqual({
      'row-2': 0,
      'row-3': 100,
    })
  })

  it('leaves alone pulls on another banner, or of items the event didn\'t announce', () => {
    const now = Date.now()
    const server = [
      makePull({ key: 'other-banner', gachaId: 3116, gachaType: 12, itemId: 1202, rarity: 3, time: now - 1000 }),
      makePull({ key: 'other-item', itemId: 999999, rarity: 3, time: now - 1000 }),
    ]
    expect(matchReveals(server, new Set(), [makeBatch({ seenAt: now - 5000 })], now)).toEqual({})
  })

  it('ignores an event older than the window its pulls can still be recognized in', () => {
    const now = Date.now()
    const server = [makePull({ key: 'row-1', itemId: 1511, rarity: 3, time: now - 3 * 60 * 1000 })]
    expect(matchReveals(server, new Set(), [makeBatch({ seenAt: now - 3 * 60 * 1000 - 1 })], now)).toEqual({})
  })

  it('gives a pull two events could claim to the more recent one', () => {
    const now = Date.now()
    // The older event announced the 5★ and a 4★; the newer one re-announced the 5★ alone. The
    // newer event's claim wins, so the 5★'s pause reads against the newer event's batch — the
    // 4★ the older event announced reveals without it
    const server = [
      makePull({ key: 'y', itemId: 1001, rarity: 3, batchIndex: 1, time: now - 1000 }),
      makePull({ key: 'x', itemId: 1511, rarity: 5, batchIndex: 0, time: now - 1000 }),
    ]
    const batches = [
      makeBatch({ itemIds: new Set([1511]), seenAt: now - 1000 }),
      makeBatch({ itemIds: new Set([1511, 1001]), seenAt: now - 10000 }),
    ]
    expect(matchReveals(server, new Set(), batches, now)).toEqual({ x: 2000, y: 0 })
  })

  it('reveals nothing when no event is recent enough to announce the arrivals', () => {
    const now = Date.now()
    const server = [makePull({ key: 'row-1', itemId: 1511, rarity: 3, time: now - 1000 })]
    expect(matchReveals(server, new Set(), [], now)).toEqual({})
  })
})

describe('parseBanners', () => {
  it('reads the title, dates and art item the archiver knows of each banner', () => {
    const banners = parseBanners([
      {
        gacha_id: 2142,
        gacha_type: 11,
        title: 'Character — Silver Wolf',
        begin: '2024-11-13T11:00:00Z',
        end: '2024-12-03T14:59:00Z',
        art_item: 1006,
      },
      { gacha_id: 3116, gacha_type: 12, title: 'Light Cone — Echoes of the End' },
    ])
    expect(banners).toEqual({
      2142: {
        title: 'Character — Silver Wolf',
        begin: Date.parse('2024-11-13T11:00:00Z'),
        end: Date.parse('2024-12-03T14:59:00Z'),
        artItem: 1006,
      },
      3116: { title: 'Light Cone — Echoes of the End', begin: null, end: null, artItem: null },
    })
  })

  it('reads a banner with no dates or art item, as the archiver sends them', () => {
    const banners = parseBanners([
      { gacha_id: 1001, title: 'Stellar Warp — Himeko', begin: '1970-01-01T00:00:00Z', end: null, art_item: 1003 },
      { gacha_id: 4001, title: 'Departure Warp', begin: null, art_item: null },
    ])
    expect(banners[1001]).toEqual({
      title: 'Stellar Warp — Himeko',
      begin: Date.parse('1970-01-01T00:00:00Z'),
      end: null,
      artItem: 1003,
    })
    expect(banners[4001]).toEqual({ title: 'Departure Warp', begin: null, end: null, artItem: null })
  })

  it('reads an unreadable date or art item as unknown', () => {
    const banners = parseBanners([
      { gacha_id: 2142, title: 'Character — Someone', begin: 'not a date', end: 'not a date either', art_item: '1006' },
    ])
    expect(banners[2142]).toEqual({ title: 'Character — Someone', begin: null, end: null, artItem: null })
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

describe('parseBannerArt', () => {
  it('keeps the scene\'s layers, in order, the tab apart, and the surface gradient', () => {
    const art = parseBannerArt({
      art_item: 1308,
      build: '20261029-0524',
      layers: [
        { url: 'https://art.example/2146/backdrop.jxl', layer: 'backdrop', rect: [0, 0, 2048, 2048] },
        { url: 'https://art.example/2146/avatar.jxl', layer: 'avatar', rect: [134, 11, 1712, 2002] },
        { url: 'https://art.example/2146/front.jxl', layer: 'front', rect: [540, 218, 1216, 1473] },
        { url: 'https://art.example/2146/tab.jxl', layer: 'tab' },
        { url: 'https://art.example/2146/tab_selected.jxl', layer: 'tab_selected' },
      ],
      surface: { fill: { start: [0.13, 0.13, 0.22, 1], end: [0.13, 0.13, 0.22, 1] } },
    })
    expect(art.layers.map((layer) => layer.layer)).toEqual(['backdrop', 'avatar', 'front'])
    // The tab is the banner's whole ticket on the warp screen's tabs — kept apart from the
    // composited scene, for the pull rows' backdrop; tab_selected has no place on either
    expect(art.tab).toBe('https://art.example/2146/tab.jxl')
    expect(art.surface).toEqual({ start: [0.13, 0.13, 0.22, 1], end: [0.13, 0.13, 0.22, 1] })
  })

  it('keeps the first tab when a manifest carries more than one', () => {
    const art = parseBannerArt({
      layers: [
        { url: 'https://art.example/tab.jxl', layer: 'tab' },
        { url: 'https://art.example/tab-2.jxl', layer: 'tab' },
      ],
    })
    expect(art.tab).toBe('https://art.example/tab.jxl')
  })

  it('reads a manifest with no tab as having none', () => {
    const art = parseBannerArt({
      layers: [
        { url: 'https://art.example/backdrop.jxl', layer: 'backdrop', rect: [0, 0, 2048, 2048] },
      ],
    })
    expect(art.tab).toBeNull()
    expect(art.layers).toHaveLength(1)
  })

  it('skips layers it can\'t place, and reads a missing gradient as none', () => {
    const art = parseBannerArt({
      layers: [
        { url: 'https://art.example/a.jxl', layer: 'avatar' },
        { layer: 'front', rect: [0, 0, 10, 10] },
        { url: 'https://art.example/b.jxl', layer: 'avatar', rect: [0, 0, 'ten', 10] },
        { url: 'https://art.example/c.jxl', layer: 'avatar', rect: [0, 0, 10] },
      ],
    })
    expect(art.layers).toEqual([])
    expect(art.surface).toBeNull()
  })

  it('throws when the art isn\'t a manifest', () => {
    expect(() => parseBannerArt([])).toThrow(/not a manifest/)
    expect(() => parseBannerArt(null)).toThrow(/not a manifest/)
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

describe('warpStats', () => {
  it('counts the pulls by rarity', () => {
    const pulls = [
      makePull({ key: 'five-1', rarity: 5 }),
      makePull({ key: 'five-2', rarity: 5 }),
      makePull({ key: 'four', rarity: 4 }),
      makePull({ key: 'three', rarity: 3 }),
    ]
    const stats = warpStats(pulls)
    expect(stats.total).toBe(4)
    expect(stats.fiveStars).toBe(2)
    expect(stats.fourStars).toBe(1)
  })

  it('averages the pity each rarity landed on, as the archiver computed it', () => {
    const pulls = [
      makePull({ key: 'five-1', rarity: 5, pity: 70 }),
      makePull({ key: 'five-2', rarity: 5, pity: 40 }),
      makePull({ key: 'four-1', rarity: 4, pity: 10 }),
      makePull({ key: 'four-2', rarity: 4, pity: 4 }),
    ]
    const stats = warpStats(pulls)
    expect(stats.avgFiveStarPity).toBe(55)
    expect(stats.avgFourStarPity).toBe(7)
  })

  it('leaves the pulls the archiver computed no pity for out of the averages', () => {
    const pulls = [
      makePull({ key: 'five-counted', rarity: 5, pity: 70 }),
      makePull({ key: 'five-uncounted', rarity: 5, pity: null }),
      makePull({ key: 'four-uncounted', rarity: 4, pity: null }),
    ]
    const stats = warpStats(pulls)
    expect(stats.avgFiveStarPity).toBe(70)
    expect(stats.avgFourStarPity).toBeNull()
  })

  it('leaves an average null when the set holds no pull of its rarity', () => {
    const stats = warpStats([makePull({ key: 'four', rarity: 4, pity: 3 })])
    expect(stats.avgFiveStarPity).toBeNull()
    expect(stats.avgFourStarPity).toBe(3)
  })

  it('takes the win rate over the decided 50/50s, guaranteed 5★s and other rarities left out', () => {
    const pulls = [
      makePull({ key: 'won', rarity: 5, result: 'won' }),
      makePull({ key: 'guaranteed', rarity: 5, result: 'guaranteed' }),
      makePull({ key: 'lost', rarity: 5, result: 'lost' }),
      makePull({ key: 'unknown', rarity: 5, result: null }),
      makePull({ key: 'four-won', rarity: 4, result: 'won' }),
    ]
    // One win over one decided flip — the guaranteed 5★, the unknown outcome and the 4★ sit out
    expect(warpStats(pulls).fiftyFiftyWinRate).toBe(0.5)
  })

  it('leaves the win rate null when no 50/50 is decided', () => {
    const pulls = [
      makePull({ key: 'guaranteed', rarity: 5, result: 'guaranteed' }),
      makePull({ key: 'unknown', rarity: 5, result: null }),
    ]
    expect(warpStats(pulls).fiftyFiftyWinRate).toBeNull()
  })

  it('reads an empty set as zeroes and nulls', () => {
    expect(warpStats([])).toEqual({
      total: 0,
      fiveStars: 0,
      fourStars: 0,
      avgFiveStarPity: null,
      avgFourStarPity: null,
      fiftyFiftyWinRate: null,
    })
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
      ...Array.from({ length: 21 }, (_, i) => makePull({ key: `three-${i}`, rarity: 3, time: 30000 - i, pity: 21 - i })),
      makePull({ key: 'four', rarity: 4, time: 9000, pity: 1 }),
      ...Array.from({ length: 3 }, (_, i) => makePull({ key: `old-${i}`, rarity: 3, time: 8000 - i * 1000, pity: 3 - i })),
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
    // Each marker carries its stretch's newest pull time and pity
    expect(runs.map((line) => line.run.time)).toEqual([29980, 8000])
    expect(runs.map((line) => line.run.pity)).toEqual([1, 3])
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

describe('bannerTimeline', () => {
  it('lays the history\'s banners out newest first, by when each began', () => {
    const pulls = [
      makePull({ gachaId: 2005 }),
      makePull({ gachaId: 2142 }),
      makePull({ gachaId: 3077 }),
    ]
    const banners = {
      2005: { title: 'Character — Silver Wolf', begin: Date.parse('2023-06-06T21:00:00Z'), end: null, artItem: 1006 },
      2142: { title: 'Character — Aeon ★ Aha', begin: Date.parse('2026-11-10T22:30:00Z'), end: null, artItem: 1511 },
      3077: { title: 'Light Cone — Thus Burns the Dawn', begin: Date.parse('2025-07-01T23:00:00Z'), end: null, artItem: 23044 },
    }
    expect(bannerTimeline(pulls, banners)).toEqual([2142, 3077, 2005])
  })

  it('falls back to the banner\'s oldest pull when the archiver has no date for it', () => {
    const pulls = [
      makePull({ gachaId: 2142, time: Date.parse('2026-11-16T21:59:27Z') }),
      makePull({ gachaId: 2142, time: Date.parse('2026-11-16T20:43:09Z') }),
      // The archiver knows this banner, but without dates
      makePull({ gachaId: 2109, time: Date.parse('2026-03-23T01:15:22Z') }),
      makePull({ gachaId: 2109, time: Date.parse('2026-03-23T01:03:14Z') }),
    ]
    const banners = {
      2142: { title: 'Character — Aeon ★ Aha', begin: null, end: null, artItem: 1511 },
      // 2109 isn't in the banner list at all
    }
    // 2142 began later by its oldest pull; 2109's older pull sorts it behind
    expect(bannerTimeline(pulls, banners)).toEqual([2142, 2109])
  })

  it('orders by oldest pull alone when the banner list hasn\'t arrived', () => {
    const pulls = [
      makePull({ gachaId: 2005, time: Date.parse('2023-06-07T13:47:34Z') }),
      makePull({ gachaId: 2142, time: Date.parse('2026-11-16T20:43:09Z') }),
    ]
    expect(bannerTimeline(pulls, null)).toEqual([2142, 2005])
  })

  it('breaks ties by banner id, newest id first', () => {
    const pulls = [makePull({ gachaId: 2012 }), makePull({ gachaId: 2013 })]
    const sameBegin = Date.parse('2023-10-26T23:00:00Z')
    const banners = {
      2012: { title: 'Character — Topaz & Numby', begin: sameBegin, end: null, artItem: 1112 },
      2013: { title: 'Character — Seele', begin: sameBegin, end: null, artItem: 1102 },
    }
    expect(bannerTimeline(pulls, banners)).toEqual([2013, 2012])
  })

  it('lists nothing for an empty history', () => {
    expect(bannerTimeline([], null)).toEqual([])
  })
})

describe('isLightCone', () => {
  it('knows a light cone the game data carries', () => {
    expect(isLightCone(20011)).toBe(true)
  })

  it('isn\'t a character', () => {
    expect(isLightCone(1511)).toBe(false)
  })

  it('isn\'t an item the game data doesn\'t know', () => {
    expect(isLightCone(999999)).toBe(false)
  })
})

describe('isLightConeBanner', () => {
  it('knows a light cone banner', () => {
    expect(isLightConeBanner(3146)).toBe(true)
  })

  it('knows a collab light cone banner', () => {
    expect(isLightConeBanner(6001)).toBe(true)
  })

  it('isn\'t a character banner', () => {
    expect(isLightConeBanner(2146)).toBe(false)
  })

  it('isn\'t a banner the archiver doesn\'t number', () => {
    expect(isLightConeBanner(7001)).toBe(false)
  })
})

describe('currentBannerIds', () => {
  const day = 86400000

  it('lists the banners whose window covers now, by id', () => {
    const now = Date.now()
    const banners = {
      3146: { title: 'Light Cone — something', begin: now - day, end: now + day, artItem: 23024 },
      2146: { title: 'Character — Acheron', begin: now - day, end: now + day, artItem: 1308 },
      2100: { title: 'Character — old', begin: now - 2 * day, end: now - day, artItem: 1205 },
    }
    expect(currentBannerIds(banners)).toEqual([2146, 3146])
  })

  it('leaves out a banner missing either date, as the standing warps do', () => {
    const now = Date.now()
    const banners = {
      1001: { title: 'Stellar Warp', begin: now - day, end: null, artItem: null },
      2146: { title: 'Character — Acheron', begin: null, end: now + day, artItem: 1308 },
    }
    expect(currentBannerIds(banners)).toEqual([])
  })

  it('lists every begun collab banner as running, though collabs carry no end', () => {
    const now = Date.now()
    const banners = {
      5001: { title: 'Collab Character — Saber', begin: now - 90 * day, end: null, artItem: null },
      5002: { title: 'Collab Character — Archer', begin: now - 90 * day, end: null, artItem: null },
      5003: { title: 'Collab Character — not yet', begin: now + day, end: null, artItem: null },
      6001: { title: 'Collab Light Cone — A Thankless Coronation', begin: now - 90 * day, end: null, artItem: null },
    }
    expect(currentBannerIds(banners)).toEqual([5001, 5002, 6001])
  })

  it('lists nothing before the banners arrive', () => {
    expect(currentBannerIds(null)).toEqual([])
  })
})
