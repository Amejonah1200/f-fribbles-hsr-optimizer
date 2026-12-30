import {
  Badge,
  Button,
  Center,
  Divider,
  Flex,
  Grid,
  Group,
  Loader,
  LoadingOverlay,
  Paper,
  Table,
  Tabs,
  Text,
  Tooltip,
  UnstyledButton,
} from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import {
  keyFromSelector,
  type SelectorKey,
} from 'i18next'
import { DEFAULT_CONFIG } from 'lib/characterPreview/color/colorPipelineConfig'
import { oklchCharacterListColor } from 'lib/characterPreview/color/colorUtilsOklch'
import { getCharacterConfig } from 'lib/conditionals/resolver/characterConfigRegistry'
import { Assets } from 'lib/rendering/assets'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import {
  type BannerArt,
  type BannerArtLayer,
  bannerTimeline,
  collapseThreeStar,
  currentBannerIds,
  isLightCone,
  isLightConeBanner,
  parseBannerArt,
  POOL_GACHA_TYPES,
  poolOfGachaId,
  type ThreeStarRun,
  useWarpHistoryStore,
  type WarpBanner,
  type WarpHistoryPull,
  type WarpPullResult,
  warpStats,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import {
  httpBaseUrl,
  useArchiverStanding,
  useWarpHistorySync,
} from 'lib/tabs/tabWarpHistory/useWarpHistorySync'
import styles from 'lib/tabs/tabWarpHistory/WarpHistoryTab.module.css'
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import iconClasses from 'style/icons.module.css'
import { type CharacterId } from 'types/character'

/** How many rows a pool's section shows at first; scrolling its bottom into view adds another page */
const PAGE_SIZE = 200

const RARITY_COLORS: Record<number, string> = {
  5: 'yellow',
  4: 'grape',
  3: 'blue',
}

/** The rows look their labels up by a dynamic key, and the typed t() only takes literal
 * selectors — keyFromSelector precomputes a key from one, so these maps stay data-driven and
 * every key still resolves against the resource tree */
const POOL_TITLE_KEYS: Record<number, SelectorKey> = {
  11: keyFromSelector(($) => $.Pools.Character, { ns: 'warpHistoryTab' }),
  12: keyFromSelector(($) => $.Pools.LightCone, { ns: 'warpHistoryTab' }),
  1: keyFromSelector(($) => $.Pools.Standard, { ns: 'warpHistoryTab' }),
  21: keyFromSelector(($) => $.Pools.CollabCharacter, { ns: 'warpHistoryTab' }),
  22: keyFromSelector(($) => $.Pools.CollabLightCone, { ns: 'warpHistoryTab' }),
  2: keyFromSelector(($) => $.Pools.Departure, { ns: 'warpHistoryTab' }),
}

/** The pool a warp type outside the map stands for */
const POOL_OTHER_TITLE_KEY = keyFromSelector(($) => $.Pools.Other, { ns: 'warpHistoryTab' })

const RESULT_KEYS: Record<WarpPullResult, SelectorKey> = {
  won: keyFromSelector(($) => $.Results.Won, { ns: 'warpHistoryTab' }),
  lost: keyFromSelector(($) => $.Results.Lost, { ns: 'warpHistoryTab' }),
  guaranteed: keyFromSelector(($) => $.Results.Guaranteed, { ns: 'warpHistoryTab' }),
}

/** The colors each 50/50 outcome fades the row's right edge into */
const RESULT_FADE_COLORS: Record<WarpPullResult, string> = {
  won: 'var(--mantine-color-yellow-filled)',
  lost: 'var(--mantine-color-red-filled)',
  guaranteed: 'var(--mantine-color-green-filled)',
}

/** The color the five-star strip's chip background tints toward, by how its banner's 50/50
 * went; the standing warps report no outcome, so their 5★s wear gray */
const RESULT_CHIP_TINTS: Record<WarpPullResult | 'none', string> = {
  won: 'var(--mantine-color-yellow-filled)',
  lost: 'var(--mantine-color-red-filled)',
  guaranteed: 'var(--mantine-color-green-filled)',
  none: 'var(--mantine-color-gray-filled)',
}

/** How much of a chip's background its result tint takes — a whisper over the dark chip */
const CHIP_TINT_SHARE = 40

/** The pity a banner's ring scale runs to: light cone banners hard-pity at 80, Departure Warp at 90 and every other
 * banner at 90 */
function hardPityOf(pull: WarpHistoryPull): number {
  return isLightConeBanner(pull.gachaId) ? 80 : poolOfGachaId(pull.gachaId) === 2 ? 50 : 90
}

/** The pity donut's ring color at a pull's pity: green at a fresh pity, sliding through yellow
 * to red at the banner's hard pity. A pull the archiver computed no pity for sits at a fresh
 * pity's green */
function pityRingColor(pull: WarpHistoryPull): string {
  const share = Math.min((pull.pity ?? 0) / hardPityOf(pull), 1)
  // The hue slides from green (120) down to red (0)
  return `hsl(${120 * (1 - share)}, 72%, 48%)`
}

/** How strongly a row's edge fade reads — the accent color mixed into transparency */
const FADE_ALPHA = 38
/** How strongly a 4 star's row fade reads — the 5 star pulls earn the stronger one */
const FOUR_STAR_FADE_ALPHA = 19
/** Where the character-color fade on a row's left edge ends, as a share of the row's width */
const LEFT_FADE_END = 28
/** Where the result-color fade on a row's right edge starts, as a share of the row's width */
const RIGHT_FADE_START = 55

/** The Result column's backdrop for one pull: the row's result fade laid over the tab art of the
 * banner the pull belongs to — the art's tab layer, the banner's whole ticket on the warp
 * screen's tabs — the archiver serves the art as JXL for the browser to decode. A dark scrim
 * lays the art back as a watermark, and a mask fades the whole stack out toward the cell's left
 * edge, so the art melts into the row instead of cutting off hard where the cell starts. A
 * banner whose manifest carries no tab shows the fade over the scrim alone */
function resultColumnBackdrop(tabUrl: string | null, fade: string | null): CSSProperties {
  const scrim = 'linear-gradient(rgba(255, 255, 255, 0.1), rgba(27, 27, 27, 0.49))'
  const mask = 'linear-gradient(90deg, transparent 0%, black 40%)'
  // The layers stack topmost first: the result fade, the scrim, then the art
  const images: string[] = []
  const sizes: string[] = []
  const positions: string[] = []
  if (fade != null) {
    images.push(fade)
    sizes.push('auto')
    positions.push('0 0')
  }
  images.push(scrim)
  sizes.push('auto')
  positions.push('0 0')
  if (tabUrl != null) {
    images.push(`url("${tabUrl}")`)
    sizes.push('cover')
    positions.push('center')
  }
  return {
    position: 'absolute',
    inset: 0,
    backgroundImage: images.join(', '),
    backgroundSize: sizes.join(', '),
    backgroundPosition: positions.join(', '),
    backgroundRepeat: 'no-repeat',
    maskImage: mask,
    WebkitMaskImage: mask,
  }
}

/** The 5 star portrait, drawn inline in the item column with its left edge where the other
 * entries' avatars sit — the same crop the row's background used to carry: the preview drawn four
 * strip heights tall, so its whole figure-width is in view, and the strip — as tall as a row —
 * shows the band around the face, which lands in the strip's middle */
const PORTRAIT_W = 105
const PORTRAIT_H = 36
const PORTRAIT_IMG_H = PORTRAIT_H * 4

/** The shadow the Characters tab lays under text sitting on a portrait */
const OVER_PORTRAIT_SHADOW = '0 1px 3px rgba(0, 0, 0, 0.8), 0 0 6px rgba(0, 0, 0, 0.5)'

/** Blends an accent color into transparency for a row's edge fade */
function edgeFade(color: string, alpha: number): string {
  return `color-mix(in srgb, ${color} ${alpha}%, transparent)`
}

/** The separator the archiver puts between a banner title's pool label and its featured item's name */
const TITLE_FEATURED_SEPARATOR = ' — '

/** The name of a banner's featured item, from the archiver's "Pool — Name" title; null when the
 * title names no featured item, as the standard warp's does when its data knows none */
function featuredName(title: string | undefined): string | null {
  if (title == null) return null
  const split = title.indexOf(TITLE_FEATURED_SEPARATOR)
  if (split < 0) return null
  const name = title.slice(split + TITLE_FEATURED_SEPARATOR.length).trim()
  return name !== '' ? name : null
}

/** The `${id}b1` id when the registry knows a Novaflare-upgraded kit for the character, else
 * null. The base kit's art is the grayed-out deprecated form and its color may be the deprecated
 * black, so a character's displays always prefer the upgraded kit */
function novaflareKitId(itemId: number): string | null {
  const upgraded = `${itemId}b1` as CharacterId
  return getCharacterConfig(upgraded) != null ? upgraded : null
}

/** The icon of the item a banner features, when there is one to show: light cone banners carry
 * the light cone's icon, character banners the character's avatar. The standard and departure
 * warps feature no character, so their pills stay plain */
function featuredAvatar(banner: WarpBanner | undefined, pool: number | null): ReactNode {
  if (pool === 1 || pool === 2 || banner?.artItem == null) return null
  const itemId = String(banner.artItem)
  if (pool === 12 || pool === 22) {
    return <img src={Assets.getLightConeIconById(itemId)} className={iconClasses.icon20} alt='' />
  }
  if (!getCharacterConfig(itemId as CharacterId)) return null
  // A featured character with a Novaflare upgrade shows its upgraded kit's avatar
  return <img src={Assets.getCharacterAvatarById(novaflareKitId(banner.artItem) ?? itemId)} className={iconClasses.icon20} alt='' />
}

/** The icon of a 5★ pull's own item, resolved by item id: a light cone's icon or a character's
 * avatar, the character's Novaflare-upgraded kit preferred when it has one. Null when the
 * registry knows neither, so the chip falls back to its pity circle alone */
function fiveStarAvatar(itemId: number): ReactNode {
  const idText = String(itemId)
  if (isLightCone(itemId)) {
    return <img src={Assets.getLightConeIconById(idText)} className={iconClasses.icon26} alt='' />
  }
  if (!getCharacterConfig(idText as CharacterId)) return null
  return <img src={Assets.getCharacterAvatarById(novaflareKitId(itemId) ?? idText)} className={iconClasses.icon26} alt='' />
}

/** The url a card draws a layer's art from: the manifest links its layers absolutely, at the
 * art's source, so they're used as filed; the light cone's stood-in item art is a path on the
 * archiver, so it takes the base url */
function layerSrc(layer: CardLayer, baseUrl: string | null): string | undefined {
  if (/^https?:\/\//i.test(layer.url)) return layer.url
  return baseUrl != null ? `${baseUrl}${layer.url}` : undefined
}

/** The banner art manifests' shared square canvas, in pixels */
const CANVAS = 2048

/** The banner art's canvas is square, and a card shows it whole. A card fills its row's grid
 * track, which runs between the floor and the size a card takes on a roomy column — so the row
 * scales the cards down to fit more of them per row on a narrow column instead of wrapping
 * them at full size */
const BANNER_CARD_MIN = 64
const BANNER_CARD_MAX = 80

/** The cards' row: tracks run between the card's floor and its roomy size, fitting as many
 * cards per row as they allow and shrinking them before they wrap */
const CARD_ROW_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fill, minmax(${BANNER_CARD_MIN}px, ${BANNER_CARD_MAX}px))`,
  gap: 8,
}

/** Where a light cone banner's item art sits on the shared 2048² canvas: a centred square half
 * the canvas, which leaves the name strip below it clear */
const LC_ITEM_RECT: [number, number, number, number] = [512, 512, 1024, 1024]

/** A card's composite layer: a manifest layer, or the light cone's item art stood in for the
 * manifest's own — which is placed by its box on the canvas like the manifest's, but fitted
 * inside its box rather than filling it, as a standalone icon's aspect isn't the box's */
type CardLayer = BannerArtLayer & { objectFit?: 'contain' }

/** The layers a card composites. Character banners take the manifest's as filed. Light cone
 * banners file their item under a layer the card doesn't composite and place their front oddly,
 * so their cards show the backdrop under the light cone's own art instead — from the archiver's
 * item art endpoint, centred on the canvas */
function cardLayersOf(art: BannerArt | null | undefined, gachaId: number, artItem: number | null): CardLayer[] {
  if (art == null) return []
  if (!isLightConeBanner(gachaId)) return art.layers
  const layers: CardLayer[] = art.layers.filter((layer) => layer.layer === 'backdrop')
  if (artItem != null) {
    layers.push({ url: `/info/art/items/${artItem}`, layer: 'item', rect: LC_ITEM_RECT, objectFit: 'contain' })
  }
  return layers
}

/** How much larger the card draws the banner's featured item — the avatar and front layers, a
 * light cone banner's stood-in light cone — over the backdrop, so the character reads larger */
const FOREGROUND_SCALE = 1.3

/** A layer's box grown about its centre by the foreground scale; the backdrop keeps its filed box */
function foregroundRect(layer: CardLayer): [number, number, number, number] {
  if (layer.layer === 'backdrop') return layer.rect
  const [x, y, w, h] = layer.rect
  const grownW = w * FOREGROUND_SCALE
  const grownH = h * FOREGROUND_SCALE
  return [x - (grownW - w) / 2, y - (grownH - h) / 2, grownW, grownH]
}

/** A banner's art manifests, by banner id; null stands for one that failed to load, so a card
 * doesn't fetch it again on every render */
const bannerArtCache = new Map<number, BannerArt | null>()

/** The manifest reads in flight, by banner id — the rows and the cards ask for the same banners
 * at once, and one read answers them all */
const bannerArtInFlight = new Map<number, Promise<BannerArt | null>>()

/** Reads a banner's art manifest, session cache and in-flight reads first */
function loadBannerArt(gachaId: number, baseUrl: string): Promise<BannerArt | null> {
  const cached = bannerArtCache.get(gachaId)
  if (cached !== undefined) return Promise.resolve(cached)
  let request = bannerArtInFlight.get(gachaId)
  if (request == null) {
    request = (async () => {
      try {
        const response = await fetch(`${baseUrl}/info/banners/${gachaId}/art`)
        if (!response.ok) throw new Error(`the archiver answered ${response.status}`)
        const parsed = parseBannerArt(await response.json())
        bannerArtCache.set(gachaId, parsed)
        return parsed
      } catch {
        bannerArtCache.set(gachaId, null)
        return null
      }
    })().finally(() => {
      bannerArtInFlight.delete(gachaId)
    })
    bannerArtInFlight.set(gachaId, request)
  }
  return request
}

/** A banner's art manifest: the session cache first, then the archiver's. Undefined until it
 * arrives, null when it can't */
function useBannerArt(gachaId: number, baseUrl: string | null): BannerArt | null | undefined {
  const [art, setArt] = useState<BannerArt | null | undefined>(() => bannerArtCache.get(gachaId))
  useEffect(() => {
    const cached = bannerArtCache.get(gachaId)
    if (cached !== undefined) {
      setArt(cached)
      return
    }
    if (baseUrl == null) return
    let cancelled = false
    void loadBannerArt(gachaId, baseUrl).then((parsed) => {
      if (!cancelled) setArt(parsed)
    })
    return () => {
      cancelled = true
    }
  }, [gachaId, baseUrl])
  return art
}

/** The tab url of a banner's art manifest — the banner's whole ticket on the warp screen's
 * tabs, what the pull rows lay under their Result column. Null while it hasn't arrived, or
 * when the manifest carries no tab */
function useBannerTabArt(gachaId: number): string | null {
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const baseUrl = httpBaseUrl(websocketUrl)
  const art = useBannerArt(gachaId, baseUrl)
  return art?.tab ?? null
}

/** The manifest's 0..1 [r, g, b, a] as a CSS rgba() */
function rgbaOf(quad: number[]): string {
  return `rgba(${Math.round(quad[0] * 255)}, ${Math.round(quad[1] * 255)}, ${Math.round(quad[2] * 255)}, ${quad[3]})`
}

/** One current banner's card: its art composited by `cardLayersOf` — each layer placed by its
 * box on the shared 2048² canvas, scaled to the card — over the manifest's surface gradient.
 * A layer that fails to load hides itself; the gradient and the name remain */
function BannerArtCard({ gachaId, banner, baseUrl, active, onPick }: {
  gachaId: number,
  banner: WarpBanner | undefined,
  baseUrl: string | null,
  active: boolean,
  onPick: () => void,
}) {
  const art = useBannerArt(gachaId, baseUrl)
  const surface = art?.surface
  const name = featuredName(banner?.title) ?? banner?.title ?? String(gachaId)
  const layers = cardLayersOf(art, gachaId, banner?.artItem ?? null)

  return (
    <UnstyledButton
      type='button'
      onClick={onPick}
      aria-pressed={active}
      title={banner?.title}
      style={{
        width: '100%',
        borderRadius: 8,
        overflow: 'hidden',
        boxShadow: active ? '0 0 0 2px var(--mantine-primary-color-filled)' : undefined,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          // The canvas is square and the card shows it whole, so the card's height follows
          // its width
          aspectRatio: '1 / 1',
          background: surface != null
            ? `linear-gradient(180deg, ${rgbaOf(surface.start)} 0%, ${rgbaOf(surface.end)} 100%)`
            : 'var(--mantine-color-dark-4)',
        }}
      >
        {layers.map((layer) => {
          // The featured item rides larger than the scene files it; the backdrop stays as filed
          const [x, y, w, h] = foregroundRect(layer)
          return (
            <img
              key={layer.layer}
              src={layerSrc(layer, baseUrl)}
              alt=''
              draggable={false}
              decoding='async'
              onError={(event) => {
                event.currentTarget.style.visibility = 'hidden'
              }}
              style={{
                position: 'absolute',
                // The layers sit at shares of the square canvas, so they scale with the card
                // instead of sitting at fixed pixels
                left: `${(x / CANVAS) * 100}%`,
                top: `${(y / CANVAS) * 100}%`,
                width: `${(w / CANVAS) * 100}%`,
                height: `${(h / CANVAS) * 100}%`,
                ...(layer.objectFit != null && { objectFit: layer.objectFit }),
              }}
            />
          )
        })}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: '14px 6px 5px',
            background: 'linear-gradient(180deg, transparent, rgba(0, 0, 0, 0.65))',
            color: 'white',
            fontSize: 11,
            fontWeight: 600,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            textShadow: OVER_PORTRAIT_SHADOW,
          }}
        >
          {name}
        </div>
      </div>
    </UnstyledButton>
  )
}

/** The banners running right now, per the archiver's dates — a card apiece above the history,
 * picked to narrow it to. Character-event banners ride the top line, light cone banners the one
 * below. The standard and departure warps run between banners and carry no end, so the date
 * window leaves them out on its own */
function CurrentBanners({ current }: { current: number[] }) {
  const { t } = useTranslation('warpHistoryTab')
  const banners = useWarpHistoryStore((s) => s.banners)
  const bannerFilter = useWarpHistoryStore((s) => s.bannerFilter)
  const setActivePool = useWarpHistoryStore((s) => s.setActivePool)
  const setBannerFilter = useWarpHistoryStore((s) => s.setBannerFilter)
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const baseUrl = httpBaseUrl(websocketUrl)

  if (current.length === 0) return null

  const card = (gachaId: number) => (
    <BannerArtCard
      key={gachaId}
      gachaId={gachaId}
      banner={banners?.[gachaId]}
      baseUrl={baseUrl}
      active={bannerFilter === gachaId}
      onPick={() => {
        // Picking the chosen banner again lets it go, back to every banner
        if (bannerFilter === gachaId) {
          setBannerFilter(null)
          return
        }
        const pool = poolOfGachaId(gachaId)
        if (pool != null) setActivePool(pool)
        setBannerFilter(gachaId)
      }}
    />
  )

  // The light cone pools ride the lower line; every other current banner is a character event
  const characterIds = current.filter((gachaId) => !isLightConeBanner(gachaId))
  const lightConeIds = current.filter(isLightConeBanner)

  return (
    <Flex direction='column' gap={8}>
      <Text size='sm' fw={600} c='dimmed'>
        {t(($) => $.CurrentBanners.Title)}
      </Text>
      {characterIds.length > 0 && (
        <div style={CARD_ROW_STYLE}>
          {characterIds.map(card)}
        </div>
      )}
      {lightConeIds.length > 0 && (
        <div style={CARD_ROW_STYLE}>
          {lightConeIds.map(card)}
        </div>
      )}
    </Flex>
  )
}

/** Every 5★ the active pool has pulled, newest first — the card across the whole row below the
 * current banners and the stats. Each chip wears the item's icon beside a donut carrying the
 * pity the 5★ landed on: its ring slides from green at a fresh pity to red at the banner's hard
 * pity, and the chip's background takes a subtle tint of the result's color while the number
 * reads plainly in the default text color. The banner filter narrows the strip, the rarity
 * filter leaves it alone. Picking a chip narrows the history to that banner, as the pills do */
function FiveStarStrip({ fiveStars }: { fiveStars: WarpHistoryPull[] }) {
  const { t } = useTranslation('warpHistoryTab')
  const bannerFilter = useWarpHistoryStore((s) => s.bannerFilter)
  const setBannerFilter = useWarpHistoryStore((s) => s.setBannerFilter)

  if (fiveStars.length === 0) {
    return (
      <Text size='sm' fw={600} c='dimmed'>
        {t(($) => $.FiveStarStrip.Title, { total: 0 })}
      </Text>
    )
  }

  return (
    <Flex direction='column' gap={6}>
      <Text size='sm' fw={600} c='dimmed'>
        {t(($) => $.FiveStarStrip.Title, { total: fiveStars.length })}
      </Text>
      <Group gap={6} wrap='wrap'>
        {fiveStars.map((pull) => {
          const active = bannerFilter === pull.gachaId
          return (
            <Tooltip key={pull.key} label={pull.name}>
              <UnstyledButton
                type='button'
                aria-pressed={active}
                onClick={() => setBannerFilter(active ? null : pull.gachaId)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '3px 5px',
                  borderRadius: 8,
                  background: `color-mix(in srgb, ${RESULT_CHIP_TINTS[pull.result ?? 'none']} ${CHIP_TINT_SHARE}%, var(--mantine-color-dark-6))`,
                  boxShadow: active ? '0 0 0 2px var(--mantine-primary-color-filled)' : undefined,
                }}
              >
                {fiveStarAvatar(pull.itemId)}
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    border: `2px solid ${pityRingColor(pull)}`,
                    fontSize: 12,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {pull.pity ?? '—'}
                </span>
              </UnstyledButton>
            </Tooltip>
          )
        })}
      </Group>
    </Flex>
  )
}

const RARITY_OPTIONS = [5, 4, 3]

/** Stats about the currently filtered pools and banners, the card beside the current banners,
 * above the 5★ strip. The averages and the win rate read to one decimal; a stat the pulls
 * decide nothing for shows a dash. The standard and departure warps report no 50/50 outcome,
 * so they get no win rate row, and the departure warp runs no rolling pity, so it gets no
 * current pity row */
function StatsSection({ pool, pulls, currentFiveStarPity }: { pool: number | null, pulls: WarpHistoryPull[], currentFiveStarPity: number | null }) {
  const { t } = useTranslation('warpHistoryTab')
  const stats = useMemo(() => warpStats(pulls), [pulls])
  const rows: [string, string][] = [
    [t(($) => $.Stats.TotalWarps), String(stats.total)],
    [t(($) => $.Stats.FiveStarWarps), String(stats.fiveStars)],
    [t(($) => $.Stats.FourStarWarps), String(stats.fourStars)],
  ]
  // The departure warp's one-time guarantee isn't a counter to stand at, so it shows no current pity
  if (pool !== 2) {
    rows.push([t(($) => $.Stats.CurrentFiveStarPity), currentFiveStarPity != null ? String(currentFiveStarPity) : '—'])
  }
  rows.push(
    [t(($) => $.Stats.AvgFiveStarPity), stats.avgFiveStarPity != null ? stats.avgFiveStarPity.toFixed(1) : '—'],
    [t(($) => $.Stats.AvgFourStarPity), stats.avgFourStarPity != null ? stats.avgFourStarPity.toFixed(1) : '—'],
  )
  if (pool !== 1 && pool !== 2) {
    rows.push([t(($) => $.Stats.WinRate), stats.fiftyFiftyWinRate != null ? `${(stats.fiftyFiftyWinRate * 100).toFixed(1)}%` : '—'])
  }

  return (
    <Flex direction='column' gap={6}>
      <Text size='sm' fw={600} c='dimmed'>
        {t(($) => $.Stats.Title)}
      </Text>
      {rows.map(([label, value]) => (
        <Flex key={label} justify='space-between' gap={8}>
          <Text size='sm' c='dimmed'>
            {label}
          </Text>
          <Text size='sm' fw={600}>
            {value}
          </Text>
        </Flex>
      ))}
    </Flex>
  )
}

export function WarpHistoryTab() {
  const { t } = useTranslation('warpHistoryTab')
  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const hasScan = useScannerState((s) => s.lastScanData != null)
  const standing = useArchiverStanding()

  useWarpHistorySync()

  let content: ReactNode
  if (!ingest) {
    content = <Placeholder text={t(($) => $.Placeholder.IngestOff)} />
  } else if (!connected) {
    content = <Placeholder text={t(($) => $.Placeholder.Disconnected)} />
  } else if (hasScan || standing === 'known') {
    // A scan loads the history at once; without one, the history loads once the archiver
    // confirms it holds the account — no need to wait for the scanner to send it again
    content = <HistoryBody />
  } else if (standing === 'unknown') {
    content = <Placeholder text={t(($) => $.Placeholder.WaitingForScan)} />
  } else {
    content = <LoadingPlaceholder />
  }

  return (
    <Flex direction='column' align='center' gap='xl' style={{ maxWidth: '90%', width: '100%' }}>
      <Text fw={600} fz={28} mt={15}>
        {t(($) => $.Title)}
      </Text>
      {content}
    </Flex>
  )
}

function Placeholder({ text }: { text: string }) {
  return (
    <Paper withBorder p={16} style={{ width: '100%' }}>
      <Center h={120}>
        <Text c='dimmed'>{text}</Text>
      </Center>
    </Paper>
  )
}

function LoadingPlaceholder() {
  return (
    <Paper withBorder p={16} style={{ width: '100%' }}>
      <Center h={120}>
        <Loader />
      </Center>
    </Paper>
  )
}

function HistoryBody() {
  const { t } = useTranslation('warpHistoryTab')
  const pulls = useWarpHistoryStore((s) => s.pulls)
  const gacha = useWarpHistoryStore((s) => s.gacha)
  const loading = useWarpHistoryStore((s) => s.loading)
  const error = useWarpHistoryStore((s) => s.error)
  const activePool = useWarpHistoryStore((s) => s.activePool)
  const bannerFilter = useWarpHistoryStore((s) => s.bannerFilter)
  const rarityFilter = useWarpHistoryStore((s) => s.rarityFilter)
  const banners = useWarpHistoryStore((s) => s.banners)
  const setActivePool = useWarpHistoryStore((s) => s.setActivePool)
  const setBannerFilter = useWarpHistoryStore((s) => s.setBannerFilter)
  const setRarityFilter = useWarpHistoryStore((s) => s.setRarityFilter)
  const clearFilters = useWarpHistoryStore((s) => s.clearFilters)
  const fetchHistory = useWarpHistoryStore((s) => s.fetchHistory)

  // Get scanner state for refresh
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const scannedUid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? null)
  const selectedUid = useScannerState((s) => s.selectedUid)
  const uid = scannedUid ?? selectedUid
  const baseUrl = httpBaseUrl(websocketUrl)

  // Every pool the archiver numbers gets a tab, whether the history has pulls of it or not —
  // the collab warps especially, so their banners can be picked before the first pull lands —
  // then any warp type the history carries that the archiver doesn't number
  const presentPools = useMemo(() => {
    const present = new Set(pulls.map((pull) => pull.gachaType))
    return [
      ...POOL_GACHA_TYPES,
      ...[...present].filter((gachaType) => !POOL_GACHA_TYPES.includes(gachaType)),
    ]
  }, [pulls])

  // A pick the history no longer has falls back to the first pool it does have — and a history
  // with no pulls of its own to the first pool the switch offers
  const pool = activePool != null && presentPools.includes(activePool)
    ? activePool
    : presentPools.find((gachaType) => pulls.some((pull) => pull.gachaType === gachaType)) ?? presentPools[0] ?? null

  // Every 5★ the active pool has pulled, newest first — the banner filter narrows the strip,
  // the rarity filter leaves it alone
  const fiveStars = useMemo(
    () =>
      pulls.filter(
        (pull) =>
          pull.rarity === 5
          && pull.gachaType === pool
          && (bannerFilter == null || pull.gachaId === bannerFilter),
      ),
    [pulls, pool, bannerFilter],
  )

  // The pulls the stats read: the active pool narrowed by the banner pick — the rarity filter
  // leaves them alone, as it leaves the 5★ strip alone
  const statPulls = useMemo(
    () =>
      pulls.filter(
        (pull) =>
          pull.gachaType === pool
          && (bannerFilter == null || pull.gachaId === bannerFilter),
      ),
    [pulls, pool, bannerFilter],
  )

  // The pity the pool stands at right now, as the archiver's standing reports it — the pool's
  // own state, shared across its concurrent banners, so the banner filter leaves it alone.
  // Null until the standing arrives, or for a pool the archiver doesn't report
  const currentFiveStarPity = pool != null ? gacha?.pools[pool]?.pity5 ?? null : null

  const filtered = useMemo(
    () =>
      pulls.filter((pull) =>
        (pool == null || pull.gachaType === pool)
        && (bannerFilter == null || pull.gachaId === bannerFilter)
        && (rarityFilter.length === 0 || rarityFilter.includes(pull.rarity))
      ),
    [pulls, pool, bannerFilter, rarityFilter],
  )

  // The banner switch shows the active pool's banners, laid out newest first
  const timeline = useMemo(
    () => bannerTimeline(pulls.filter((pull) => pull.gachaType === pool), banners),
    [pulls, pool, banners],
  )

  // The banners running right now, for the header strip above the filters
  const current = useMemo(() => currentBannerIds(banners), [banners])

  if (error && pulls.length === 0) {
    return (
      <Paper withBorder p={16} style={{ width: '100%' }}>
        <Center h={120}>
          <Text c='red'>{t(($) => $.Error, { message: error })}</Text>
        </Center>
      </Paper>
    )
  }

  if (loading && pulls.length === 0) {
    return <LoadingPlaceholder />
  }

  const anyFilter = bannerFilter != null || rarityFilter.length > 0

  return (
    <Paper withBorder p={16} style={{ width: '100%' }} pos='relative'>
      {pool == null
        ? (
          <Center h={120}>
            <Text>{t(($) => $.Empty)}</Text>
          </Center>
        )
        : (
          <Flex direction='column' gap='md'>
            {
              /* The header: the current banners and the stats side by side — the banners at 70%,
                the stats at 30% — with the 5★ strip across the whole row below. The split holds
                at every width; the banner cards scale down to fit their column */
            }
            <Grid columns={10} gap='md'>
              {current.length > 0 && (
                <Grid.Col span={7}>
                  <Paper withBorder p={12} h='100%'>
                    <CurrentBanners current={current} />
                  </Paper>
                </Grid.Col>
              )}
              <Grid.Col span={current.length > 0 ? 3 : 10}>
                <Paper withBorder p={12} h='100%'>
                  <StatsSection pool={pool} pulls={statPulls} currentFiveStarPity={currentFiveStarPity} />
                </Paper>
              </Grid.Col>
              <Grid.Col span={10}>
                <Paper withBorder p={12}>
                  <FiveStarStrip fiveStars={fiveStars} />
                </Paper>
              </Grid.Col>
            </Grid>
            {
              /* All the filtering controls — which banner, which pool, which rarities — in a
                single bordered strip */
            }
            <Paper withBorder p={12}>
              <Flex direction='column' gap='sm'>
                <Tabs value={String(pool)} onChange={(value) => setActivePool(value == null ? null : Number(value))} variant='pills'>
                  <Tabs.List>
                    {presentPools.map((gachaType) => (
                      <Tabs.Tab key={gachaType} value={String(gachaType)}>
                        {t(POOL_TITLE_KEYS[gachaType] ?? POOL_OTHER_TITLE_KEY)}
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                </Tabs>
                <Flex gap='sm' wrap='wrap' align='center'>
                  <Group gap={6} wrap='wrap'>
                    {RARITY_OPTIONS.map((rarity) => {
                      const active = rarityFilter.includes(rarity)
                      return (
                        <Button
                          key={rarity}
                          type='button'
                          size='compact-sm'
                          radius='xl'
                          // The pill itself takes the rarity's color only when on; the label keeps
                          // the rarity column's colors in both states
                          variant={'default'}
                          color={active ? RARITY_COLORS[rarity] : undefined}
                          aria-pressed={active}
                          // Keeps each pill's label on one line; the row wraps instead
                          style={{ whiteSpace: 'nowrap' }}
                          onClick={() => {
                            // Picking the chosen rarity again lets it go
                            setRarityFilter(
                              active
                                ? rarityFilter.filter((r) => r !== rarity)
                                : [...rarityFilter, rarity],
                            )
                          }}
                        >
                          <Text
                            component='span'
                            fw={600}
                            c={active ? RARITY_COLORS[rarity] : 'white'}
                            style={active ? { textShadow: OVER_PORTRAIT_SHADOW } : undefined}
                          >
                            {rarity}★
                          </Text>
                        </Button>
                      )
                    })}
                  </Group>
                  {anyFilter && (
                    <Button variant='subtle' size='xs' onClick={clearFilters}>
                      {t(($) => $.Filters.Clear)}
                    </Button>
                  )}
                  {baseUrl && uid != null && (
                    <Tooltip label={t(($) => $.Filters.Refresh)}>
                      <Button
                        variant='subtle'
                        size='xs'
                        leftSection={<IconRefresh size={14} />}
                        onClick={() => {
                          // The record is read whole — the archiver's history is the only source
                          void fetchHistory(baseUrl, uid)
                        }}
                      >
                        {t(($) => $.Filters.Refresh)}
                      </Button>
                    </Tooltip>
                  )}
                </Flex>
                {timeline.length > 0 && pool !== 1 && pool !== 2 && (
                  <>
                    <Flex direction='column' gap={6}>
                      <Divider />
                      {
                        /*
                      The active pool's banners, newest first; wraps onto as many lines as it needs.
                      The standard and departure warps have a single banner between them, so there's
                      nothing to switch between there
                      */
                      }
                      <Text size='sm' fw={600} c='dimmed'>
                        {t(($) => $.PulledBanners.Title)}
                      </Text>
                      <Group gap={6} wrap='wrap'>
                        {timeline.map((gachaId) => {
                          const banner = banners?.[gachaId]
                          const bannerPool = poolOfGachaId(gachaId)
                          const active = bannerFilter === gachaId
                          return (
                            <Button
                              key={gachaId}
                              type='button'
                              size='compact-sm'
                              radius='xl'
                              variant={active ? 'filled' : 'default'}
                              aria-pressed={active}
                              leftSection={featuredAvatar(banner, bannerPool)}
                              // Keeps each pill's icon and name on one line; the row wraps instead
                              style={{ whiteSpace: 'nowrap' }}
                              onClick={() => {
                                // Picking the chosen banner again lets it go, back to every banner of the pool
                                if (active) {
                                  setBannerFilter(null)
                                } else {
                                  setBannerFilter(gachaId)
                                }
                              }}
                            >
                              {bannerPool === 1 || bannerPool === 2
                                ? t(POOL_TITLE_KEYS[bannerPool] ?? POOL_OTHER_TITLE_KEY)
                                : featuredName(banner?.title) ?? t(($) => $.Filters.BannerOption, { id: gachaId })}
                            </Button>
                          )
                        })}
                      </Group>
                    </Flex>
                  </>
                )}
              </Flex>
            </Paper>
            {filtered.length === 0
              ? (
                <Center h={120}>
                  <Text>{anyFilter ? t(($) => $.EmptyFiltered) : t(($) => $.Empty)}</Text>
                </Center>
              )
              // The standard and departure warps report no 50/50 outcome, so their tables
              // carry no Result column
              : <PoolSection pulls={filtered} showResult={pool !== 1 && pool !== 2} />}
            <LoadingOverlay visible={loading} />
          </Flex>
        )}
    </Paper>
  )
}

function PoolSection({ pulls, showResult }: { pulls: WarpHistoryPull[], showResult: boolean }) {
  const { t } = useTranslation('warpHistoryTab')
  const revealingKeys = useWarpHistoryStore((s) => s.revealingKeys)
  const lines = useMemo(() => collapseThreeStar(pulls), [pulls])
  // The section grows a page at a time as its bottom comes into view, so a deep history
  // doesn't render all at once
  const [shownCount, setShownCount] = useState(PAGE_SIZE)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const hasMore = lines.length > shownCount

  // A new list — another pool, another filter, a pull just landing — starts the section over
  useEffect(() => {
    setShownCount(PAGE_SIZE)
  }, [pulls])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (sentinel == null) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setShownCount((count) => count + PAGE_SIZE)
      },
      { rootMargin: '300px 0px', threshold: 0 },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore])

  const shown = lines.slice(0, shownCount)

  return (
    <Paper withBorder p={12}>
      <Text size='sm' fw={600} c='dimmed' mb={4}>
        {t(($) => $.Pulls.Title)}
      </Text>
      <Flex align='center' gap={8} mb={8}>
        <Badge size='sm' variant='light'>
          {pulls.length}
        </Badge>
        {hasMore && (
          <Text size='sm' c='dimmed'>
            {t(($) => $.ShowingLatest, { shown: shown.length, total: pulls.length })}
          </Text>
        )}
      </Flex>
      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t(($) => $.Columns.Time)}</Table.Th>
            <Table.Th>{t(($) => $.Columns.Pity)}</Table.Th>
            <Table.Th>{t(($) => $.Columns.Item)}</Table.Th>
            <Table.Th>{t(($) => $.Columns.Rarity)}</Table.Th>
            {showResult && <Table.Th>{t(($) => $.Columns.Result)}</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {shown.map((line, index) =>
            line.kind === 'pull'
              // Keyed on the pull alone, not the render position: prepending a new pull
              // shouldn't remount the rows below it and restart their entrance animations
              ? (
                <PullRow
                  key={line.pull.key}
                  pull={line.pull}
                  showResult={showResult}
                  animDelay={revealingKeys[line.pull.key] ?? null}
                />
              )
              : <RunRow key={`run-${index}`} run={line.run} showResult={showResult} />
          )}
        </Table.Tbody>
      </Table>
      {hasMore && <div ref={sentinelRef} style={{ height: 1 }} />}
    </Paper>
  )
}

function RunRow({ run, showResult }: { run: ThreeStarRun, showResult: boolean }) {
  const { t } = useTranslation('warpHistoryTab')

  return (
    <Table.Tr>
      <Table.Td c='dimmed'>
        {new Date(run.time).toLocaleString()}
      </Table.Td>
      <Table.Td c='dimmed'>
        {run.pity ?? '—'}
      </Table.Td>
      <Table.Td c='dimmed'>
        {t(($) => $.Collapsed, { times: run.count })}
      </Table.Td>
      <Table.Td>
        <Text component='span' fw={600} c={RARITY_COLORS[3]}>
          3★
        </Text>
      </Table.Td>
      {showResult && <Table.Td c='dimmed' />}
    </Table.Tr>
  )
}

function PullRow({
  pull,
  showResult,
  animDelay,
}: {
  pull: WarpHistoryPull,
  showResult: boolean,
  /** When set, the row makes an entrance — this is its stagger within the batch's reveal walk
   * (computed in the store's matchReveals); null for pulls that arrived with the history and
   * don't animate */
  animDelay: number | null,
}) {
  const { t } = useTranslation('warpHistoryTab')
  // Character pulls resolve through the character registry; light cones have no entry there
  const characterConfig = getCharacterConfig(String(pull.itemId) as CharacterId)
  // A Novaflare character's entry shows its upgraded `${id}b1` kit: the base kit's art is the
  // grayed-out deprecated form, and its color may be the deprecated black (Seele's, for one)
  const kitId = characterConfig != null ? novaflareKitId(pull.itemId) ?? String(pull.itemId) : null
  const showcaseColor = kitId != null
    ? getCharacterConfig(kitId as CharacterId)?.display.showcaseColor
    : undefined
  // The Characters-tab treatment for 5 star characters: their portrait drawn inline in the Item
  // column, the character's theme color tinting the row like a card
  const portraitUrl = pull.rarity === 5 && kitId != null ? Assets.getCharacterPreviewById(kitId) : null
  const rowTint = showcaseColor != null && portraitUrl != null
    ? oklchCharacterListColor(showcaseColor, true, DEFAULT_CONFIG)
    : undefined

  // Only the pulls a recent GachaResult event announced make an entrance; the delay is the
  // batch's reveal walk position, computed in the store
  const shouldAnimate = animDelay != null

  // The banner's tab art, laid under the Result column as its backdrop
  const tabUrl = useBannerTabArt(pull.gachaId)

  // The item's icon: a 5 star character's portrait — the upgraded kit's preview at the crop the
  // row's background used to carry, drawn inline so its left edge lines up with the other entries'
  // avatars — a 4 or 5 star light cone's icon, or a 4 star character's avatar. The 3 star light
  // cones stay text — too many to single out
  const itemId = String(pull.itemId)
  const itemIcon = portraitUrl != null
    ? (
      <div style={{ position: 'relative', width: PORTRAIT_W, height: PORTRAIT_H, overflow: 'hidden', flexShrink: 0 }}>
        <img
          src={portraitUrl}
          alt=''
          draggable={false}
          decoding='async'
          style={{
            position: 'absolute',
            display: 'block',
            left: 0,
            // The face — about a third of the way down the preview — lands in the strip's middle
            top: PORTRAIT_H / 2 - PORTRAIT_IMG_H * 0.31,
            height: PORTRAIT_IMG_H,
            width: 'auto',
          }}
        />
      </div>
    )
    : kitId != null
    ? <img src={Assets.getCharacterAvatarById(kitId)} className={iconClasses.icon20} alt='' />
    : pull.rarity >= 4 && isLightCone(pull.itemId)
    ? <img src={Assets.getLightConeIconById(itemId)} className={iconClasses.icon20} alt='' />
    : null

  // The row's edges fade: the character's theme color on the left, how the pull turned out on
  // the right. Inline, so it covers the table's striped and hover row backgrounds.
  const stops: string[] = []
  const fadeAlpha = pull.rarity === 4 ? FOUR_STAR_FADE_ALPHA : FADE_ALPHA
  if (showcaseColor) stops.push(`${edgeFade(showcaseColor, fadeAlpha)} 0%`, `transparent ${LEFT_FADE_END}%`)
  if (pull.result) stops.push(`transparent ${RIGHT_FADE_START}%`, `${edgeFade(RESULT_FADE_COLORS[pull.result], fadeAlpha)} 100%`)

  // The Result cell lays a stronger version of that fade over the banner's art, so it reads on
  // top of the image instead of hiding behind it
  const resultFade = pull.result != null
    ? `linear-gradient(90deg, transparent ${RIGHT_FADE_START}%, ${edgeFade(RESULT_FADE_COLORS[pull.result], fadeAlpha * 2)} 100%)`
    : null

  // The row's background: the character-color tint plus the edge fades
  const layers: string[] = []
  if (stops.length > 0) layers.push(`linear-gradient(90deg, ${stops.join(', ')})`)

  const rowStyle: CSSProperties | undefined = rowTint == null && layers.length === 0
    ? undefined
    : {
      ...(rowTint != null && { backgroundColor: rowTint }),
      ...(layers.length > 0 && {
        backgroundImage: layers.join(', '),
        backgroundRepeat: 'no-repeat',
      }),
    }

  // The treated row sheds its cells' vertical padding so the portrait runs the full row height,
  // edge to edge, the way the old row background painted it; the strip's fixed height stands in
  // for the row's content height, so these rows stay level with the others
  const cellStyle = portraitUrl != null ? { paddingTop: 0, paddingBottom: 0 } : undefined

  return (
    <Table.Tr
      style={animDelay != null ? { ...rowStyle, animationDelay: `${animDelay}ms` } : rowStyle}
      className={shouldAnimate ? styles['pull-row-enter'] : undefined}
    >
      <Table.Td style={cellStyle}>
        {new Date(pull.time).toLocaleString()}
      </Table.Td>
      <Table.Td style={cellStyle}>
        {pull.pity ?? '—'}
      </Table.Td>
      <Table.Td style={cellStyle}>
        <Flex gap={6} align='center'>
          {itemIcon}
          <Text component='span' c={showcaseColor}>
            {pull.name}
          </Text>
        </Flex>
      </Table.Td>
      <Table.Td style={cellStyle}>
        {pull.rarity > 0
          ? (
            <Text component='span' fw={600} c={RARITY_COLORS[pull.rarity]}>
              {pull.rarity}★
            </Text>
          )
          : '—'}
      </Table.Td>
      {showResult && (
        <Table.Td style={{ ...cellStyle, position: 'relative' }}>
          <div style={resultColumnBackdrop(tabUrl, resultFade)} />
          <span style={{ position: 'relative', textShadow: OVER_PORTRAIT_SHADOW }}>
            {pull.result != null ? t(RESULT_KEYS[pull.result]) : ''}
          </span>
        </Table.Td>
      )}
    </Table.Tr>
  )
}
