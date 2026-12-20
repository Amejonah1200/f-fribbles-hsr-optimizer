import {
  Badge,
  Button,
  Center,
  CheckIcon,
  Flex,
  Loader,
  LoadingOverlay,
  MultiSelect,
  Paper,
  Select,
  Table,
  Tabs,
  Text,
} from '@mantine/core'
import { getCharacterConfig } from 'lib/conditionals/resolver/characterConfigRegistry'
import { Assets } from 'lib/rendering/assets'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import {
  availableBanners,
  collapseThreeStar,
  POOL_GACHA_TYPES,
  type ThreeStarRun,
  useWarpHistoryStore,
  type WarpBannerItem,
  type WarpHistoryPull,
  type WarpPullResult,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import { useWarpHistorySync } from 'lib/tabs/tabWarpHistory/useWarpHistorySync'
import {
  type ReactNode,
  useMemo,
} from 'react'
import { useTranslation } from 'react-i18next'
import iconClasses from 'style/icons.module.css'
import { type CharacterId } from 'types/character'

/** How many of a pool's newest pulls a section shows, to keep large histories light */
const MAX_ROWS_PER_POOL = 200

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
const FADE_ALPHA = 18
/** Where the character-color fade on a row's left edge ends, as a share of the row's width */
const LEFT_FADE_END = 28
/** Where the result-color fade on a row's right edge starts, as a share of the row's width */
const RIGHT_FADE_START = 72

/** Blends an accent color into transparency for a row's edge fade */
function edgeFade(color: string): string {
  return `color-mix(in srgb, ${color} ${FADE_ALPHA}%, transparent)`
}

/** A banner's rate ups as "Name (N★)", the banner filter's secondary line; null when there are none to show */
function formatRateUp(items: WarpBannerItem[] | undefined): string | null {
  if (items == null) return null
  const parts = items
    .filter((item) => item.name !== '')
    .map((item) => (item.rarity != null ? `${item.name} (${item.rarity}★)` : item.name))
  return parts.length > 0 ? parts.join(' · ') : null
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

  const bannerOptions = useMemo(
    () =>
      availableBanners(pulls, pool)
        .map((gachaId) => ({
          value: String(gachaId),
          label: banners?.[gachaId]?.title ?? t('Filters.BannerOption', { id: gachaId }),
        })),
    [pulls, pool, banners, t],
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
              <Select
                data={bannerOptions}
                value={bannerFilter == null ? null : String(bannerFilter)}
                onChange={(value) => setBannerFilter(value == null ? null : Number(value))}
                placeholder={t('Filters.Banner')}
                searchable
                clearable
                w={160}
                comboboxProps={{ width: 'auto' }}
                renderOption={({ option, checked }) => {
                  const rateUp = formatRateUp(banners?.[Number(option.value)]?.rateUp)
                  return (
                    <Flex align='center' gap={10} justify='space-between' w='100%'>
                      <Flex direction='column'>
                        <Text>{option.label}</Text>
                        {rateUp != null && <Text size='xs' c='dimmed'>{rateUp}</Text>}
                      </Flex>
                      {checked && <CheckIcon size={12} />}
                    </Flex>
                  )
                }}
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
  const lines = collapseThreeStar(pulls)
  const shown = lines.slice(0, MAX_ROWS_PER_POOL)

  return (
    <Paper withBorder p={12}>
      <Flex align='center' gap={8} mb={8}>
        <Badge size='sm' variant='light'>
          {pulls.length}
        </Badge>
        {lines.length > shown.length && (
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
  // Character pulls resolve through the character registry; light cones have no entry, so they
  // stay as plain text
  const characterConfig = getCharacterConfig(String(pull.itemId) as CharacterId)
  const showcaseColor = characterConfig?.display.showcaseColor

  // The row's edges fade: the character's theme color on the left, how the pull turned out on
  // the right. Inline, so it covers the table's striped and hover row backgrounds.
  const stops: string[] = []
  if (showcaseColor) stops.push(`${edgeFade(showcaseColor)} 0%`, `transparent ${LEFT_FADE_END}%`)
  if (pull.result) stops.push(`transparent ${RIGHT_FADE_START}%`, `${edgeFade(RESULT_FADE_COLORS[pull.result])} 100%`)
  const rowBackground = stops.length > 0 ? `linear-gradient(90deg, ${stops.join(', ')})` : undefined

  return (
    <Table.Tr style={rowBackground == null ? undefined : { background: rowBackground }}>
      <Table.Td>
        {new Date(pull.time).toLocaleString()}
      </Table.Td>
      <Table.Td>
        <Flex gap={6} align='center'>
          {characterConfig && <img src={Assets.getCharacterAvatarById(String(pull.itemId))} className={iconClasses.icon20} />}
          <Text component='span' c={showcaseColor}>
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
      <Table.Td>
        {pull.result ? t(RESULT_KEYS[pull.result]) : '—'}
      </Table.Td>
    </Table.Tr>
  )
}
