import {
  availableBanners,
  bannerTimeline,
  collapseThreeStar,
  currentBannerIds,
  currentFiveStarPityOf,
  isLightCone,
  isLightConeBanner,
  mergeIncremental,
  mergePulls,
  parseBannerArt,
  parseBanners,
  parsePullsJson,
  poolOfGachaId,
  type PullWithPity,
  sinceSeconds,
  type ThreeStarRun,
  type WarpHistoryPull,
  warpStats,
  withPity,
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
    result: 'won',
    optimistic: false,
    ...overrides,
  }
}

/** A pull carrying its pity counters, as withPity hands collapseThreeStar */
function makeCounted(overrides: Partial<WarpHistoryPull> & { pity?: number, fourStarPity?: number } = {}): PullWithPity {
  const { pity = 0, fourStarPity = 0, ...pull } = overrides
  return { ...makePull(pull), pity, fourStarPity }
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
      requestNo: 1576,
      batchIndex: 0,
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
  it('reads the title, dates and art item the archiver knows of each banner', () => {
    const banners = parseBanners([
      {
        gacha_id: 2142,
        gacha_type: 11,
        pool: 'Character',
        title: 'Character — Silver Wolf',
        begin: '2024-11-13T11:00:00Z',
        end: '2024-12-03T14:59:00Z',
        art_item: 1006,
      },
      { gacha_id: 3116, gacha_type: 12, pool: 'LightCone', title: 'Light Cone — Echoes of the End' },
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
  it('keeps the scene\'s layers, in order, and the surface gradient', () => {
    const art = parseBannerArt({
      art_item: 1308,
      build: '20261029-0524',
      layers: [
        { url: '/info/banners/2146/art/backdrop', layer: 'backdrop', rect: [0, 0, 2048, 2048] },
        { url: '/info/banners/2146/art/avatar', layer: 'avatar', rect: [134, 11, 1712, 2002] },
        { url: '/info/banners/2146/art/front', layer: 'front', rect: [540, 218, 1216, 1473] },
        { url: '/info/banners/2146/art/tab', layer: 'tab', rect: [0, 0, 2048, 2048] },
        { url: '/info/banners/2146/art/tab_selected', layer: 'tab_selected', rect: [0, 0, 2048, 2048] },
      ],
      surface: { fill: { start: [0.13, 0.13, 0.22, 1], end: [0.13, 0.13, 0.22, 1] } },
    })
    expect(art.layers.map((layer) => layer.layer)).toEqual(['backdrop', 'avatar', 'front'])
    expect(art.surface).toEqual({ start: [0.13, 0.13, 0.22, 1], end: [0.13, 0.13, 0.22, 1] })
  })

  it('skips layers it can\'t place, and reads a missing gradient as none', () => {
    const art = parseBannerArt({
      layers: [
        { url: '/a', layer: 'avatar' },
        { layer: 'front', rect: [0, 0, 10, 10] },
        { url: '/b', layer: 'avatar', rect: [0, 0, 'ten', 10] },
        { url: '/c', layer: 'avatar', rect: [0, 0, 10] },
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

  it('orders a batch\'s same-timestamped pulls newest first by game id', () => {
    // The archiver sends a 10-pull's pulls oldest first within their shared timestamp; the
    // history keeps them newest first, so the game's id orders the batch
    const server = [
      makePull({ key: 'a', id: '1777245000000166886', rarity: 3, time: 5000 }),
      makePull({ key: 'b', id: '1777245000000166888', rarity: 3, time: 5000 }),
      makePull({ key: 'c', id: '1777245000000166890', rarity: 3, time: 5000 }),
    ]
    expect(mergePulls(server, []).map((pull) => pull.key)).toEqual(['c', 'b', 'a'])
  })

  it('orders a batch the game hasn\'t confirmed newest first by request counter and position', () => {
    // The archiver sends an unconfirmed batch oldest first too — by the account's request
    // counter, then the position within it; the history reverses that, last pull first
    const server = [
      makePull({ key: 'older-request', id: null, requestNo: 820, batchIndex: 0, rarity: 3, time: 5000 }),
      makePull({ key: 'first', id: null, requestNo: 821, batchIndex: 0, rarity: 3, time: 5000 }),
      makePull({ key: 'last', id: null, requestNo: 821, batchIndex: 9, rarity: 5, time: 5000 }),
    ]
    expect(mergePulls(server, []).map((pull) => pull.key)).toEqual(['last', 'first', 'older-request'])
  })

  it('places a pull the game hasn\'t confirmed ahead of its second\'s confirmed pulls', () => {
    // The archiver stands an absent id at the end of its peers' stretch, as the largest;
    // newest first reverses that, so the unconfirmed pull leads the second
    const server = [
      makePull({ key: 'confirmed', id: '1777245000000166886', rarity: 3, time: 5000 }),
      makePull({ key: 'unconfirmed', id: null, requestNo: 821, batchIndex: 0, rarity: 3, time: 5000 }),
    ]
    expect(mergePulls(server, []).map((pull) => pull.key)).toEqual(['unconfirmed', 'confirmed'])
  })
})

describe('mergeIncremental', () => {
  it('keeps the history\'s pulls and adds the slice\'s new ones', () => {
    const old = makePull({ key: 'old', id: '1', time: 1000 })
    const fresh = makePull({ key: 'fresh', id: '2', time: 2000 })
    expect(mergeIncremental([old], [fresh])).toEqual([fresh, old])
  })

  it('lets the slice replace a history pull by id, so an updated outcome shows', () => {
    const seen = makePull({ key: 'seen', id: '1', time: 1000, result: null })
    const updated = makePull({ key: 'seen', id: '1', time: 1000, result: 'lost' })
    expect(mergeIncremental([seen], [updated])).toEqual([updated])
  })

  it('doesn\'t pile up the boundary record an inclusive since sends back', () => {
    const boundary = makePull({ key: 'boundary', id: '1', time: 1000 })
    const again = makePull({ key: 'boundary', id: '1', time: 1000 })
    expect(mergeIncremental([boundary], [again])).toHaveLength(1)
  })

  it('keeps a history record the game hasn\'t confirmed when the slice sends it back without an id', () => {
    const unkeyed = makePull({ key: 'unkeyed', id: null, time: 1000 })
    const again = makePull({ key: 'unkeyed', id: null, time: 1000 })
    expect(mergeIncremental([unkeyed], [again])).toEqual([unkeyed])
  })

  it('gives an unconfirmed history record way to the slice\'s record once the pull has an id', () => {
    const unkeyed = makePull({ key: 'unkeyed', id: null, time: 1000 })
    const keyed = makePull({ key: 'keyed', id: '9', time: 1000 })
    expect(mergeIncremental([unkeyed], [keyed])).toEqual([keyed])
  })

  it('gives an unconfirmed record way to the slice\'s confirmed copy under a rewritten time', () => {
    // Confirming replaces the pull's time with the game's own, a little off the capture's; the
    // copy matches on the request counter and its position within it, which the archiver never
    // rewrites, so the pull doesn't double up when the rewrite lands
    const unconfirmed = makePull({ key: 'unconfirmed', id: null, requestNo: 821, batchIndex: 3, time: 1000 })
    const confirmed = makePull({ key: 'confirmed', id: '9', requestNo: 821, batchIndex: 3, time: 46000 })
    expect(mergeIncremental([unconfirmed], [confirmed])).toEqual([confirmed])
  })

  it('keeps twin pulls of one batch that share banner, item and time', () => {
    const twinA = makePull({ key: 'a', id: null, time: 1000 })
    const twinB = makePull({ key: 'b', id: null, time: 1000 })
    expect(mergeIncremental([twinA, twinB], [])).toHaveLength(2)
  })

  it('lets a placeholder give way once a slice record confirms it', () => {
    const placeholder = makePull({ key: 'placeholder-0-0', id: null, optimistic: true, time: Date.now() - 10 * 1000 })
    const server = makePull({ key: 'id-1', time: Date.now() - 5 * 1000 })
    expect(mergeIncremental([placeholder], [server])).toEqual([server])
  })

  it('keeps a placeholder no slice record has confirmed yet', () => {
    const placeholder = makePull({ key: 'placeholder-0-0', id: null, optimistic: true, itemId: 999999, time: Date.now() - 10 * 1000 })
    const older = makePull({ key: 'older', id: '1', time: 1000 })
    const newer = makePull({ key: 'newer', id: '2', time: Date.now() - 30 * 1000 })
    expect(mergeIncremental([placeholder, older], [newer])).toEqual([placeholder, newer, older])
  })
})

describe('sinceSeconds', () => {
  it('is the newest record\'s time in whole seconds', () => {
    const pulls = [makePull({ time: 1777245000999 }), makePull({ time: 1777244000000 })]
    expect(sinceSeconds(pulls)).toBe(1777245000)
  })

  it('skips placeholders, whose capture clocks run ahead of the archiver\'s records', () => {
    const pulls = [
      makePull({ optimistic: true, time: 1777245000999 }),
      makePull({ time: 1777244000500 }),
    ]
    expect(sinceSeconds(pulls)).toBe(1777244000)
  })

  it('is null while the history holds a pull the game hasn\'t confirmed', () => {
    // The archiver rewrites an unconfirmed pull when it confirms it — its id and its own time
    // replace the capture's — and the rewrite can land before the watermark, so a watermark at
    // or past the unconfirmed pull would skip the very record that corrects it
    const pulls = [
      makePull({ key: 'newer', time: 1777245000000 }),
      makePull({ key: 'unconfirmed', id: null, requestNo: 821, batchIndex: 3, time: 1777244000000 }),
    ]
    expect(sinceSeconds(pulls)).toBeNull()
  })

  it('is null when the history holds only placeholders', () => {
    expect(sinceSeconds([makePull({ optimistic: true })])).toBeNull()
    expect(sinceSeconds([])).toBeNull()
  })
})

describe('withPity', () => {
  it('counts each pull from its pool\'s last 5★, the pull itself included', () => {
    // The history arrives newest first
    const pulls = [
      makePull({ key: 'five', rarity: 5, time: 5000 }),
      makePull({ key: 'four', rarity: 4, time: 4000 }),
      makePull({ key: 'three', rarity: 3, time: 3000 }),
      makePull({ key: 'two', rarity: 3, time: 2000 }),
      makePull({ key: 'one', rarity: 3, time: 1000 }),
    ]
    // The 5★ lands on the fifth pull; the ones before it climb one at a time
    expect(withPity(pulls).map((pull) => pull.pity)).toEqual([5, 4, 3, 2, 1])
  })

  it('counts a batch\'s same-timestamped pulls in the order they happened', () => {
    // A 10-pull shares one timestamp; the history arrives canonically ordered — newest first,
    // ids descending within the batch — so walking it backwards counts the batch oldest first
    const pulls = [
      makePull({ key: 'last', id: '1777245000000166890', rarity: 3, time: 5000 }),
      makePull({ key: 'middle', id: '1777245000000166888', rarity: 3, time: 5000 }),
      makePull({ key: 'first', id: '1777245000000166886', rarity: 3, time: 5000 }),
    ]
    const pityOf = new Map(withPity(pulls).map((pull) => [pull.key, pull.pity]))
    expect(pityOf.get('first')).toBe(1)
    expect(pityOf.get('middle')).toBe(2)
    expect(pityOf.get('last')).toBe(3)
  })

  it('counts a batch the game hasn\'t confirmed in the order it happened too', () => {
    // An unconfirmed batch arrives newest first by request counter and position within it;
    // walking it backwards still counts the batch oldest first, so a 5★ and a 4★ land on
    // the counters they truly did
    const pulls = [
      makePull({ key: 'last', id: null, requestNo: 821, batchIndex: 9, rarity: 3, time: 5000 }),
      makePull({ key: 'four', id: null, requestNo: 821, batchIndex: 2, rarity: 4, time: 5000 }),
      makePull({ key: 'five', id: null, requestNo: 821, batchIndex: 1, rarity: 5, time: 5000 }),
      makePull({ key: 'first', id: null, requestNo: 821, batchIndex: 0, rarity: 3, time: 5000 }),
    ]
    const counted = withPity(pulls)
    const pityOf = new Map(counted.map((pull) => [pull.key, pull.pity]))
    const fourStarPityOf = new Map(counted.map((pull) => [pull.key, pull.fourStarPity]))
    expect(pityOf.get('first')).toBe(1)
    expect(pityOf.get('five')).toBe(2)
    // The 4★ climbs from the 5★'s reset, not from the batch's start
    expect(fourStarPityOf.get('five')).toBe(2)
    expect(fourStarPityOf.get('four')).toBe(1)
    expect(fourStarPityOf.get('last')).toBe(1)
  })

  it('counts each pool\'s pity on its own', () => {
    const pulls = [
      makePull({ key: 'a-third', rarity: 4, time: 3000 }),
      makePull({ key: 'b-first', gachaId: 3116, gachaType: 12, rarity: 3, time: 2500 }),
      makePull({ key: 'a-second', rarity: 3, time: 2000 }),
      makePull({ key: 'a-first', rarity: 5, time: 1000 }),
    ]
    const pityOf = new Map(withPity(pulls).map((pull) => [pull.key, pull.pity]))
    // a's 5★ reset its pool's count; b's first pull starts its own pool's at one
    expect(pityOf.get('a-first')).toBe(1)
    expect(pityOf.get('a-second')).toBe(1)
    expect(pityOf.get('a-third')).toBe(2)
    expect(pityOf.get('b-first')).toBe(1)
  })

  it('counts pulls across concurrently running banners of one pool together', () => {
    // Two character events ran side by side: pulls on either climb the same pool's counter,
    // and either banner's 5★ resets it — the Aha pulls climb Silver Wolf's pity and vice versa
    const pulls = [
      makePull({ key: 'five-on-b', gachaId: 2143, rarity: 5, time: 5000 }),
      makePull({ key: 'a-third', gachaId: 2142, rarity: 3, time: 4000 }),
      makePull({ key: 'b-second', gachaId: 2143, rarity: 3, time: 3000 }),
      makePull({ key: 'a-second', gachaId: 2142, rarity: 3, time: 2000 }),
      makePull({ key: 'five-on-a', gachaId: 2142, rarity: 5, time: 1000 }),
    ]
    const pityOf = new Map(withPity(pulls).map((pull) => [pull.key, pull.pity]))
    expect(pityOf.get('five-on-a')).toBe(1)
    expect(pityOf.get('a-second')).toBe(1)
    expect(pityOf.get('b-second')).toBe(2)
    expect(pityOf.get('a-third')).toBe(3)
    expect(pityOf.get('five-on-b')).toBe(4)
  })

  it('counts 4★ pity from the pool\'s last 4★ or better, capped by the ten-pull guarantee', () => {
    // The history arrives newest first; a stretch of nine 3★ between two 4★s climbs to the
    // guarantee's ten, and the 4★ that ends it restarts the climb
    const pulls = [
      makePull({ key: 'ten', rarity: 4, time: 11000 }),
      ...Array.from({ length: 9 }, (_, i) => makePull({ key: `three-${i}`, rarity: 3, time: 10000 - i * 100 })),
      makePull({ key: 'four', rarity: 4, time: 9000 }),
    ]
    const pityOf = new Map(withPity(pulls).map((pull) => [pull.key, pull.fourStarPity]))
    expect(pityOf.get('four')).toBe(1)
    expect(pityOf.get('three-8')).toBe(1)
    expect(pityOf.get('three-0')).toBe(9)
    expect(pityOf.get('ten')).toBe(10)
  })

  it('resets 4★ pity on a 5★ too', () => {
    const pulls = [
      makePull({ key: 'five', rarity: 5, time: 3000 }),
      makePull({ key: 'three-2', rarity: 3, time: 2000 }),
      makePull({ key: 'three-1', rarity: 3, time: 1000 }),
    ]
    const pityOf = new Map(withPity(pulls).map((pull) => [pull.key, pull.fourStarPity]))
    expect(pityOf.get('three-1')).toBe(1)
    expect(pityOf.get('three-2')).toBe(2)
    expect(pityOf.get('five')).toBe(3)
  })

  it('counts each pool\'s 4★ pity on its own', () => {
    const pulls = [
      makePull({ key: 'a-third', rarity: 3, time: 4000 }),
      makePull({ key: 'b-four', gachaId: 3116, gachaType: 12, rarity: 4, time: 3500 }),
      makePull({ key: 'a-second', rarity: 3, time: 3000 }),
      makePull({ key: 'a-four', rarity: 4, time: 2000 }),
    ]
    const pityOf = new Map(withPity(pulls).map((pull) => [pull.key, pull.fourStarPity]))
    // b's 4★ resets only its own pool's count; a's keeps climbing past it
    expect(pityOf.get('a-four')).toBe(1)
    expect(pityOf.get('a-second')).toBe(1)
    expect(pityOf.get('b-four')).toBe(1)
    expect(pityOf.get('a-third')).toBe(2)
  })

  it('keeps the order the history arrives in', () => {
    const pulls = [makePull({ key: 'newer', time: 2000 }), makePull({ key: 'older', time: 1000 })]
    expect(withPity(pulls).map((pull) => pull.key)).toEqual(['newer', 'older'])
  })
})

describe('warpStats', () => {
  it('counts the pulls by rarity', () => {
    const pulls = [
      makeCounted({ key: 'five-1', rarity: 5 }),
      makeCounted({ key: 'five-2', rarity: 5 }),
      makeCounted({ key: 'four', rarity: 4 }),
      makeCounted({ key: 'three', rarity: 3 }),
    ]
    const stats = warpStats(pulls)
    expect(stats.total).toBe(4)
    expect(stats.fiveStars).toBe(2)
    expect(stats.fourStars).toBe(1)
  })

  it('averages the pity each rarity landed on', () => {
    const pulls = [
      makeCounted({ key: 'five-1', rarity: 5, pity: 70, fourStarPity: 6 }),
      makeCounted({ key: 'five-2', rarity: 5, pity: 40, fourStarPity: 9 }),
      makeCounted({ key: 'four-1', rarity: 4, pity: 10, fourStarPity: 10 }),
      makeCounted({ key: 'four-2', rarity: 4, pity: 4, fourStarPity: 4 }),
    ]
    const stats = warpStats(pulls)
    expect(stats.avgFiveStarPity).toBe(55)
    // The 4★ average reads each 4★'s own counter, not its 5★ pity — which would pass ten
    expect(stats.avgFourStarPity).toBe(7)
  })

  it('leaves an average null when the set holds no pull of its rarity', () => {
    const stats = warpStats([makeCounted({ key: 'four', rarity: 4, pity: 3, fourStarPity: 3 })])
    expect(stats.avgFiveStarPity).toBeNull()
    expect(stats.avgFourStarPity).toBe(3)
  })

  it('takes the win rate over the decided 50/50s, guaranteed 5★s and other rarities left out', () => {
    const pulls = [
      makeCounted({ key: 'won', rarity: 5, result: 'won' }),
      makeCounted({ key: 'guaranteed', rarity: 5, result: 'guaranteed' }),
      makeCounted({ key: 'lost', rarity: 5, result: 'lost' }),
      makeCounted({ key: 'unknown', rarity: 5, result: null }),
      makeCounted({ key: 'four-won', rarity: 4, result: 'won' }),
    ]
    // One win over one decided flip — the guaranteed 5★, the unknown outcome and the 4★ sit out
    expect(warpStats(pulls).fiftyFiftyWinRate).toBe(0.5)
  })

  it('leaves the win rate null when no 50/50 is decided', () => {
    const pulls = [
      makeCounted({ key: 'guaranteed', rarity: 5, result: 'guaranteed' }),
      makeCounted({ key: 'unknown', rarity: 5, result: null }),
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

describe('currentFiveStarPityOf', () => {
  it('is how far the pool\'s newest pull has climbed past its last 5★', () => {
    // The history arrives newest first; the pool's current pity is its newest pull's counter
    const pulls = withPity([
      makePull({ key: 'three-2', rarity: 3, time: 3000 }),
      makePull({ key: 'three-1', rarity: 3, time: 2000 }),
      makePull({ key: 'five', rarity: 5, time: 1000 }),
    ])
    expect(currentFiveStarPityOf(pulls, 11)).toBe(2)
  })

  it('stands at zero straight after a 5★', () => {
    const pulls = withPity([
      makePull({ key: 'five', rarity: 5, time: 2000 }),
      makePull({ key: 'three', rarity: 3, time: 1000 }),
    ])
    expect(currentFiveStarPityOf(pulls, 11)).toBe(0)
  })

  it('reads each pool\'s newest pull on its own', () => {
    const pulls = withPity([
      makePull({ key: 'char-second', rarity: 3, time: 4000 }),
      makePull({ key: 'lc-four', gachaId: 3116, gachaType: 12, rarity: 4, time: 3000 }),
      makePull({ key: 'char-first', rarity: 3, time: 2000 }),
      makePull({ key: 'char-five', rarity: 5, time: 1000 }),
    ])
    // The character pool stands at two; the light cone pool at its own one
    expect(currentFiveStarPityOf(pulls, 11)).toBe(2)
    expect(currentFiveStarPityOf(pulls, 12)).toBe(1)
  })

  it('is null when the history holds no pull of the pool', () => {
    const pulls = withPity([makePull({ key: 'char', rarity: 3, time: 1000 })])
    expect(currentFiveStarPityOf(pulls, 12)).toBeNull()
    expect(currentFiveStarPityOf(pulls, null)).toBeNull()
  })
})

describe('collapseThreeStar', () => {
  it('keeps every non-3★ pull and the newest twenty 3★ pulls as rows', () => {
    const pulls = [
      makeCounted({ key: 'four', rarity: 4 }),
      ...Array.from({ length: 25 }, (_, i) => makeCounted({ key: `three-${i}`, rarity: 3 })),
      makeCounted({ key: 'five', rarity: 5 }),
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
      ...Array.from({ length: 21 }, (_, i) => makeCounted({ key: `three-${i}`, rarity: 3, time: 30000 - i, pity: 21 - i })),
      makeCounted({ key: 'four', rarity: 4, time: 9000, pity: 1 }),
      ...Array.from({ length: 3 }, (_, i) => makeCounted({ key: `old-${i}`, rarity: 3, time: 8000 - i * 1000, pity: 3 - i })),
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
    const pulls = Array.from({ length: 20 }, (_, i) => makeCounted({ key: `three-${i}`, rarity: 3 }))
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
