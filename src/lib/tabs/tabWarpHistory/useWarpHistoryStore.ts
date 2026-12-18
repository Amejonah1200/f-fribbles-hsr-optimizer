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

/** The warp type a GachaResult event's banner kind stands for, for ids that say nothing */
const BANNER_TYPE_GACHA_TYPES: Record<string, number> = {
  Character: 11,
  LightCone: 12,
  Standard: 1,
}

// ---- CSV ----

/** Splits CSV text into rows of fields, honouring quoted fields with commas, quotes and newlines */
function parseCsvRows(text: string): string[][] {
  const src = text.startsWith('\u{feff}') ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  const endField = () => {
    row.push(field)
    field = ''
  }
  const endRow = () => {
    endField()
    if (row.some((f) => f.trim() !== '')) rows.push(row)
    row = []
  }

  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      inQuotes = true
    } else if (c === ',') {
      endField()
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      endRow()
    } else {
      field += c
    }
  }
  if (field !== '' || row.length > 0) endRow()

  return rows
}

/** The pulls in the archiver's warp history CSV. Columns are read by name, in any order */
export function parsePullsCsv(text: string): WarpHistoryPull[] {
  const rows = parseCsvRows(text)
  const [headerLine, ...dataLines] = rows
  if (!headerLine) return []

  const header = headerLine.map((h) => h.trim().toLowerCase())
  const column = (name: string) => header.indexOf(name)
  const required = ['gacha_type', 'gacha_id', 'item_id', 'time']
  const missing = required.filter((name) => column(name) < 0)
  if (missing.length > 0) {
    throw new Error(`the warp history has no ${missing.join(', ')} column`)
  }
  const [gachaTypeAt, gachaIdAt, itemIdAt, timeAt] = required.map(column)
  const idAt = column('id')
  const nameAt = column('name')
  const rarityAt = column('rarity')
  const resultAt = column('result')

  const pulls: WarpHistoryPull[] = []
  dataLines.forEach((row, i) => {
    const field = (at: number) => (at >= 0 ? (row[at] ?? '').trim() : '')
    const gachaType = Number(field(gachaTypeAt))
    const gachaId = Number(field(gachaIdAt))
    const itemId = Number(field(itemIdAt))
    const time = Date.parse(field(timeAt))
    const readable = field(gachaTypeAt) !== ''
      && field(gachaIdAt) !== ''
      && field(itemIdAt) !== ''
      && field(timeAt) !== ''
      && Number.isFinite(gachaType)
      && Number.isFinite(gachaId)
      && Number.isFinite(itemId)
      && !Number.isNaN(time)
    if (!readable) return // An unreadable row, skipped as the archiver's own reader skips it

    const id = field(idAt)
    const rarity = Number(field(rarityAt))
    const result = field(resultAt).toLowerCase()
    pulls.push({
      key: id !== '' ? `id-${id}` : `row-${i}`,
      id: id !== '' ? id : null,
      gachaType,
      gachaId,
      itemId,
      name: field(nameAt) !== '' ? field(nameAt) : `#${itemId}`,
      rarity: Number.isFinite(rarity) && rarity > 0 ? rarity : 0,
      time,
      result: result === 'won' || result === 'lost' || result === 'guaranteed' ? result : null,
      optimistic: false,
    })
  })
  return pulls
}

// ---- Reconciling placeholders with the archiver's record ----

// A placeholder stands in for a pull the archiver hasn't recorded yet. A server pull of the same
// item on the same banner within a few minutes is that pull, so the placeholder gives way to it.
const OPTIMISTIC_MATCH_WINDOW_MS = 5 * 60 * 1000
const OPTIMISTIC_MAX_AGE_MS = 10 * 60 * 1000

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
  merged.sort((a, b) => b.time - a.time)
  return merged
}

/** Banners the history has under the given pool. A null pool means every pool */
export function availableBanners(pulls: WarpHistoryPull[], pool: number | null): number[] {
  const banners = new Set<number>()
  for (const pull of pulls) {
    if (pool == null || pull.gachaType === pool) banners.add(pull.gachaId)
  }
  return [...banners].sort((a, b) => a - b)
}

// 3★ items make up most of a history, so only the newest ones stay as rows; each older stretch of
// 3★ pulls folds into a marker at its spot in the timeline, showing how many were missed
const MAX_VISIBLE_THREE_STAR = 20

/** A stretch of consecutive 3★ pulls, folded into a single marker row */
export type ThreeStarRun = {
  /** The time of the run's newest pull */
  time: number,
  count: number,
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
      run = run ? { time: run.time, count: run.count + 1 } : { time: pull.time, count: 1 }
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

type WarpHistoryState = {
  /** The account's pulls, newest first */
  pulls: WarpHistoryPull[],
  loading: boolean,
  error: string | null,
  /** The pool the tab shows, as null until the history arrives or a pool is picked */
  activePool: number | null,
  /** The one banner to narrow to, when a specific banner's pulls are picked out */
  bannerFilter: number | null,
  /** Rarities to show pulls of. Empty means every rarity */
  rarityFilter: number[],
}

type WarpHistoryActions = {
  /** Reads the archiver's warp history CSV for the account */
  fetchPulls: (baseUrl: string, uid: number) => Promise<void>,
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
let placeholderCount = 0

export const useWarpHistoryStore = createTabAwareStore<WarpHistoryState & WarpHistoryActions>((set, get) => ({
  pulls: [],
  loading: false,
  error: null,
  activePool: null,
  bannerFilter: null,
  rarityFilter: [],

  fetchPulls: async (baseUrl, uid) => {
    if (fetching) return
    fetching = true
    set({ loading: true, error: null })
    try {
      // In dev the page and the archiver usually sit on different origins, and the browser won't
      // let the page read the archiver's answer; the dev server's bridge makes the call instead.
      // A built page has no bridge, so it talks to the archiver directly.
      const viaBridge = import.meta.env.DEV
      const response = await fetch(
        viaBridge ? `/archiver-bridge/accounts/${uid}/pulls/csv` : `${baseUrl}/accounts/${uid}/pulls/csv`,
        viaBridge ? { headers: { 'x-archiver-upstream': baseUrl } } : undefined,
      )
      if (!response.ok) {
        // The bridge explains its failures in the body; carry them through so the tab shows why
        const detail = (await response.text()).trim()
        throw new Error(
          detail
            ? `the archiver answered ${response.status}: ${detail}`
            : `the archiver answered ${response.status}`,
        )
      }
      const server = parsePullsCsv(await response.text())
      set({ pulls: mergePulls(server, get().pulls), loading: false })
      // Pulls that arrived while this fetch was in flight may not be in it yet
      if (get().pulls.some((pull) => pull.optimistic)) {
        debounceEffect('warpHistoryReconcile', 3000, () => {
          void get().fetchPulls(baseUrl, uid)
        })
      }
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : String(e) })
    } finally {
      fetching = false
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
        result: null,
        optimistic: true,
      } satisfies WarpHistoryPull
    })
    if (placeholders.length === 0) return
    set({ pulls: [...placeholders, ...get().pulls].sort((a, b) => b.time - a.time) })
  },

  clear: () => set({ pulls: [], loading: false, error: null }),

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
