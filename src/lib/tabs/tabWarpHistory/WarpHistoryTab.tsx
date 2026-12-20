import {
  Badge,
  Button,
  Center,
  Flex,
  Group,
  Loader,
  LoadingOverlay,
  MultiSelect,
  Paper,
  Table,
  Tabs,
  Text,
} from '@mantine/core'
import { DEFAULT_CONFIG } from 'lib/characterPreview/color/colorPipelineConfig'
import { oklchCharacterListColor } from 'lib/characterPreview/color/colorUtilsOklch'
import { getCharacterConfig } from 'lib/conditionals/resolver/characterConfigRegistry'
import { Assets } from 'lib/rendering/assets'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import {
  bannerTimeline,
  collapseThreeStar,
  isLightCone,
  POOL_GACHA_TYPES,
  poolOfGachaId,
  type ThreeStarRun,
  useWarpHistoryStore,
  type WarpBanner,
  type WarpHistoryPull,
  type WarpPullResult,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import { useWarpHistorySync } from 'lib/tabs/tabWarpHistory/useWarpHistorySync'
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

const POOL_TITLE_KEYS: Record<number, string> = {
  11: 'Pools.Character',
  12: 'Pools.LightCone',
  1: 'Pools.Standard',
  21: 'Pools.CollabCharacter',
  22: 'Pools.CollabLightCone',
  2: 'Pools.Departure',
}

const RESULT_KEYS: Record<WarpPullResult, string> = {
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

/** How strongly a row's edge fade reads — the accent color mixed into transparency */
const FADE_ALPHA = 38
/** How strongly a 4 star's row fade reads — the 5 star pulls earn the stronger one */
const FOUR_STAR_FADE_ALPHA = 19
/** Where the character-color fade on a row's left edge ends, as a share of the row's width */
const LEFT_FADE_END = 28
/** Where the result-color fade on a row's right edge starts, as a share of the row's width */
const RIGHT_FADE_START = 55

/** The frost laid over a treated row's portrait — the Characters tab's frost tint, baked into
 * the gradient, since a table row's background can't carry the tab's mask */
const PORTRAIT_SCRIM = 'linear-gradient(90deg, rgba(0, 0, 0, 0.2) 0%, rgba(0, 0, 0, 0.1) 50%, transparent 100%)'

/** How tall the row's portrait stands — cropped top and bottom the way the Characters tab crops
 * its card portraits — anchored to the row's right edge */
const PORTRAIT_SIZE = 'auto 150%'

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

const RARITY_OPTIONS = [5, 4, 3].map((rarity) => ({ value: String(rarity), label: `${rarity}★` }))

export function WarpHistoryTab() {
  const { t } = useTranslation('warpHistoryTab')
  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const hasScan = useScannerState((s) => s.lastScanData != null)

  useWarpHistorySync()

  let content: ReactNode
  if (!ingest) {
    content = <Placeholder text={t('Placeholder.IngestOff')} />
  } else if (!connected) {
    content = <Placeholder text={t('Placeholder.Disconnected')} />
  } else if (!hasScan) {
    content = <Placeholder text={t('Placeholder.WaitingForScan')} />
  } else {
    content = <HistoryBody />
  }

  return (
    <Flex direction='column' align='center' gap='xl' style={{ maxWidth: 950, width: '100%' }}>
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

  const presentPools = useMemo(() => {
    const present = new Set(pulls.map((pull) => pull.gachaType))
    return [
      ...POOL_GACHA_TYPES.filter((gachaType) => present.has(gachaType)),
      ...[...present].filter((gachaType) => !POOL_GACHA_TYPES.includes(gachaType)),
    ]
  }, [pulls])

  // A pick the history no longer has falls back to the first pool it does have
  const pool = activePool != null && presentPools.includes(activePool) ? activePool : presentPools[0] ?? null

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
    return (
      <Paper withBorder p={16} style={{ width: '100%' }}>
        <Center h={120}>
          <Loader />
        </Center>
      </Paper>
    )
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
            {timeline.length > 0 && pool !== 1 && pool !== 2 && (
              // The active pool's banners, newest first; wraps onto as many lines as it needs.
              // The standard and departure warps have a single banner between them, so there's
              // nothing to switch between there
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
            )}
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
              <MultiSelect
                data={RARITY_OPTIONS}
                value={rarityFilter.map(String)}
                onChange={(value) => setRarityFilter(value.map(Number))}
                placeholder={t('Filters.Rarity')}
                clearable
                w={120}
              />
              {anyFilter && (
                <Button variant='subtle' size='xs' onClick={clearFilters}>
                  {t('Filters.Clear')}
                </Button>
              )}
            </Flex>
            {filtered.length === 0
              ? (
                <Center h={120}>
                  <Text>{anyFilter ? t('EmptyFiltered') : t('Empty')}</Text>
                </Center>
              )
              : <PoolSection pulls={filtered} />}
            <LoadingOverlay visible={loading} />
          </Flex>
        )}
    </Paper>
  )
}

function PoolSection({ pulls }: { pulls: WarpHistoryPull[] }) {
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

  return (
    <Paper withBorder p={12}>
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
            <Table.Th>{t('Columns.Item')}</Table.Th>
            <Table.Th>{t('Columns.Rarity')}</Table.Th>
            <Table.Th>{t('Columns.Result')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {shown.map((line, index) =>
            line.kind === 'pull'
              ? <PullRow key={`${line.pull.key}-${index}`} pull={line.pull} />
              : <RunRow key={`run-${index}`} run={line.run} />
          )}
        </Table.Tbody>
      </Table>
      {hasMore && <div ref={sentinelRef} style={{ height: 1 }} />}
    </Paper>
  )
}

function RunRow({ run }: { run: ThreeStarRun }) {
  const { t } = useTranslation('warpHistoryTab')

  return (
    <Table.Tr>
      <Table.Td c='dimmed'>
        {new Date(run.time).toLocaleString()}
      </Table.Td>
      <Table.Td c='dimmed'>
        {t('Collapsed', { times: run.count })}
      </Table.Td>
      <Table.Td>
        <Text component='span' fw={600} c={RARITY_COLORS[3]}>
          3★
        </Text>
      </Table.Td>
      <Table.Td c='dimmed'>
        —
      </Table.Td>
    </Table.Tr>
  )
}

function PullRow({ pull }: { pull: WarpHistoryPull }) {
  const { t } = useTranslation('warpHistoryTab')
  // Character pulls resolve through the character registry; light cones have no entry there
  const characterConfig = getCharacterConfig(String(pull.itemId) as CharacterId)
  // A Novaflare character's entry shows its upgraded `${id}b1` kit: the base kit's art is the
  // grayed-out deprecated form, and its color may be the deprecated black (Seele's, for one)
  const kitId = characterConfig != null ? novaflareKitId(pull.itemId) ?? String(pull.itemId) : null
  const showcaseColor = kitId != null
    ? getCharacterConfig(kitId as CharacterId)?.display.showcaseColor
    : undefined
  // The item's icon: a character's avatar — the upgraded kit's when it has one — or a 4 or 5
  // star light cone's icon. The 3 star light cones stay text — too many of them to single out
  const itemId = String(pull.itemId)
  const itemIcon = kitId != null
    ? <img src={Assets.getCharacterAvatarById(kitId)} className={iconClasses.icon20} alt='' />
    : pull.rarity >= 4 && isLightCone(pull.itemId)
    ? <img src={Assets.getLightConeIconById(itemId)} className={iconClasses.icon20} alt='' />
    : null

  // The Characters-tab treatment for 5 star characters: their portrait cropped into the row's
  // right edge under the tab's frost, the character's theme color tinting the row like a card
  const portraitUrl = pull.rarity === 5 && kitId != null ? Assets.getCharacterPreviewById(kitId) : null
  const rowTint = showcaseColor != null && portraitUrl != null
    ? oklchCharacterListColor(showcaseColor, true, DEFAULT_CONFIG)
    : undefined

  // The row's edges fade: the character's theme color on the left, how the pull turned out on
  // the right. Inline, so it covers the table's striped and hover row backgrounds.
  const stops: string[] = []
  const fadeAlpha = pull.rarity === 4 ? FOUR_STAR_FADE_ALPHA : FADE_ALPHA
  if (showcaseColor) stops.push(`${edgeFade(showcaseColor, fadeAlpha)} 0%`, `transparent ${LEFT_FADE_END}%`)
  if (pull.result) stops.push(`transparent ${RIGHT_FADE_START}%`, `${edgeFade(RESULT_FADE_COLORS[pull.result], fadeAlpha)} 100%`)

  // The row's background layers, topmost first: the edge fades, the frost, the portrait
  const layers: string[] = []
  if (stops.length > 0) layers.push(`linear-gradient(90deg, ${stops.join(', ')})`)
  if (portraitUrl != null) layers.push(PORTRAIT_SCRIM, `url("${portraitUrl}")`)

  const rowStyle: CSSProperties | undefined = rowTint == null && layers.length === 0
    ? undefined
    : {
      ...(rowTint != null && { backgroundColor: rowTint }),
      ...(layers.length > 0 && {
        backgroundImage: layers.join(', '),
        backgroundRepeat: 'no-repeat',
        ...(portraitUrl != null && {
          backgroundSize: `${'auto, '.repeat(layers.length - 1)}${PORTRAIT_SIZE}`,
          backgroundPosition: `${'0 0, '.repeat(layers.length - 1)}right center`,
        }),
      }),
    }

  return (
    <Table.Tr style={rowStyle}>
      <Table.Td>
        {new Date(pull.time).toLocaleString()}
      </Table.Td>
      <Table.Td>
        <Flex gap={6} align='center'>
          {itemIcon}
          <Text component='span' c={showcaseColor} style={portraitUrl != null ? { textShadow: OVER_PORTRAIT_SHADOW } : undefined}>
            {pull.name}
          </Text>
        </Flex>
      </Table.Td>
      <Table.Td>
        {pull.rarity > 0
          ? (
            <Text component='span' fw={600} c={RARITY_COLORS[pull.rarity]}>
              {pull.rarity}★
            </Text>
          )
          : '—'}
      </Table.Td>
      <Table.Td style={portraitUrl != null ? { textShadow: OVER_PORTRAIT_SHADOW } : undefined}>
        {pull.result ? t(RESULT_KEYS[pull.result]) : '—'}
      </Table.Td>
    </Table.Tr>
  )
}
