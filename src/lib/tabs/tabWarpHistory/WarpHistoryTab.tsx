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
import { IconRefresh, IconPlus } from '@tabler/icons-react'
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
  currentFiveStarPityOf,
  isLightCone,
  isLightConeBanner,
  parseBannerArt,
  POOL_GACHA_TYPES,
  poolOfGachaId,
  type PullWithPity,
  type ThreeStarRun,
  useWarpHistoryStore,
  type WarpBanner,
  type WarpPullResult,
  warpStats,
  withPity,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import {
  httpBaseUrl,
  useArchiverStanding,
  useWarpHistorySync,
} from 'lib/tabs/tabWarpHistory/useWarpHistorySync'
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
import styles from './WarpHistoryTab.module.css'
import { type CharacterId } from 'types/character'

/** How many rows a pool's section shows at first; scrolling its bottom into view adds another page */
const PAGE_SIZE = 200

/** Entrance animation timings for pulls a GachaResult event just added: the batch reveals one
 * row at a time, oldest first, this many milliseconds apart; when the reveal reaches a 5★ the
 * batch pauses this long before the 5★ shows itself, and the pulls after it wait out the pause
 * too — so a 5★ anywhere in the batch reveals in the middle of the sequence, not tacked on last */
const REVEAL_STEP_MS = 100
const FIVE_STAR_REVEAL_MS = 3000

const RARITY_COLORS: Record<number, string> = {
  5: 'yellow',
  4: 'grape',
  3: 'blue',
}

/** The keys are typed as literals so i18next's type augmentation resolves them to their strings —
 * left as plain `string`, the typed t() falls back to a union that includes the resource tree's
 * object nodes, which aren't renderable */
type PoolTitleKey =
  | 'Pools.Character'
  | 'Pools.LightCone'
  | 'Pools.Standard'
  | 'Pools.CollabCharacter'
  | 'Pools.CollabLightCone'
  | 'Pools.Departure'

const POOL_TITLE_KEYS: Record<number, PoolTitleKey> = {
  11: 'Pools.Character',
  12: 'Pools.LightCone',
  1: 'Pools.Standard',
  21: 'Pools.CollabCharacter',
  22: 'Pools.CollabLightCone',
  2: 'Pools.Departure',
}

type ResultKey = 'Results.Won' | 'Results.Lost' | 'Results.Guaranteed'

const RESULT_KEYS: Record<WarpPullResult, ResultKey> = {
  won: 'Results.Won',
  lost: 'Results.Lost',
  guaranteed: 'Results.Guaranteed',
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
function hardPityOf(pull: PullWithPity): number {
  return isLightConeBanner(pull.gachaId) ? 80 : poolOfGachaId(pull.gachaId) === 2 ? 50 : 90
}

/** The pity donut's ring color at a pull's pity: green at a fresh pity, sliding through yellow
 * to red at the banner's hard pity */
function pityRingColor(pull: PullWithPity): string {
  const share = Math.min(pull.pity / hardPityOf(pull), 1)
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
 * banner the pull belongs to — the archiver serves the art as JXL for the browser to decode.
 * A dark scrim lays the art back as a watermark, and a mask fades the whole stack out toward the
 * cell's left edge, so the art melts into the row instead of cutting off hard where the cell
 * starts */
function resultColumnBackdrop(gachaId: number, fade: string | null): CSSProperties {
  const art = `url("https://reliquary-archiver.svc.home-cluster.local/info/banners/${gachaId}/art/tab")`
  const scrim = 'linear-gradient(rgba(255, 255, 255, 0.1), rgba(27, 27, 27, 0.49))'
  const mask = 'linear-gradient(90deg, transparent 0%, black 40%)'
  if (fade == null) {
    return {
      position: 'absolute',
      inset: 0,
      backgroundImage: `${scrim}, ${art}`,
      backgroundSize: 'auto, cover',
      backgroundPosition: '0 0, center',
      backgroundRepeat: 'no-repeat',
      maskImage: mask,
      WebkitMaskImage: mask,
    }
  }
  return {
    position: 'absolute',
    inset: 0,
    backgroundImage: `${fade}, ${scrim}, ${art}`,
    backgroundSize: 'auto, auto, cover',
    backgroundPosition: '0 0, 0 0, center',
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
    void (async () => {
      try {
        const response = await fetch(`${baseUrl}/info/banners/${gachaId}/art`)
        if (!response.ok) throw new Error(`the archiver answered ${response.status}`)
        const parsed = parseBannerArt(await response.json())
        bannerArtCache.set(gachaId, parsed)
        if (!cancelled) setArt(parsed)
      } catch {
        bannerArtCache.set(gachaId, null)
        if (!cancelled) setArt(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [gachaId, baseUrl])
  return art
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
              src={baseUrl != null ? `${baseUrl}${layer.url}` : undefined}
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
        {t('CurrentBanners.Title')}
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
function FiveStarStrip({ fiveStars }: { fiveStars: PullWithPity[] }) {
  const { t } = useTranslation('warpHistoryTab')
  const bannerFilter = useWarpHistoryStore((s) => s.bannerFilter)
  const setBannerFilter = useWarpHistoryStore((s) => s.setBannerFilter)

  if (fiveStars.length === 0) {
    return (
      <Text size='sm' fw={600} c='dimmed'>
        {t('FiveStarStrip.Title', { total: 0 })}
      </Text>
    )
  }

  return (
    <Flex direction='column' gap={6}>
      <Text size='sm' fw={600} c='dimmed'>
        {t('FiveStarStrip.Title', { total: fiveStars.length })}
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
                  {pull.pity}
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
function StatsSection({ pool, pulls, currentFiveStarPity }: { pool: number | null, pulls: PullWithPity[], currentFiveStarPity: number | null }) {
  const { t } = useTranslation('warpHistoryTab')
  const stats = useMemo(() => warpStats(pulls), [pulls])
  const rows: [string, string][] = [
    [t('Stats.TotalWarps'), String(stats.total)],
    [t('Stats.FiveStarWarps'), String(stats.fiveStars)],
    [t('Stats.FourStarWarps'), String(stats.fourStars)],
  ]
  // The departure warp's one-time guarantee isn't a counter to stand at, so it shows no current pity
  if (pool !== 2) {
    rows.push([t('Stats.CurrentFiveStarPity'), currentFiveStarPity != null ? String(currentFiveStarPity) : '—'])
  }
  rows.push(
    [t('Stats.AvgFiveStarPity'), stats.avgFiveStarPity != null ? stats.avgFiveStarPity.toFixed(1) : '—'],
    [t('Stats.AvgFourStarPity'), stats.avgFourStarPity != null ? stats.avgFourStarPity.toFixed(1) : '—'],
  )
  if (pool !== 1 && pool !== 2) {
    rows.push([t('Stats.WinRate'), stats.fiftyFiftyWinRate != null ? `${(stats.fiftyFiftyWinRate * 100).toFixed(1)}%` : '—'])
  }

  return (
    <Flex direction='column' gap={6}>
      <Text size='sm' fw={600} c='dimmed'>
        {t('Stats.Title')}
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
    content = <Placeholder text={t('Placeholder.IngestOff')} />
  } else if (!connected) {
    content = <Placeholder text={t('Placeholder.Disconnected')} />
  } else if (hasScan || standing === 'known') {
    // A scan loads the history at once; without one, the history loads once the archiver
    // confirms it holds the account — no need to wait for the scanner to send it again
    content = <HistoryBody />
  } else if (standing === 'unknown') {
    content = <Placeholder text={t('Placeholder.WaitingForScan')} />
  } else {
    content = <LoadingPlaceholder />
  }

  return (
    <Flex direction='column' align='center' gap='xl' style={{ maxWidth: '90%', width: '100%' }}>
      <Text fw={600} fz={28} mt={15}>
        {t('Title')}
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
  const fetchPulls = useWarpHistoryStore((s) => s.fetchPulls)
  const forceFullRefresh = useWarpHistoryStore((s) => s.forceFullRefresh)
  const fetchUnconfirmed = useWarpHistoryStore((s) => s.fetchUnconfirmed)
  const fetchConfirmedSince = useWarpHistoryStore((s) => s.fetchConfirmedSince)
  
  // Get scanner state for refresh
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const scannedUid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? null)
  const selectedUid = useScannerState((s) => s.selectedUid)
  const uid = scannedUid ?? selectedUid
  const baseUrl = httpBaseUrl(websocketUrl)
  const debugMode = useScannerState((s) => s.debugMode)
  const appendGachaResult = useWarpHistoryStore((s) => s.appendGachaResult)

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

  // Pity counts over every pull of the history — the filters below decide which rows show,
  // not which pulls the counters walked past
  const pullsWithPity = useMemo(() => withPity(pulls), [pulls])

  // Every 5★ the active pool has pulled, newest first — the banner filter narrows the strip,
  // the rarity filter leaves it alone
  const fiveStars = useMemo(
    () =>
      pullsWithPity.filter(
        (pull) =>
          pull.rarity === 5
          && pull.gachaType === pool
          && (bannerFilter == null || pull.gachaId === bannerFilter),
      ),
    [pullsWithPity, pool, bannerFilter],
  )

  // The pulls the stats read: the active pool narrowed by the banner pick — the rarity filter
  // leaves them alone, as it leaves the 5★ strip alone
  const statPulls = useMemo(
    () =>
      pullsWithPity.filter(
        (pull) =>
          pull.gachaType === pool
          && (bannerFilter == null || pull.gachaId === bannerFilter),
      ),
    [pullsWithPity, pool, bannerFilter],
  )

  // The pity the pool stands at right now — its newest pull's counter, back to zero straight
  // after a 5★. Pity is the pool's own state, shared across its concurrent banners, so the
  // banner filter leaves it alone
  const currentFiveStarPity = useMemo(
    () => currentFiveStarPityOf(pullsWithPity, pool),
    [pullsWithPity, pool],
  )

  const filtered = useMemo(
    () =>
      pullsWithPity.filter((pull) =>
        (pool == null || pull.gachaType === pool)
        && (bannerFilter == null || pull.gachaId === bannerFilter)
        && (rarityFilter.length === 0 || rarityFilter.includes(pull.rarity))
      ),
    [pullsWithPity, pool, bannerFilter, rarityFilter],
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
          <Text c='red'>{t('Error', { message: error })}</Text>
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
            <Text>{t('Empty')}</Text>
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
                        {t(POOL_TITLE_KEYS[gachaType] ?? 'Pools.Other')}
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
                      {t('Filters.Clear')}
                    </Button>
                  )}
                  {baseUrl && uid != null && (
                    <Tooltip label={t('Filters.Refresh') /* Refresh */}>
                      <Button
                        variant='subtle'
                        size='xs'
                        leftSection={<IconRefresh size={14} />}
                        onClick={() => {
                          if (debugMode) {
                            // Debug mode: force full refresh - clears existing pulls first
                            void forceFullRefresh(baseUrl, uid)
                          } else {
                            // Normal mode: incremental fetch
                            if (pulls.length === 0) {
                              // No entries — full fetch
                              void fetchPulls(baseUrl, uid)
                            } else {
                              // Entries exist — reconcile unconfirmed, then fetch new confirmed
                              void fetchUnconfirmed(baseUrl, uid)
                              void fetchConfirmedSince(baseUrl, uid)
                            }
                          }
                        }}
                      >
                        {t('Filters.Refresh') /* Refresh */}
                      </Button>
                    </Tooltip>
                  )}
                  {debugMode && (
                    <Tooltip label={t('Filters.DebugAddPulls') /* Add 10 random pulls */}>
                      <Button
                        variant='subtle'
                        size='xs'
                        leftSection={<IconPlus size={14} />}
                        onClick={() => {
                          const isLightCone = pool === 12 || pool === 22
                          // One ten-pull event, the way a real one arrives — a single GachaResult
                          // carrying ten results, so the rows carry batchIndex 0..9 and reveal in
                          // sequence. The 5★ lands at a random position, so its reveal can come
                          // anywhere in the walk — middle included, not just last. The fills are
                          // items the game data knows, so they read with a real name and rarity
                          const fiveStarAt = Math.floor(Math.random() * 10)
                          const fiveStarId = isLightCone ? '23000' : '1511'
                          const fills = isLightCone
                            ? ['20000', '20001', '21000', '21001']
                            : ['1001', '1002', '20000', '20001']
                          appendGachaResult({
                            banner_id: pool === 1
                              ? 1001
                              : pool === 2
                                ? 4001
                                : isLightCone
                                  ? 3000 + Math.floor(Math.random() * 1000)
                                  : 2000 + Math.floor(Math.random() * 1000),
                            banner_type: isLightCone ? 'LightCone' : pool === 1 ? 'Standard' : 'Character',
                            pull_results: Array.from({ length: 10 }, (_, i) =>
                              i === fiveStarAt ? fiveStarId : fills[Math.floor(Math.random() * fills.length)],
                            ),
                          })
                        }}
                      >
                        {t('Filters.DebugAddPulls') /* Add 10 Pulls */}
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
                        {t('PulledBanners.Title')}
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
                                ? t(POOL_TITLE_KEYS[bannerPool] ?? 'Pools.Other')
                                : featuredName(banner?.title) ?? t('Filters.BannerOption', { id: gachaId })}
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
                  <Text>{anyFilter ? t('EmptyFiltered') : t('Empty')}</Text>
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

function PoolSection({ pulls, showResult }: { pulls: PullWithPity[], showResult: boolean }) {
  const { t } = useTranslation('warpHistoryTab')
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

  // Entrance delays for the optimistic pulls a GachaResult event just added: the reveal walks
  // the batch oldest-first, a row every REVEAL_STEP_MS. When it reaches the batch's 5★ it
  // pauses FIVE_STAR_REVEAL_MS there, and every pull at or after that position waits out the
  // pause too — so a 5★ landing mid-batch reveals mid-sequence rather than last. One event is
  // one batch: its pulls all carry the event's timestamp
  const animDelays = useMemo(() => {
    const delays = new Map<string, number>()
    const batches = new Map<number, PullWithPity[]>()
    for (const pull of pulls) {
      if (!pull.optimistic) continue
      const batch = batches.get(pull.time)
      if (batch == null) batches.set(pull.time, [pull])
      else batch.push(pull)
    }
    for (const batch of batches.values()) {
      const ordered = [...batch].sort((a, b) => a.batchIndex - b.batchIndex)
      const fiveStarAt = ordered.findIndex((pull) => pull.rarity === 5)
      ordered.forEach((pull, position) => {
        const pause = fiveStarAt >= 0 && position >= fiveStarAt ? FIVE_STAR_REVEAL_MS : 0
        delays.set(pull.key, position * REVEAL_STEP_MS + pause)
      })
    }
    return delays
  }, [pulls])

  return (
    <Paper withBorder p={12}>
      <Text size='sm' fw={600} c='dimmed' mb={4}>
        {t('Pulls.Title')}
      </Text>
      <Flex align='center' gap={8} mb={8}>
        <Badge size='sm' variant='light'>
          {pulls.length}
        </Badge>
        {hasMore && (
          <Text size='sm' c='dimmed'>
            {t('ShowingLatest', { shown: shown.length, total: pulls.length })}
          </Text>
        )}
      </Flex>
      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('Columns.Time')}</Table.Th>
            <Table.Th>{t('Columns.Pity')}</Table.Th>
            <Table.Th>{t('Columns.Item')}</Table.Th>
            <Table.Th>{t('Columns.Rarity')}</Table.Th>
            {showResult && <Table.Th>{t('Columns.Result')}</Table.Th>}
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
                  animDelay={animDelays.get(line.pull.key) ?? null}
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
        {run.pity}
      </Table.Td>
      <Table.Td c='dimmed'>
        {t('Collapsed', { times: run.count })}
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
  pull: PullWithPity
  showResult: boolean
  /** When set, the row makes an entrance — this is its stagger within the batch's reveal walk
   * (see PoolSection); null for pulls that arrived with the history and don't animate */
  animDelay: number | null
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

  // Only the optimistic pulls a GachaResult event just added make an entrance; the delay is
  // the batch's reveal walk position, computed in PoolSection
  const shouldAnimate = animDelay != null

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
        {pull.pity}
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
          <div style={resultColumnBackdrop(pull.gachaId, resultFade)} />
          <span style={{ position: 'relative', textShadow: OVER_PORTRAIT_SHADOW }}>
            {pull.result != null ? t(RESULT_KEYS[pull.result]) : ''}
          </span>
        </Table.Td>
      )}
    </Table.Tr>
  )
}
