import gameData from 'data/game_data.json' with { type: 'json' }
import { createTabAwareStore } from 'lib/stores/infrastructure/createTabAwareStore'
import { debounceEffect } from 'lib/utils/frontendUtils'

export type WarpPullResult = 'won' | 'lost' | 'guaranteed'

export type WarpHistoryPull = {
  /** React key: the pull's game id once the history has it, a placeholder key until then */
  key: string,
  /** The game's id for the pull, null while the game's history hasn't caught up */
  id: string | null,
  /** The warp type the archiver numbers pools with: 1, 2, 11, 12, 21, 22 */
  gachaType: number,
  /** The banner the pull was made on */
  gachaId: number,
  itemId: number,
  name: string,
  /** Star rating, 0 while unknown, as with a pull appended from a live event */
  rarity: number,
  /** When the pull was made, epoch ms */
  time: number,
  /** The account's warp request counter for a pull seen live, null otherwise — one of the two
   * keys the archiver orders pulls the game hasn't confirmed by */
  requestNo: number | null,
  /** Where the pull came in its request, 0 for a single pull — the archiver's finer key */
  batchIndex: number,
  /** How a 4 or 5 star on a rate-up banner turned out, when known */
  result: WarpPullResult | null,
  /** Appended from a GachaResult event, waiting for the archiver's own record of it */
  optimistic: boolean,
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

/** The warp type a GachaResult event's banner kind stands for, for ids that say nothing */
const BANNER_TYPE_GACHA_TYPES: Record<string, number> = {
  Character: 11,
  LightCone: 12,
  Standard: 1,
}

// ---- JSON ----

/** One record of GET /accounts/{uid}/pulls — the CSV export's columns, as JSON */
type WarpPullRecord = {
  /** The pull's game id, null while the game hasn't confirmed the pull */
  id: string | null,
  gacha_type: number,
  gacha_id: number,
  item_id: number,
  /** The item's English name, empty when the archiver's data doesn't know the item */
  name: string,
  rarity: number | null,
  /** RFC 3339 in UTC, as the CSV writes it */
  time: string,
  /** The account's warp request counter, for pulls seen live; null where the CSV had none */
  request_no: number | null,
  /** Where the pull came in its request, 0 for a single pull */
  batch_index: number,
  result: WarpPullResult | null,
}

/** The pulls in the archiver's JSON history, which arrives oldest first */
export function parsePullsJson(body: unknown): WarpHistoryPull[] {
  if (!Array.isArray(body)) {
    throw new Error('the archiver\'s history is not a list of pulls')
  }
  const pulls: WarpHistoryPull[] = []
  body.forEach((entry, i) => {
    const record = entry as Partial<WarpPullRecord> | null | undefined
    const gachaType = record?.gacha_type
    const gachaId = record?.gacha_id
    const itemId = record?.item_id
    const time = typeof record?.time === 'string' ? Date.parse(record.time) : Number.NaN
    const readable = typeof gachaType === 'number'
      && typeof gachaId === 'number'
      && typeof itemId === 'number'
      && !Number.isNaN(time)
    if (!readable) return // An unreadable record, skipped as the CSV reader skipped unreadable rows

    const id = typeof record?.id === 'string' && record.id !== '' ? record.id : null
    const rarity = record?.rarity
    const requestNo = typeof record?.request_no === 'number' ? record.request_no : null
    const batchIndex = typeof record?.batch_index === 'number' ? record.batch_index : 0
    const result = record?.result
    pulls.push({
      // Keys stay put across fetches, so a row doesn't remount — and its entrance animation
      // restart — when the history is re-read: an id'd pull keys on its id, an unconfirmed one
      // on what the archiver's confirmation never rewrites (its counter and position within it,
      // or the time when it carries no counter yet)
      key: id != null
        ? `id-${id}`
        : requestNo != null
          ? `unconfirmed-${gachaId}-${itemId}-${requestNo}-${batchIndex}`
          : `unconfirmed-${gachaId}-${itemId}-${time}-${i}`,
      id,
      gachaType,
      gachaId,
      itemId,
      name: record?.name ? record.name : `#${itemId}`,
      rarity: rarity != null && rarity > 0 ? rarity : 0,
      time,
      requestNo,
      batchIndex,
      result: result === 'won' || result === 'lost' || result === 'guaranteed' ? result : null,
      optimistic: false,
    })
  })
  return pulls
}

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
  /** The route serving the layer's bytes, relative to the archiver's base url */
  url: string,
  /** Which layer of the scene it is: backdrop, avatar, front, tab or tab_selected */
  layer: string,
  /** The layer's box on the manifest's shared square canvas, as [x, y, w, h] */
  rect: [number, number, number, number],
}

/** A banner's art manifest, as GET /info/banners/{id}/art sends it */
export type BannerArt = {
  /** The scene's layers, in the manifest's order — backdrop first, front last */
  layers: BannerArtLayer[],
  /** The gradient behind the layers, each end an [r, g, b, a] in 0..1; null when there is none */
  surface: { start: number[], end: number[] } | null,
}

/** The layers a card composites into the scene. The warp screen's tab emblems (tab,
 * tab_selected) have no place on a history card */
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
  if (Array.isArray(manifest.layers)) {
    for (const entry of manifest.layers) {
      const layer = entry as { url?: unknown, layer?: unknown, rect?: unknown } | null | undefined
      if (typeof layer?.url !== 'string' || typeof layer.layer !== 'string') continue
      if (!COMPOSITED_BANNER_LAYERS.includes(layer.layer) || !isNumberQuad(layer.rect)) continue
      layers.push({ url: layer.url, layer: layer.layer, rect: layer.rect as [number, number, number, number] })
    }
  }
  const surfaceRecord = manifest.surface as { fill?: unknown } | null | undefined
  const fill = surfaceRecord?.fill as { start?: unknown, end?: unknown } | null | undefined
  const surface = fill != null && isNumberQuad(fill.start) && isNumberQuad(fill.end)
    ? { start: fill.start, end: fill.end }
    : null
  return { layers, surface }
}

// ---- Reconciling placeholders with the archiver's record ----

// A placeholder stands in for a pull the archiver hasn't recorded yet. A server pull of the same
// item on the same banner within a few minutes is that pull, so the placeholder gives way to it.
const OPTIMISTIC_MATCH_WINDOW_MS = 5 * 60 * 1000
const OPTIMISTIC_MAX_AGE_MS = 10 * 60 * 1000

/** Orders the history newest first, the way the archiver orders it oldest first by
 * (time, id, request counter, batch position) and the game's ids climb within the second — this
 * reverses all of it. The ids outgrow Number's exact range, so longer reads first, then
 * lexicographic. Pulls the game hasn't confirmed carry no id and no request counter of their own:
 * the archiver stands their absence at the end of their peers' stretch, as the largest of each,
 * so reversed they lead it — an unconfirmed batch reads last pull first, then by request counter
 * and its position within, newest before older */
function comparePullsNewestFirst(a: WarpHistoryPull, b: WarpHistoryPull): number {
  if (a.time !== b.time) return b.time - a.time
  if (a.id != null || b.id != null) {
    if (a.id == null) return -1
    if (b.id == null) return 1
    if (a.id.length !== b.id.length) return b.id.length - a.id.length
    if (a.id !== b.id) return a.id > b.id ? -1 : 1
  }
  if (a.requestNo != null || b.requestNo != null) {
    if (a.requestNo == null) return -1
    if (b.requestNo == null) return 1
    if (a.requestNo !== b.requestNo) return b.requestNo - a.requestNo
  }
  return b.batchIndex - a.batchIndex
}

/** The server's pulls as truth, keeping placeholders no server pull has confirmed yet */
export function mergePulls(server: WarpHistoryPull[], previous: WarpHistoryPull[]): WarpHistoryPull[] {
  const now = Date.now()
  const unconfirmed = previous.filter((pull) => {
    if (!pull.optimistic || now - pull.time > OPTIMISTIC_MAX_AGE_MS) return false
    return !server.some((s) =>
      s.gachaId === pull.gachaId
      && s.itemId === pull.itemId
      && Math.abs(s.time - pull.time) <= OPTIMISTIC_MATCH_WINDOW_MS
    )
  })
  const merged = [...unconfirmed, ...server]
  merged.sort(comparePullsNewestFirst)
  return merged
}

/** Folds an incremental slice — the pulls the archiver has seen since the last fetch — into the
 * history. The slice's records replace the history's by game id, so the boundary record an
 * inclusive `since` sends back doesn't pile up, and a record the archiver updates (a 50/50
 * outcome worked out after the fact) shows its newer version. Placeholders follow the full
 * fetch's rule: they give way once a record confirms them, and expire after a while */
export function mergeIncremental(history: WarpHistoryPull[], slice: WarpHistoryPull[]): WarpHistoryPull[] {
  const now = Date.now()
  const unconfirmed = history.filter((pull) => {
    if (!pull.optimistic || now - pull.time > OPTIMISTIC_MAX_AGE_MS) return false
    return !slice.some((s) =>
      s.gachaId === pull.gachaId
      && s.itemId === pull.itemId
      && Math.abs(s.time - pull.time) <= OPTIMISTIC_MATCH_WINDOW_MS
    )
  })

  // Records by game id: the slice's win, being the archiver's newest word on each pull
  const byId = new Map<string, WarpHistoryPull>()
  for (const pull of history) {
    if (pull.id != null) byId.set(pull.id, pull)
  }
  for (const pull of slice) {
    if (pull.id != null) byId.set(pull.id, pull)
  }

  // Records the game hasn't confirmed carry no id, so they match on what stays put across the
  // archiver's confirmation: the banner, the item, and — for a pull the capture kept a request
  // counter for — the counter and the position within it, which the archiver never rewrites. The
  // time can't be trusted for this: the archiver replaces it with the game's own when it confirms
  // the pull, and a copy confirmed under a shifted time must still find its record. Without a
  // counter the time is the only identity left; two pulls of one batch can share banner, item and
  // time, so this counts rather than keys, and never drops a history record for a twin's sake
  const unkeyedOf = (pull: WarpHistoryPull) =>
    pull.requestNo != null
      ? `${pull.gachaId}|${pull.itemId}|${pull.requestNo}|${pull.batchIndex}`
      : `${pull.gachaId}|${pull.itemId}|${pull.time}`
  const keptUnkeyed = history.filter((pull) =>
    pull.id == null && !pull.optimistic
    && !slice.some((s) => s.id != null && unkeyedOf(s) === unkeyedOf(pull))
  )
  const addedUnkeyed = slice.filter((pull) =>
    pull.id == null
    && !history.some((h) => h.id == null && !h.optimistic && unkeyedOf(h) === unkeyedOf(pull))
  )

  const merged = [...unconfirmed, ...keptUnkeyed, ...addedUnkeyed, ...byId.values()]
  merged.sort(comparePullsNewestFirst)
  return merged
}

/** The newest time the archiver's own records carry, in whole seconds — where an incremental
 * fetch resumes from, the archiver's `since` taking Unix seconds. Null while the history holds a
 * pull the game hasn't confirmed — placeholders included: the capture's clocks put those ahead
 * of the archiver's records of the same pulls, and the archiver rewrites an unconfirmed pull
 * when the history catches up, giving it its id and its own time, which the capture's clock may
 * put after it — so a watermark at or past an unconfirmed pull would skip the very record that
 * corrects it. Until every record is confirmed, the whole history is the safe read */
export function sinceSeconds(pulls: WarpHistoryPull[]): number | null {
  let newest: number | null = null
  for (const pull of pulls) {
    if (pull.optimistic) continue
    if (pull.id == null) return null
    if (newest == null || pull.time > newest) newest = pull.time
  }
  return newest == null ? null : Math.floor(newest / 1000)
}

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

/** A pull carrying its pool's pity counters: how many pulls of its pool have gone since that
 * pool's last 5★ and since its last 4★ or better, this one counted in each — the counters a 5★
 * and a 4★ land on, the progress a lower star has made toward the next */
export type PullWithPity = WarpHistoryPull & {
  pity: number,
  /** The pulls since the pool's last 4★ or better, this one counted; the game guarantees a 4★
   * within ten pulls, so it never passes ten */
  fourStarPity: number,
}

/** Counts every pull's pity: walking the history oldest first, per pool, a pull's counter is the
 * pulls since its pool's last 5★ plus itself, and any 5★ of the pool resets it; the 4★ counter
 * climbs the same way but any 4★ or better resets it, so it never passes the game's ten-pull
 * guarantee. Banners running concurrently share their pool's counters — two character events side
 * by side climb one pity — while character, light cone, collab and standing warps keep theirs
 * apart. The history arrives newest first and canonically ordered — by time, then game id, then
 * the request counter and position within an unconfirmed batch — so walking it backwards counts
 * each 10-pull's shared-timestamp pulls in the order they happened. It comes back out in the
 * order it went in */
export function withPity(pulls: WarpHistoryPull[]): PullWithPity[] {
  const counted: PullWithPity[] = pulls.map((pull) => ({ ...pull, pity: 0, fourStarPity: 0 }))
  const sinceLastFiveStar = new Map<number, number>()
  const sinceLastFourStar = new Map<number, number>()
  for (let i = counted.length - 1; i >= 0; i--) {
    const pull = counted[i]
    const before = sinceLastFiveStar.get(pull.gachaType) ?? 0
    pull.pity = before + 1
    sinceLastFiveStar.set(pull.gachaType, pull.rarity === 5 ? 0 : before + 1)
    const beforeFourStar = sinceLastFourStar.get(pull.gachaType) ?? 0
    pull.fourStarPity = beforeFourStar + 1
    sinceLastFourStar.set(pull.gachaType, pull.rarity >= 4 ? 0 : beforeFourStar + 1)
  }
  return counted
}

/** What a set of pulls adds up to: how many there are by rarity, the pity each rarity landed
 * on, and how the rate-up 50/50s went */
export type WarpStats = {
  /** Every pull in the set */
  total: number,
  fiveStars: number,
  fourStars: number,
  /** The pity the set's 5★s landed on, averaged; null when the set holds no 5★ */
  avgFiveStarPity: number | null,
  /** The pity the set's 4★s landed on, averaged — each counted from the pool's last 4★ or
   * better, so none passes ten; null when the set holds no 4★ */
  avgFourStarPity: number | null,
  /** The share of decided 50/50s won — wins over wins plus losses, the guaranteed 5★s, not
   * coin flips, left out; null when the set decides no 50/50 */
  fiftyFiftyWinRate: number | null,
}

/** Adds a set of pulls up into its stats — the active pool's, narrowed by the banner pick */
export function warpStats(pulls: PullWithPity[]): WarpStats {
  let fiveStars = 0
  let fourStars = 0
  let fiveStarPity = 0
  let fourStarPity = 0
  let won = 0
  let lost = 0
  for (const pull of pulls) {
    if (pull.rarity === 5) {
      fiveStars += 1
      fiveStarPity += pull.pity
      // The 50/50 only exists on a 5★, so only 5★ outcomes decide the win rate
      if (pull.result === 'won') won += 1
      else if (pull.result === 'lost') lost += 1
    } else if (pull.rarity === 4) {
      fourStars += 1
      // The 4★ pity climbs from the last 4★ or better, not the last 5★ — the 5★ counter would
      // carry past the game's ten-pull guarantee
      fourStarPity += pull.fourStarPity
    }
  }
  const decided = won + lost
  return {
    total: pulls.length,
    fiveStars,
    fourStars,
    avgFiveStarPity: fiveStars > 0 ? fiveStarPity / fiveStars : null,
    avgFourStarPity: fourStars > 0 ? fourStarPity / fourStars : null,
    fiftyFiftyWinRate: decided > 0 ? won / decided : null,
  }
}

/** The pity a pool stands at right now: how far the pool's newest pull — the pulls arrive
 * newest first — has climbed past the pool's last 5★, the counter back to zero straight after
 * a 5★. Null when the history holds no pull of the pool */
export function currentFiveStarPityOf(pulls: PullWithPity[], pool: number | null): number | null {
  const newest = pulls.find((pull) => pull.gachaType === pool)
  return newest == null ? null : newest.rarity === 5 ? 0 : newest.pity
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
  pity: number,
}

/** One row of a pool's table: a pull, or a run of folded 3★ pulls */
export type PullLine = { kind: 'pull', pull: PullWithPity } | { kind: 'run', run: ThreeStarRun }

/** Lays out a pool's newest-first pulls: the newest 20 3★ stay as rows, older runs fold into markers */
export function collapseThreeStar(pulls: PullWithPity[]): PullLine[] {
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

/** What the optimizer's game data knows of a warp item, for placeholders appended from events */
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

type WarpHistoryState = {
  /** The account's pulls, newest first */
  pulls: WarpHistoryPull[],
  loading: boolean,
  error: string | null,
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
  /** Reads the archiver's warp history for the account */
  fetchPulls: (baseUrl: string, uid: number) => Promise<void>,
  /** Force a full refresh, clearing existing pulls first (debug mode) */
  forceFullRefresh: (baseUrl: string, uid: number) => Promise<void>,
  /** Reads only the pulls the game hasn't confirmed yet, reconciling them with local state */
  fetchUnconfirmed: (baseUrl: string, uid: number) => Promise<void>,
  /** Reads confirmed pulls since the newest time we already have */
  fetchConfirmedSince: (baseUrl: string, uid: number) => Promise<void>,
  /** Applies corrected pull records pushed by the archiver's PullsConfirmed websocket event */
  mergeConfirmed: (uid: number, pulls: unknown) => void,
  /** Reads what the archiver's database knows of each banner, for naming them in the filter */
  loadBanners: (baseUrl: string) => Promise<void>,
  /** Shows a pull the capture just saw, before the archiver's own record of it */
  appendGachaResult: (data: GachaResultData) => void,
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

let fetching = false
let loadingBanners = false
let placeholderCount = 0

export const useWarpHistoryStore = createTabAwareStore<WarpHistoryState & WarpHistoryActions>((set, get) => ({
  pulls: [],
  loading: false,
  error: null,
  banners: null,
  activePool: null,
  bannerFilter: null,
  rarityFilter: [],

  fetchPulls: async (baseUrl, uid) => {
    if (fetching) return
    fetching = true
    // No entries yet — full fetch to populate
    set({ loading: get().pulls.length === 0, error: null })
    try {
      const response = await fetch(`${baseUrl}/accounts/${uid}/pulls`)
      if (!response.ok) {
        const detail = (await response.text()).trim()
        throw new Error(
          detail
            ? `the archiver answered ${response.status}: ${detail}`
            : `the archiver answered ${response.status}`,
        )
      }
      const server = parsePullsJson(await response.json())
      set({
        pulls: mergePulls(server, get().pulls),
        loading: false,
      })
      if (get().banners == null) {
        void get().loadBanners(baseUrl)
      }
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : String(e) })
    } finally {
      fetching = false
    }
  },

  forceFullRefresh: async (baseUrl, uid) => {
    // Force a full refresh by clearing existing pulls first, then fetching
    set({ pulls: [], loading: true, error: null })
    fetching = false // Reset the fetching flag to allow the fetch to proceed
    
    try {
      const response = await fetch(`${baseUrl}/accounts/${uid}/pulls`)
      if (!response.ok) {
        const detail = (await response.text()).trim()
        throw new Error(
          detail
            ? `the archiver answered ${response.status}: ${detail}`
            : `the archiver answered ${response.status}`,
        )
      }
      const server = parsePullsJson(await response.json())
      // Sort newest first, same as mergePulls does
      const sorted = [...server].sort(comparePullsNewestFirst)
      set({
        pulls: sorted,
        loading: false,
      })
      if (get().banners == null) {
        void get().loadBanners(baseUrl)
      }
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : String(e) })
    } finally {
      fetching = false
    }
  },

  fetchUnconfirmed: async (baseUrl, uid) => {
    if (fetching) return
    fetching = true
    try {
      const response = await fetch(`${baseUrl}/accounts/${uid}/pulls?only=unconfirmed`)
      if (!response.ok) return // best-effort reconciliation
      const server = parsePullsJson(await response.json())
      if (server.length === 0) {
        fetching = false
        return
      }
      // Merge the unconfirmed set into local state — these may be newly-arrived unconfirmed
      // records, or corrections to records we already hold as unconfirmed
      set({
        pulls: mergeIncremental(get().pulls, server),
      })
    } catch {
      // Best-effort: a failed reconciliation shouldn't surface as an error
    } finally {
      fetching = false
    }
  },

  fetchConfirmedSince: async (baseUrl, uid) => {
    if (fetching) return
    const since = sinceSeconds(get().pulls)
    if (since == null) {
      // Can't do a time-based fetch while any pull is unconfirmed or history is empty —
      // fall back to a full fetch
      void get().fetchPulls(baseUrl, uid)
      return
    }
    fetching = true
    try {
      const response = await fetch(`${baseUrl}/accounts/${uid}/pulls?since=${since}&only=confirmed`)
      if (!response.ok) return
      const server = parsePullsJson(await response.json())
      if (server.length === 0) {
        fetching = false
        return
      }
      set({
        pulls: mergeIncremental(get().pulls, server),
      })
    } catch {
      // Best-effort
    } finally {
      fetching = false
    }
  },

  mergeConfirmed: (uid, pullsJson) => {
    // PullsConfirmed event: the archiver pushed corrected records for pulls it has confirmed.
    // These carry the game's own id, time, rarity and sources — replace our local records.
    const confirmed = parsePullsJson(pullsJson)
    if (confirmed.length === 0) return

    // Merge by id: confirmed records replace any local record with the same game id
    const byId = new Map<string, WarpHistoryPull>()
    for (const pull of get().pulls) {
      if (pull.id != null) byId.set(pull.id, pull)
    }
    for (const pull of confirmed) {
      if (pull.id != null) byId.set(pull.id, pull)
    }

    // Also match unconfirmed local records by request_no + batch_index (the keys that stay
    // put across confirmation), so an unconfirmed record gives way to its confirmed copy
    const unkeyedOf = (pull: WarpHistoryPull) =>
      pull.requestNo != null
        ? `${pull.gachaId}|${pull.itemId}|${pull.requestNo}|${pull.batchIndex}`
        : `${pull.gachaId}|${pull.itemId}|${pull.time}`

    const confirmedKeys = new Set(confirmed.map(unkeyedOf))
    const keptUnkeyed = get().pulls.filter((pull) =>
      pull.id == null && !pull.optimistic && !confirmedKeys.has(unkeyedOf(pull)),
    )

    // Keep optimistic placeholders that no confirmed record has matched yet
    const now = Date.now()
    const unconfirmedPlaceholders = get().pulls.filter((pull) => {
      if (!pull.optimistic || now - pull.time > OPTIMISTIC_MAX_AGE_MS) return false
      return !confirmed.some((c) =>
        c.gachaId === pull.gachaId
        && c.itemId === pull.itemId
        && Math.abs(c.time - pull.time) <= OPTIMISTIC_MATCH_WINDOW_MS
      )
    })

    const merged = [...unconfirmedPlaceholders, ...keptUnkeyed, ...byId.values()]
    merged.sort(comparePullsNewestFirst)
    set({ pulls: merged })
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

  appendGachaResult: (data) => {
    const gachaId = Number(data.banner_id)
    const gachaType = poolOfGachaId(gachaId) ?? BANNER_TYPE_GACHA_TYPES[data.banner_type] ?? 11
    const time = Date.now()
    const placeholders = data.pull_results.map((itemIdText, index) => {
      const itemId = Number(itemIdText)
      const known = knownItem(itemId)
      return {
        key: `placeholder-${placeholderCount++}-${index}`,
        id: null,
        gachaType,
        gachaId: Number.isFinite(gachaId) ? gachaId : 0,
        itemId,
        name: known?.name ?? `#${itemId}`,
        rarity: known?.rarity ?? 0,
        time,
        // The event carries no request counter; the position within the batch stands in for the
        // archiver's batch key until the history confirms the pull and numbers it for real
        requestNo: null,
        batchIndex: index,
        result: null,
        optimistic: true,
      } satisfies WarpHistoryPull
    })
    if (placeholders.length === 0) return
    set({ pulls: [...placeholders, ...get().pulls].sort(comparePullsNewestFirst) })
  },

  clear: () => set({ pulls: [], loading: false, error: null, banners: null }),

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
