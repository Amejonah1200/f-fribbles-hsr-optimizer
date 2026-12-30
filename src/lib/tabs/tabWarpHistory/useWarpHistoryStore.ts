import gameData from 'data/game_data.json' with { type: 'json' }
import { createTabAwareStore } from 'lib/stores/infrastructure/createTabAwareStore'

export type WarpPullResult = 'won' | 'lost' | 'guaranteed'

export type WarpHistoryPull = {
  /** React key: stable across fetches and confirmations — the rowid holds when the history
   * gives a live pull its id, so a row doesn't remount, and its entrance animation doesn't
   * restart, when the record is rewritten */
  key: string,
  /** The game's id for the pull, null while the game's history hasn't confirmed it */
  id: string | null,
  /** The warp type the archiver numbers pools with: 1, 2, 11, 12, 21, 22 */
  gachaType: number,
  /** The banner the pull was made on */
  gachaId: number,
  itemId: number,
  /** Resolved from the bundled game data — the wire carries bare item ids */
  name: string,
  /** Resolved from the bundled game data; 0 for an item the data doesn't know */
  rarity: number,
  /** When the pull was made, epoch ms */
  time: number,
  /** The account's warp request counter for a pull seen live, null where there's none */
  requestNo: number | null,
  /** Where the pull came in its request, 0 for a single pull */
  batchIndex: number,
  /** The pity counter the pull was made at — the 4★ counter for a 4★, the 5★ counter otherwise —
   * as the archiver computes it; null when it hasn't */
  pity: number | null,
  /** The pull's database rowid, what corrections are pinned to; null for one not kept yet */
  row: number | null,
  /** How a 4 or 5 star on a rate-up banner turned out, when known */
  result: WarpPullResult | null,
  /** A correction is pinned to this pull, at or after its row, so its pity and result are the
   * user's */
  corrected: boolean,
}

/** What a GachaResult event carries, as the scanner's websocket sends it */
export type GachaResultData = {
  banner_id: number | string,
  banner_type: 'Character' | 'LightCone' | 'Standard',
  pull_results: string[],
}

/** The pools in the order the archiver lists them (its Pool::ALL), by warp type */
export const POOL_GACHA_TYPES: number[] = [11, 12, 1, 21, 22, 2]

/** Which pool a banner belongs to by its id, numbered as the archiver numbers them */
export function poolOfGachaId(gachaId: number): number | null {
  if (gachaId === 1001) return 1
  if (gachaId === 4001) return 2
  if (gachaId >= 2000 && gachaId <= 2999) return 11
  if (gachaId >= 3000 && gachaId <= 3999) return 12
  if (gachaId >= 5000 && gachaId <= 5999) return 21
  if (gachaId >= 6000 && gachaId <= 6999) return 22
  return null
}

/** Whether the banner belongs to a light cone pool — the 3000s and the collab light cones' 6000s */
export function isLightConeBanner(gachaId: number): boolean {
  const pool = poolOfGachaId(gachaId)
  return pool === 12 || pool === 22
}

// ---- Game data ----

/** What the optimizer's game data knows of a warp item. The wire carries bare ids — the pool, the
 * item's name and rarity are the client's to resolve, from the game data it bundles */
function knownItem(itemId: number): { name: string, rarity: number } | null {
  const id = String(itemId)
  const characters = gameData.characters as Record<string, { name: string, rarity: number }>
  if (characters[id]) return { name: characters[id].name, rarity: characters[id].rarity }
  const lightCones = gameData.lightCones as Record<string, { name: string, rarity: number }>
  if (lightCones[id]) return { name: lightCones[id].name, rarity: lightCones[id].rarity }
  return null
}

/** Whether the optimizer's game data knows this warp item as a light cone */
export function isLightCone(itemId: number): boolean {
  const lightCones = gameData.lightCones as Record<string, unknown>
  return lightCones[String(itemId)] != null
}

// ---- The pull record ----

/** One record of GET /accounts/{uid}/gacha/pulls — pure ids plus the facts only the server can
 * compute; the pool, the item's name and rarity are resolved client-side */
type WarpPullRecord = {
  /** The pull's game id, null while the game's history hasn't confirmed it */
  id: string | null,
  uid: number,
  gacha_type: number,
  gacha_id: number,
  item_id: number,
  /** RFC 3339 in UTC */
  time: string,
  /** The account's warp request counter for a pull seen live; null where there's none */
  request_no: number | null,
  /** Where the pull came in its request, 0 for a single pull */
  batch_index: number,
  /** The pity counter the pull was made at — the 4★ counter for a 4★, the 5★ counter otherwise */
  pity: number | null,
  /** The pull's database rowid, what corrections are pinned to; null for one not kept yet */
  row: number | null,
  result: WarpPullResult | null,
  /** A correction is pinned to this pull, so its pity and result are the user's */
  corrected: boolean,
}

/** The pulls in the archiver's JSON history. The archiver serves them newest first, in its own
 * canonical order — the order the tab reads them in, so the client never sorts */
export function parsePullsJson(body: unknown): WarpHistoryPull[] {
  if (!Array.isArray(body)) {
    throw new Error('the archiver\'s history is not a list of pulls')
  }
  const pulls: WarpHistoryPull[] = []
  for (const entry of body) {
    const record = entry as Partial<WarpPullRecord> | null | undefined
    const gachaType = record?.gacha_type
    const gachaId = record?.gacha_id
    const itemId = record?.item_id
    const time = typeof record?.time === 'string' ? Date.parse(record.time) : Number.NaN
    const readable = typeof gachaType === 'number'
      && typeof gachaId === 'number'
      && typeof itemId === 'number'
      && !Number.isNaN(time)
    if (!readable) continue // An unreadable record, skipped as the CSV reader skips unreadable rows

    const id = typeof record?.id === 'string' && record.id !== '' ? record.id : null
    const requestNo = typeof record?.request_no === 'number' ? record.request_no : null
    const batchIndex = typeof record?.batch_index === 'number' ? record.batch_index : 0
    const pity = typeof record?.pity === 'number' ? record.pity : null
    const row = typeof record?.row === 'number' ? record.row : null
    const result = record?.result
    const known = knownItem(itemId)
    pulls.push({
      // Keys stay put across fetches and confirmations, so a row doesn't remount — and its
      // entrance animation doesn't restart — when the record is rewritten: the rowid holds when
      // the history gives a live pull its id, and a pull not kept yet falls back to what the
      // archiver's confirmation never rewrites
      key: row != null
        ? `row-${row}`
        : id != null
        ? `id-${id}`
        : `pull-${gachaId}-${itemId}-${requestNo ?? 'x'}-${batchIndex}-${time}`,
      id,
      gachaType,
      gachaId,
      itemId,
      name: known?.name ?? `#${itemId}`,
      rarity: known?.rarity ?? 0,
      time,
      requestNo,
      batchIndex,
      pity,
      row,
      result: result === 'won' || result === 'lost' || result === 'guaranteed' ? result : null,
      corrected: record?.corrected === true,
    })
  }
  return pulls
}

// ---- The account's warp standing ----

/** One pool of the standing GET /accounts/{uid}/gacha reports, as its JSON sends it */
type GachaPoolRecord = {
  gacha_type: number,
  pity5: number,
  pity4: number,
  guarantee5: boolean | null,
  guarantee4: boolean | null,
  total: number,
  count5: number,
  count4: number,
  avg_pity5: number | null,
  avg_pity4: number | null,
  won5: number,
  lost5: number,
  won4: number,
  lost4: number,
}

/** How one warp type's warps stand, as the archiver's standing reports it — of the pool, not the
 * banner: banners of the type running at once share one pity counter */
export type WarpPoolStats = {
  /** Pulls since the pool's last 5★ */
  pity5: number,
  /** Pulls since the pool's last 4★ */
  pity4: number,
  /** Whether the next 5★ is known to be featured; null when it isn't known either way */
  guarantee5: boolean | null,
  /** Whether the next 4★ is known to be featured; null when it isn't known either way */
  guarantee4: boolean | null,
  /** The pool's pull count */
  total: number,
  /** Every 5★ pulled */
  count5: number,
  /** Every 4★ pulled */
  count4: number,
  /** The pity the pool's 5★s came at, averaged; null when it holds no 5★ */
  avgPity5: number | null,
  /** The pity the pool's 4★s came at, averaged; null when it holds no 4★ */
  avgPity4: number | null,
  /** The 50/50 record for the 5★s — won and lost, guaranteed ones and unknowns left out */
  won5: number,
  lost5: number,
  /** The same for a banner's rate-up 4★s */
  won4: number,
  lost4: number,
}

/** The account's warp standing, as GET /accounts/{uid}/gacha answers it */
export type WarpGacha = {
  /** How each warp type's warps stand, by warp type */
  pools: Record<number, WarpPoolStats>,
  /** Live pulls waiting for the history to confirm */
  unconfirmed: number,
  /** The account's warp request counter as of the latest pull seen live */
  requestCounter: number | null,
}

function nonNegativeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function triState(value: unknown): boolean | null {
  return value === true ? true : value === false ? false : null
}

function average(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Reads the account's warp standing. The route never 404s — an account with no warps on record
 * stands at nothing, which is an answer */
export function parseGacha(body: unknown): WarpGacha {
  const record = body as { pools?: unknown, unconfirmed?: unknown, request_counter?: unknown } | null | undefined
  if (record == null || typeof record !== 'object' || !Array.isArray(record.pools)) {
    throw new Error('the archiver\'s gacha answer is not a standing')
  }
  const pools: Record<number, WarpPoolStats> = {}
  for (const entry of record.pools) {
    const pool = entry as Partial<GachaPoolRecord> | null | undefined
    if (typeof pool?.gacha_type !== 'number') continue
    pools[pool.gacha_type] = {
      pity5: nonNegativeCount(pool.pity5),
      pity4: nonNegativeCount(pool.pity4),
      guarantee5: triState(pool.guarantee5),
      guarantee4: triState(pool.guarantee4),
      total: nonNegativeCount(pool.total),
      count5: nonNegativeCount(pool.count5),
      count4: nonNegativeCount(pool.count4),
      avgPity5: average(pool.avg_pity5),
      avgPity4: average(pool.avg_pity4),
      won5: nonNegativeCount(pool.won5),
      lost5: nonNegativeCount(pool.lost5),
      won4: nonNegativeCount(pool.won4),
      lost4: nonNegativeCount(pool.lost4),
    }
  }
  return {
    pools,
    unconfirmed: nonNegativeCount(record.unconfirmed),
    requestCounter: typeof record.request_counter === 'number' ? record.request_counter : null,
  }
}

// ---- Banners ----

/** What the warp history filter reads of each banner the archiver's database knows */
export type WarpBanner = {
  title: string,
  /** When the banner began, epoch ms; null for one pieced together without dates, or an unreadable date */
  begin: number | null,
  /** When the banner ends, epoch ms; null when the archiver has no end for it — a banner missing
   * either date can't be told whether it runs now */
  end: number | null,
  /** The item the banner's art is filed under — the 5 star it features; null when none is known */
  artItem: number | null,
}

/** The banners the archiver's database knows, as GET /info/banners sends them */
export function parseBanners(body: unknown): Record<number, WarpBanner> {
  if (!Array.isArray(body)) {
    throw new Error('the archiver\'s banner list is not a list of banners')
  }
  const banners: Record<number, WarpBanner> = {}
  for (const entry of body) {
    const record = entry as { gacha_id?: unknown, title?: unknown, begin?: unknown, end?: unknown, art_item?: unknown } | null | undefined
    if (typeof record?.gacha_id !== 'number' || typeof record.title !== 'string') continue
    const begin = typeof record.begin === 'string' ? Date.parse(record.begin) : Number.NaN
    const end = typeof record.end === 'string' ? Date.parse(record.end) : Number.NaN
    banners[record.gacha_id] = {
      title: record.title,
      begin: Number.isNaN(begin) ? null : begin,
      end: Number.isNaN(end) ? null : end,
      artItem: typeof record.art_item === 'number' ? record.art_item : null,
    }
  }
  return banners
}

// ---- Banner art ----

/** One layer of a banner's art, as the art manifest sends it */
export type BannerArtLayer = {
  /** The layer's file at the art's source — an absolute url, as the manifest links it */
  url: string,
  /** Which layer of the scene it is: backdrop, avatar, front, tab or tab_selected */
  layer: string,
  /** The layer's box on the manifest's shared square canvas, as [x, y, w, h] */
  rect: [number, number, number, number],
}

/** A banner's art manifest, as GET /info/banners/{id}/art sends it */
export type BannerArt = {
  /** The scene's composited layers, in the manifest's order — backdrop first, front last */
  layers: BannerArtLayer[],
  /** The tab layer's url — the banner's ticket on the warp screen's tabs, whole rather than a
   * piece of the canvas; null when the manifest has none */
  tab: string | null,
  /** The gradient behind the layers, each end an [r, g, b, a] in 0..1; null when there is none */
  surface: { start: number[], end: number[] } | null,
}

/** The layers a card composites into the scene. The warp screen's tab emblems (tab,
 * tab_selected) have no place on a history card — the tab is kept apart, for the rows' backdrop */
const COMPOSITED_BANNER_LAYERS = ['backdrop', 'avatar', 'front']

/** Four numbers, as the manifest's rects and gradient ends arrive */
function isNumberQuad(value: unknown): value is number[] {
  return Array.isArray(value)
    && value.length === 4
    && value.every((n) => typeof n === 'number')
}

export function parseBannerArt(body: unknown): BannerArt {
  const manifest = body as { layers?: unknown, surface?: unknown } | null | undefined
  if (manifest == null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('the archiver\'s banner art is not a manifest')
  }
  const layers: BannerArtLayer[] = []
  let tab: string | null = null
  if (Array.isArray(manifest.layers)) {
    for (const entry of manifest.layers) {
      const layer = entry as { url?: unknown, layer?: unknown, rect?: unknown } | null | undefined
      if (typeof layer?.url !== 'string' || typeof layer.layer !== 'string') continue
      // The tab layer is the banner's whole ticket, not a piece of the canvas — kept apart from
      // the composited scene, for the pull rows' Result column backdrop
      if (layer.layer === 'tab') {
        if (tab == null) tab = layer.url
        continue
      }
      if (!COMPOSITED_BANNER_LAYERS.includes(layer.layer) || !isNumberQuad(layer.rect)) continue
      layers.push({ url: layer.url, layer: layer.layer, rect: layer.rect as [number, number, number, number] })
    }
  }
  const surfaceRecord = manifest.surface as { fill?: unknown } | null | undefined
  const fill = surfaceRecord?.fill as { start?: unknown, end?: unknown } | null | undefined
  const surface = fill != null && isNumberQuad(fill.start) && isNumberQuad(fill.end)
    ? { start: fill.start, end: fill.end }
    : null
  return { layers, tab, surface }
}

// ---- The reveal walk ----

/** Entrance animation timings for pulls a GachaResult event just announced: the batch reveals one
 * row at a time, oldest first, this many milliseconds apart; when the reveal reaches a 5★ the
 * batch pauses this long before the 5★ shows itself, and the pulls after it wait out the pause
 * too — so a 5★ anywhere in the batch reveals in the middle of the sequence, not tacked on last */
const REVEAL_STEP_MS = 100
const FIVE_STAR_REVEAL_MS = 2000

/** How long after a GachaResult event its pulls can still be recognized in a fetch — the capture
 * and the event share a clock, to within the seconds a confirmation's rewrite may shift them */
const REVEAL_MATCH_WINDOW_MS = 2 * 60 * 1000

/** How many recent GachaResult events' signatures are kept */
const REVEAL_MAX_BATCHES = 10

/** A GachaResult event's signature, kept briefly so the pulls it announced can be recognized in
 * the fetch that follows — purely presentational, never shown as pulls of their own */
export type RecentBatch = {
  gachaId: number,
  itemIds: Set<number>,
  seenAt: number,
}

/** The keys of the pulls that just arrived — server pulls the previous fetch didn't hold, matching
 * a recent GachaResult event — mapped to their stagger within the batch's reveal walk. The walk
 * reveals a batch oldest first, by the position within the request the pulls arrived in, and
 * pauses at the batch's 5★ so it reveals mid-sequence rather than last. A pull two events could
 * claim goes to the more recent one */
export function matchReveals(
  server: WarpHistoryPull[],
  previousKeys: Set<string>,
  batches: RecentBatch[],
  now: number,
): Record<string, number> {
  const delays: Record<string, number> = {}
  const claimed = new Set<string>()
  // The events are kept newest first, and the newest one's claim on a pull wins
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]
    if (now - batch.seenAt > REVEAL_MATCH_WINDOW_MS) continue
    const matched = server.filter((pull) =>
      !previousKeys.has(pull.key)
      && !claimed.has(pull.key)
      && pull.gachaId === batch.gachaId
      && batch.itemIds.has(pull.itemId)
      && Math.abs(pull.time - batch.seenAt) <= REVEAL_MATCH_WINDOW_MS
    )
    if (matched.length === 0) continue
    // The walk reveals the batch oldest first — by the position within the request, which the
    // server's newest-first order has reversed
    const ordered = [...matched].sort((a, b) => a.batchIndex - b.batchIndex)
    const fiveStarAt = ordered.findIndex((pull) => pull.rarity === 5)
    ordered.forEach((pull, position) => {
      claimed.add(pull.key)
      const pause = fiveStarAt >= 0 && position >= fiveStarAt ? FIVE_STAR_REVEAL_MS : 0
      delays[pull.key] = position * REVEAL_STEP_MS + pause
    })
  }
  return delays
}

// ---- Views over the record ----

/** Banners the history has under the given pool. A null pool means every pool */
export function availableBanners(pulls: WarpHistoryPull[], pool: number | null): number[] {
  const banners = new Set<number>()
  for (const pull of pulls) {
    if (pool == null || pull.gachaType === pool) banners.add(pull.gachaId)
  }
  return [...banners].sort((a, b) => a - b)
}

/** The banners the history has, newest first: by when each began, falling back to the banner's
 * oldest pull when the archiver has no date for it (banners it doesn't know, or knows without
 * dates), then by banner id. The banner switch lays its pills out in this order */
export function bannerTimeline(pulls: WarpHistoryPull[], banners: Record<number, WarpBanner> | null): number[] {
  const oldestPull = new Map<number, number>()
  for (const pull of pulls) {
    const seen = oldestPull.get(pull.gachaId)
    if (seen == null || pull.time < seen) oldestPull.set(pull.gachaId, pull.time)
  }
  const beganAt = (gachaId: number) => banners?.[gachaId]?.begin ?? oldestPull.get(gachaId) ?? 0
  return [...oldestPull.keys()].sort((a, b) => beganAt(b) - beganAt(a) || b - a)
}

/** The banners running right now, per the archiver's dates, by banner id. The standard and
 * departure warps run between banners and carry no end, so the date window leaves them out on
 * its own. Collab banners carry no end until the reliquary learns one, so every collab whose
 * begin has arrived counts as running; once the reliquary knows an end, the date window takes
 * over and retires it like any other */
export function currentBannerIds(banners: Record<number, WarpBanner> | null): number[] {
  if (banners == null) return []
  const now = Date.now()
  return Object.entries(banners)
    .filter(([idText, banner]) => {
      if (banner.begin == null || banner.begin > now) return false
      if (banner.end != null) return now <= banner.end
      // A collab banner runs until the reliquary learns its end date
      const pool = poolOfGachaId(Number(idText))
      return pool === 21 || pool === 22
    })
    .map(([id]) => Number(id))
    .sort((a, b) => a - b)
}

/** What a set of pulls adds up to: how many there are by rarity, the pity each rarity landed
 * on, and how the rate-up 50/50s went */
export type WarpStats = {
  /** Every pull in the set */
  total: number,
  fiveStars: number,
  fourStars: number,
  /** The pity the set's 5★s landed on, averaged — each a 5★ pull's own counter; null when the
   * set decides nothing for it */
  avgFiveStarPity: number | null,
  /** The pity the set's 4★s landed on, averaged — each a 4★ pull's own counter, climbed from the
   * pool's last 4★ or better, so none passes ten; null when the set decides nothing for it */
  avgFourStarPity: number | null,
  /** The share of decided 50/50s won — wins over wins plus losses, the guaranteed 5★s, not
   * coin flips, left out; null when the set decides no 50/50 */
  fiftyFiftyWinRate: number | null,
}

/** Adds a set of pulls up into its stats — the active pool's, narrowed by the banner pick. The
 * pity each rarity reads is the pull's own, as the archiver computed it: a 5★ pull's counter is
 * the 5★ counter it landed on, a 4★ pull's is its 4★ counter */
export function warpStats(pulls: WarpHistoryPull[]): WarpStats {
  let fiveStars = 0
  let fourStars = 0
  let fiveStarPity = 0
  let fiveStarsCounted = 0
  let fourStarPity = 0
  let fourStarsCounted = 0
  let won = 0
  let lost = 0
  for (const pull of pulls) {
    if (pull.rarity === 5) {
      fiveStars += 1
      if (pull.pity != null) {
        fiveStarPity += pull.pity
        fiveStarsCounted += 1
      }
      // The 50/50 only exists on a 5★, so only 5★ outcomes decide the win rate
      if (pull.result === 'won') won += 1
      else if (pull.result === 'lost') lost += 1
    } else if (pull.rarity === 4) {
      fourStars += 1
      if (pull.pity != null) {
        fourStarPity += pull.pity
        fourStarsCounted += 1
      }
    }
  }
  const decided = won + lost
  return {
    total: pulls.length,
    fiveStars,
    fourStars,
    avgFiveStarPity: fiveStarsCounted > 0 ? fiveStarPity / fiveStarsCounted : null,
    avgFourStarPity: fourStarsCounted > 0 ? fourStarPity / fourStarsCounted : null,
    fiftyFiftyWinRate: decided > 0 ? won / decided : null,
  }
}

// 3★ items make up most of a history, so only the newest ones stay as rows; each older stretch of
// 3★ pulls folds into a marker at its spot in the timeline, showing how many were missed
const MAX_VISIBLE_THREE_STAR = 20

/** A stretch of consecutive 3★ pulls, folded into a single marker row */
export type ThreeStarRun = {
  /** The time of the run's newest pull */
  time: number,
  count: number,
  /** The pity of the run's newest pull — the marker stands in for the stretch up to it */
  pity: number | null,
}

/** One row of a pool's table: a pull, or a run of folded 3★ pulls */
export type PullLine = { kind: 'pull', pull: WarpHistoryPull } | { kind: 'run', run: ThreeStarRun }

/** Lays out a pool's newest-first pulls: the newest 20 3★ stay as rows, older runs fold into markers */
export function collapseThreeStar(pulls: WarpHistoryPull[]): PullLine[] {
  const lines: PullLine[] = []
  let keptThreeStar = 0
  let run: ThreeStarRun | null = null

  const closeRun = () => {
    if (run) {
      lines.push({ kind: 'run', run })
      run = null
    }
  }

  for (const pull of pulls) {
    if (pull.rarity === 3) {
      if (keptThreeStar < MAX_VISIBLE_THREE_STAR) {
        closeRun()
        keptThreeStar += 1
        lines.push({ kind: 'pull', pull })
        continue
      }
      run = run ? { time: run.time, count: run.count + 1, pity: run.pity } : { time: pull.time, count: 1, pity: pull.pity }
      continue
    }
    closeRun()
    lines.push({ kind: 'pull', pull })
  }
  closeRun()
  return lines
}

// ---- The store ----

/** The archiver's error answer — a status code and a JSON body saying why — as a message */
async function archiverError(response: Response): Promise<string> {
  const detail = (await response.text()).trim()
  if (detail === '') return `the archiver answered ${response.status}`
  try {
    const parsed: unknown = JSON.parse(detail)
    if (parsed != null && typeof parsed === 'object') {
      const message = (parsed as { error?: unknown }).error
      if (typeof message === 'string' && message !== '') return `the archiver answered ${response.status}: ${message}`
    }
  } catch {
    // Not the JSON error body — the raw detail stands in
  }
  return `the archiver answered ${response.status}: ${detail}`
}

type WarpHistoryState = {
  /** The account's pulls, newest first, exactly as the archiver serves them */
  pulls: WarpHistoryPull[],
  /** The account's warp standing — the pools' pity and the record's counts; null until read */
  gacha: WarpGacha | null,
  loading: boolean,
  error: string | null,
  /** The keys of the pulls that just arrived, mapped to their stagger within the reveal walk —
   * presentational, set when a fetch lands pulls a recent GachaResult announced */
  revealingKeys: Record<string, number>,
  /** What the archiver's database knows of each banner, by banner id; null until fetched */
  banners: Record<number, WarpBanner> | null,
  /** The pool the tab shows, as null until the history arrives or a pool is picked */
  activePool: number | null,
  /** The one banner to narrow to, when a specific banner's pulls are picked out */
  bannerFilter: number | null,
  /** Rarities to show pulls of. Empty means every rarity */
  rarityFilter: number[],
}

type WarpHistoryActions = {
  /** Reads the archiver's warp record and the account's warp standing, newest first */
  fetchHistory: (baseUrl: string, uid: number) => Promise<void>,
  /** Keeps the signature of a GachaResult event, so the fetch that follows can recognize the
   * pulls it announced as they arrive and let them animate in */
  noteGachaResult: (data: GachaResultData) => void,
  /** Reads what the archiver's database knows of each banner, for naming them in the filter */
  loadBanners: (baseUrl: string) => Promise<void>,
  /** Drops everything, as when the scanner goes away */
  clear: () => void,
  /** Switches to the given pool, dropping the banner pick if it no longer fits */
  setActivePool: (pool: number | null) => void,
  /** Narrows to the one banner, as null for every banner */
  setBannerFilter: (banner: number | null) => void,
  /** Narrows to the given rarities. Empty means every rarity */
  setRarityFilter: (rarities: number[]) => void,
  /** Back to showing everything */
  clearFilters: () => void,
}

/** Guards against two reads of the record landing out of order: only the newest read's answer
 * is applied, and clearing drops any read in flight */
let fetchToken = 0
let loadingBanners = false

/** The recent GachaResult events' signatures, newest first — kept so the fetch that follows can
 * recognize the pulls they announced as they arrive */
let recentBatches: RecentBatch[] = []

export const useWarpHistoryStore = createTabAwareStore<WarpHistoryState & WarpHistoryActions>((set, get) => ({
  pulls: [],
  gacha: null,
  loading: false,
  error: null,
  revealingKeys: {},
  banners: null,
  activePool: null,
  bannerFilter: null,
  rarityFilter: [],

  fetchHistory: async (baseUrl, uid) => {
    const token = ++fetchToken
    set({ loading: get().pulls.length === 0, error: null })
    try {
      const pullsResponse = await fetch(`${baseUrl}/accounts/${uid}/gacha/pulls?direction=desc`)
      if (!pullsResponse.ok) throw new Error(await archiverError(pullsResponse))
      const server = parsePullsJson(await pullsResponse.json())
      // The standing is a nicety beside the record — a failed read keeps the last one
      let gacha = get().gacha
      try {
        const gachaResponse = await fetch(`${baseUrl}/accounts/${uid}/gacha`)
        if (gachaResponse.ok) gacha = parseGacha(await gachaResponse.json())
      } catch {
        // Keep the last standing
      }
      if (token !== fetchToken) return // A newer read superseded this one
      const previousKeys = new Set(get().pulls.map((pull) => pull.key))
      set({
        pulls: server,
        gacha,
        revealingKeys: matchReveals(server, previousKeys, recentBatches, Date.now()),
        loading: false,
      })
      if (get().banners == null) {
        void get().loadBanners(baseUrl)
      }
    } catch (e) {
      if (token !== fetchToken) return
      set({ loading: false, error: e instanceof Error ? e.message : String(e) })
    }
  },

  noteGachaResult: (data) => {
    const gachaId = Number(data.banner_id)
    recentBatches = [
      {
        gachaId: Number.isFinite(gachaId) ? gachaId : 0,
        itemIds: new Set(data.pull_results.map((itemId) => Number(itemId))),
        seenAt: Date.now(),
      },
      ...recentBatches,
    ].slice(0, REVEAL_MAX_BATCHES)
  },

  loadBanners: async (baseUrl) => {
    if (loadingBanners) return
    loadingBanners = true
    try {
      const response = await fetch(`${baseUrl}/info/banners`)
      if (!response.ok) throw new Error(`the archiver answered ${response.status}`)
      set({ banners: parseBanners(await response.json()) })
    } catch {
      // Best-effort: the filter falls back to naming banners by their id
    } finally {
      loadingBanners = false
    }
  },

  clear: () => {
    // Drop any read in flight, as when the scanner goes away mid-fetch
    fetchToken++
    recentBatches = []
    set({ pulls: [], gacha: null, loading: false, error: null, banners: null, revealingKeys: {} })
  },

  setActivePool: (pool) =>
    set((s) => ({
      activePool: pool,
      bannerFilter: s.bannerFilter != null && availableBanners(s.pulls, pool).includes(s.bannerFilter)
        ? s.bannerFilter
        : null,
    })),

  setBannerFilter: (banner) => set({ bannerFilter: banner }),

  setRarityFilter: (rarities) => set({ rarityFilter: rarities }),

  clearFilters: () => set({ activePool: null, bannerFilter: null, rarityFilter: [] }),
}))
