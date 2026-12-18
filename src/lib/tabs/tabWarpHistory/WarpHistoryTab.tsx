import { Badge, Center, Flex, Loader, LoadingOverlay, Paper, Table, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import {
  POOL_GACHA_TYPES,
  useWarpHistoryStore,
  type WarpHistoryPull,
  type WarpPullResult,
} from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import { useWarpHistorySync } from 'lib/tabs/tabWarpHistory/useWarpHistorySync'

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

  const sections = POOL_GACHA_TYPES
    .map((gachaType) => ({ gachaType, pulls: pulls.filter((pull) => pull.gachaType === gachaType) }))
    .filter((section) => section.pulls.length > 0)

  return (
    <Paper withBorder p={16} style={{ width: '100%' }} pos='relative'>
      {sections.length === 0
        ? (
          <Center h={120}>
            <Text>{t('Empty')}</Text>
          </Center>
        )
        : (
          <Flex direction='column' gap='md'>
            {sections.map((section) => (
              <PoolSection key={section.gachaType} gachaType={section.gachaType} pulls={section.pulls} />
            ))}
            <LoadingOverlay visible={loading} />
          </Flex>
        )}
    </Paper>
  )
}

function PoolSection({ gachaType, pulls }: { gachaType: number, pulls: WarpHistoryPull[] }) {
  const { t } = useTranslation('warpHistoryTab')
  const shown = pulls.slice(0, MAX_ROWS_PER_POOL)

  return (
    <Paper withBorder p={12}>
      <Flex align='center' gap={8} mb={8}>
        <Text fw={600}>{t(POOL_TITLE_KEYS[gachaType] ?? 'Pools.Other')}</Text>
        <Badge size='sm' variant='light'>
          {pulls.length}
        </Badge>
        {pulls.length > shown.length && (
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
          {shown.map((pull) => (
            <PullRow key={pull.key} pull={pull} />
          ))}
        </Table.Tbody>
      </Table>
    </Paper>
  )
}

function PullRow({ pull }: { pull: WarpHistoryPull }) {
  const { t } = useTranslation('warpHistoryTab')

  return (
    <Table.Tr>
      <Table.Td>
        {new Date(pull.time).toLocaleString()}
      </Table.Td>
      <Table.Td>
        {pull.name}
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