import {
  Flex,
  Loader,
  Table,
  Text,
} from '@mantine/core'
import { getGameMetadata } from 'lib/state/gameMetadata'
import classes from 'lib/tabs/tabWarp/WarpCalculatorTab.module.css'
import {
  AdvancedStepKind,
  type AdvancedPullStep,
  type AdvancedStep,
  WarpType,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import {
  chanceThreshold,
  MilestoneRow,
  PassIcon,
} from 'lib/tabs/tabWarp/WarpMilestoneTable'
import type { WarpSimOutput } from 'lib/tabs/tabWarp/warpSimulation'
import { localeNumberComma } from 'lib/utils/i18nUtils'
import { precisionRound } from 'lib/utils/mathUtils'
import { useTranslation } from 'react-i18next'

// Simulation state held by useAdvancedWarpSimulation: the last resolved output plus whether a
// newer dispatch is in flight. Previous results stay visible while computing.
export type AdvancedSimulation = {
  result: WarpSimOutput | null,
  computing: boolean,
}

const TABLE_STYLE = { tableLayout: 'fixed' as const, borderCollapse: 'separate' as const, borderSpacing: 0 }

// One row per pull step (plan order), then the two overall rows. Income steps are plan-only and
// never appear here. Duplicate targets are auto-suffixed (Phainon, Phainon #2, ...).
export function WarpAdvancedResults({ steps, simulation }: {
  steps: AdvancedStep[],
  simulation: AdvancedSimulation,
}) {
  const { t } = useTranslation('warpCalculatorTab', { keyPrefix: 'ColumnTitles' })
  const { t: tSections } = useTranslation('warpCalculatorTab', { keyPrefix: 'SectionTitles' })

  const pullSteps = steps.filter((step): step is AdvancedPullStep => step.kind === AdvancedStepKind.PULL)

  if (pullSteps.length === 0) {
    return (
      <Text c='dimmed' size='sm' ta='center' mt={12}>
        {tSections('NoPullSteps') /* No pull steps yet */}
      </Text>
    )
  }

  const { result, computing } = simulation
  const runs = result?.runs ?? 0
  const names = pullStepNames(pullSteps)

  return (
    <Flex direction='column' gap={6} style={{ marginTop: 12 }}>
      {computing && (
        <Flex justify='center'>
          <Loader size='xs' type='dots' />
        </Flex>
      )}

      <Table className={classes.warpTable} style={TABLE_STYLE}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th style={{ textAlign: 'center', width: '25%' }}>{t('AdvancedTarget') /* Target */}</Table.Th>
            <Table.Th style={{ textAlign: 'center' }}>{t('AdvancedChance') /* Chance */}</Table.Th>
            <Table.Th style={{ textAlign: 'center' }}>{t('AdvancedAverage') /* Average */}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {pullSteps.map((step, pullIndex) => {
            const acquired = result?.stepAcquired[pullIndex] ?? 0
            const chance = runs > 0 ? acquired / runs : 0
            const warpsSum = result?.stepWarpsSum[pullIndex] ?? 0

            return (
              <MilestoneRow
                key={step.id}
                label={names[pullIndex]}
                wins={chance}
                chance={precisionRound(chance * 100, 1)}
                disabled={chance < chanceThreshold}
                cost={acquired > 0 ? localeNumberComma(Math.ceil(warpsSum / acquired)) : '—'}
                icon={acquired > 0 ? <PassIcon size={14} /> : null}
              />
            )
          })}

          <OverallRow
            label={tSections('AllSteps') /* All steps obtained */}
            count={result?.allCount ?? 0}
            warpsSum={result?.allWarpsSum ?? 0}
            runs={runs}
          />
          <OverallRow
            label={tSections('RequiredSteps') /* Required steps only */}
            count={result?.requiredCount ?? 0}
            warpsSum={result?.requiredWarpsSum ?? 0}
            runs={runs}
          />
        </Table.Tbody>
      </Table>
    </Flex>
  )
}

// Overall rows: chance across all simulated runs, average total warps spent on qualifying runs.
function OverallRow({ label, count, warpsSum, runs }: {
  label: string,
  count: number,
  warpsSum: number,
  runs: number,
}) {
  const chance = runs > 0 ? count / runs : 0

  return (
    <MilestoneRow
      label={label}
      wins={chance}
      chance={precisionRound(chance * 100, 1)}
      disabled={chance < chanceThreshold}
      cost={count > 0 ? localeNumberComma(Math.ceil(warpsSum / count)) : '—'}
      icon={count > 0 ? <PassIcon size={14} /> : null}
    />
  )
}

function pullStepNames(pullSteps: AdvancedPullStep[]): string[] {
  const metadata = getGameMetadata()
  const seen = new Map<string, number>()

  return pullSteps.map((step) => {
    const isChar = step.warpType === WarpType.CHARACTER
    const characterId = isChar ? step.characterId : null
    const lightConeId = isChar ? null : step.lightConeId

    const name = characterId != null
      ? metadata.characters[characterId]?.name
      : lightConeId != null
        ? metadata.lightCones[lightConeId]?.name
        : null
    if (name == null) return '—'

    // Keyed by banner + id so duplicate counting never crosses the two catalogs.
    const key = `${step.warpType}:${characterId ?? lightConeId}`
    const occurrence = (seen.get(key) ?? 0) + 1
    seen.set(key, occurrence)
    return occurrence > 1 ? `${name} #${occurrence}` : name
  })
}
