import { Badge, Divider, Flex, Paper, SegmentedControl, Select, Table } from '@mantine/core'
import { useForm } from '@mantine/form'
import type { UseFormReturnType } from '@mantine/form'
import i18next from 'i18next'
import { Assets } from 'lib/rendering/assets'
import { SaveState } from 'lib/state/saveState'
import { SkinBannerButton } from 'lib/tabs/tabWarp/SkinBannerButton'
import { SkinJadeWarning } from 'lib/tabs/tabWarp/SkinJadeWarning'
import { useWarpCalculatorStore } from 'lib/tabs/tabWarp/useWarpCalculatorStore'
import { calculateWarps, createSimpleWarpRequest, enrichWarpRequest } from 'lib/tabs/tabWarp/warpCalculatorController'
import {
  ADVANCED_DEFAULT_RUNS,
  ADVANCED_MAX_RUNS,
  ADVANCED_MIN_RUNS,
  AdvancedDistribution,
  AdvancedStepKind,
  type AdvancedStep,
  character5050,
  type EnrichedWarpRequest,
  lightCone5050,
  PlannerMode,
  type WarpRequest,
  WarpStrategy,
  WarpTargetKind,
  type WarpTargetResult,
  WarpType,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import { characterDistribution, empiricalCharacterDistribution, empiricalLightConeDistribution, lightConeDistribution } from 'lib/tabs/tabWarp/warpRates'
import type { WarpSimOutput } from 'lib/tabs/tabWarp/warpSimulation'
import { clampSkinGoal, getSkinBanner, SKIN_BANNERS } from 'lib/tabs/tabWarp/warpSkinBanners'
import { SkinHeaderRow } from 'lib/tabs/tabWarp/WarpTargetHeaderCard'
import { WarpAdvancedPanel } from 'lib/tabs/tabWarp/WarpAdvancedPanel'
import type { AdvancedSimulation } from 'lib/tabs/tabWarp/WarpAdvancedResults'
import { runWarpSimulation, WARP_SIM_SEED } from 'lib/worker/warpSimWorkerRunner'
import { ColorizedTitleWithInfo } from 'lib/ui/ColorizedLink'
import { localeNumberComma } from 'lib/utils/i18nUtils'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from 'lib/tabs/tabWarp/WarpCalculatorTab.module.css'
import { NewFeatureKey } from 'lib/constants/newFeatures'
import { markFeatureSeen, useIsNewFeature } from 'lib/stores/newFeatureStore'
import { useWarpScannerSync } from 'lib/tabs/tabWarp/useWarpScannerSync'
import { passBudgetTickets, resolveAccountValues } from 'lib/tabs/tabWarp/warpAccountPity'
import { WarpSettingsPanel } from 'lib/tabs/tabWarp/WarpSettingsPanel'
import { WarpUnifiedTable } from 'lib/tabs/tabWarp/WarpUnifiedTable'
import { PassIcon, SkinDrawRows, WarpMilestoneRows, WarpTableHeader } from 'lib/tabs/tabWarp/WarpMilestoneTable'

export function WarpCalculatorTab() {
  const { t } = useTranslation('warpCalculatorTab')

  return (
    <Flex direction="column" style={{ maxWidth: 950, width: '100%' }} align='center' gap="xl">
      <ColorizedTitleWithInfo
        text={t('SectionTitles.Planner')/* Warp Planner */}
        url='https://github.com/fribbels/hsr-optimizer/blob/main/docs/guides/en/warp-planner.md'
      />

      <WarpPlanner/>
    </Flex>
  )
}

function WarpPlanner() {
  const { t } = useTranslation('warpCalculatorTab', { keyPrefix: 'SectionTitles' })
  const { t: tCommon } = useTranslation('common')
  const storedWarpRequest = useWarpCalculatorStore((s) => s.request)

  const form = useForm<WarpRequest>({
    initialValues: storedWarpRequest,
    onValuesChange: (values) => {
      useWarpCalculatorStore.getState().setRequest(values)
      SaveState.delayedSave(10_000)
    },
  })

  const account = useWarpScannerSync()

  const isMultiTargetNew = useIsNewFeature(NewFeatureKey.WARP_MULTI_TARGET)
  const isAdvancedNew = useIsNewFeature(NewFeatureKey.WARP_ADVANCED)
  const plannerMode = form.getValues().plannerMode ?? PlannerMode.MULTI

  useEffect(() => {
    if (plannerMode === PlannerMode.MULTI) {
      markFeatureSeen(NewFeatureKey.WARP_MULTI_TARGET)
    }
    if (plannerMode === PlannerMode.ADVANCED) {
      markFeatureSeen(NewFeatureKey.WARP_ADVANCED)
    }
  }, [plannerMode])

  const isAdvanced = plannerMode === PlannerMode.ADVANCED
  const values = form.getValues()

  // An empty box (jades, passes, or a pity counter) starts the plan from the account's standing; a
  // typed number is the user's own and passes through untouched.
  const effectiveValues = { ...values, ...resolveAccountValues(values, account) }

  // Advanced mode bypasses the PMF engine: the Monte Carlo worker produces its own results.
  const warpResult = isAdvanced
    ? null
    : calculateWarps(
      plannerMode === PlannerMode.SIMPLE
        ? createSimpleWarpRequest(effectiveValues)
        : effectiveValues,
    )
  const enriched = warpResult?.request ?? enrichWarpRequest(effectiveValues)

  const simulation = useAdvancedWarpSimulation({
    enabled: isAdvanced,
    warps: enriched.warps,
    pityCharacter: enriched.pityCharacter,
    guaranteedCharacter: enriched.guaranteedCharacter,
    pityLightCone: enriched.pityLightCone,
    guaranteedLightCone: enriched.guaranteedLightCone,
    steps: values.advancedSteps,
    runs: values.advancedRuns,
    distribution: values.advancedDistribution,
  })

  return (
    <div className={classes.plannerShell}>
      <Paper style={{ width: '100%', padding: 16 }} withBorder>
        <WarpSettingsPanel form={form} account={account}/>

        <SegmentedControl
          fullWidth
          size='sm'
          data={[
            { value: PlannerMode.SIMPLE, label: t('Simple')/* Simple */ },
            {
              value: PlannerMode.MULTI,
              label: (
                <Flex align="center" justify="center" gap={6}>
                  {t('MultiTarget')/* Multi Target */}
                  {isMultiTargetNew && <Badge size="xs" color="blue" variant="filled">{tCommon('New')}</Badge>}
                </Flex>
              ),
            },
            {
              value: PlannerMode.ADVANCED,
              label: (
                <Flex align="center" justify="center" gap={6}>
                  {t('Advanced')/* Advanced */}
                  {isAdvancedNew && <Badge size="xs" color="blue" variant="filled">{tCommon('New')}</Badge>}
                </Flex>
              ),
            },
          ]}
          value={plannerMode}
          onChange={(val) => {
            form.setFieldValue('plannerMode', val as PlannerMode)
            if (val === PlannerMode.MULTI) {
              markFeatureSeen(NewFeatureKey.WARP_MULTI_TARGET)
            }
            if (val === PlannerMode.ADVANCED) {
              markFeatureSeen(NewFeatureKey.WARP_ADVANCED)
            }
          }}
        />

        {plannerMode === PlannerMode.SIMPLE && (
          <Flex justify='center' mt={12}>
            <Select
              w={210}
              size='xs'
              maxDropdownHeight={400}
              leftSection={<span style={{ fontSize: 12, whiteSpace: 'nowrap', paddingLeft: 2 }}>{t('Strategy')/* Strategy */}:</span>}
              leftSectionWidth={62} leftSectionPointerEvents='none'
              styles={{ input: { paddingLeft: 68 } }}
              data={generateStrategyOptions()}
              value={String(form.getValues().strategy)}
              onChange={(val) => { if (val) form.setFieldValue('strategy', Number(val) as WarpStrategy) }}
              comboboxProps={{ keepMounted: false, width: 'target' }}
              allowDeselect={false}
            />
          </Flex>
        )}

        <WarpSummary enriched={enriched}/>

        {plannerMode === PlannerMode.SIMPLE && warpResult && (
          <>
            <SimpleSkinButton form={form}/>
            <SkinJadeWarning targetResults={warpResult.targetResults} request={warpResult.request} plannerMode={PlannerMode.SIMPLE} mt={12}/>
            <QuickResultsTable form={form} targetResults={warpResult.targetResults} request={warpResult.request}/>
          </>
        )}
        {plannerMode === PlannerMode.MULTI && warpResult && (
          <WarpUnifiedTable form={form} targetResults={warpResult.targetResults} request={warpResult.request}/>
        )}
        {plannerMode === PlannerMode.ADVANCED && (
          <WarpAdvancedPanel form={form} simulation={simulation}/>
        )}
      </Paper>
    </div>
  )
}

const SIM_DEBOUNCE_MS = 275

// Watches the enriched budget + advanced plan and dispatches one simulation task to the shared
// worker pool. Debounced; latest request wins (stale resolutions are ignored via the sequence
// counter). The pool is shared with optimizer tasks, so it is never cancelled from here.
// See docs/dev/warp-planner-advanced-mode.md.
function useAdvancedWarpSimulation(params: {
  enabled: boolean,
  warps: number,
  pityCharacter: number,
  guaranteedCharacter: boolean,
  pityLightCone: number,
  guaranteedLightCone: boolean,
  steps: AdvancedStep[],
  runs: number,
  distribution: AdvancedDistribution,
}): AdvancedSimulation {
  const {
    enabled,
    warps,
    pityCharacter,
    guaranteedCharacter,
    pityLightCone,
    guaranteedLightCone,
    steps,
    runs,
    distribution,
  } = params
  const [result, setResult] = useState<WarpSimOutput | null>(null)
  const [computing, setComputing] = useState(false)
  const sequenceRef = useRef(0)

  const input = useMemo(() => {
    if (!enabled) return null
    const empirical = distribution !== AdvancedDistribution.CALCULATED
    return {
      warps,
      // Banners are indexed like the WarpType enum (0 = character, 1 = light cone); pull steps
      // reference them by that index.
      banners: [
        {
          pmf: empirical ? empiricalCharacterDistribution : characterDistribution,
          fiftyFifty: character5050,
          pity: pityCharacter,
          guaranteed: guaranteedCharacter,
        },
        {
          pmf: empirical ? empiricalLightConeDistribution : lightConeDistribution,
          fiftyFifty: lightCone5050,
          pity: pityLightCone,
          guaranteed: guaranteedLightCone,
        },
      ],
      steps: steps.map((step) => step.kind === AdvancedStepKind.INCOME
        ? { kind: 'income' as const, warps: step.warps }
        : {
          kind: 'pull' as const,
          banner: step.warpType,
          required: step.required,
          maxPulls: step.maxPulls,
          active: step.warpType === WarpType.CHARACTER ? step.characterId != null : step.lightConeId != null,
        }),
      runs: clampSimRuns(runs),
      seed: WARP_SIM_SEED,
    }
  }, [enabled, warps, pityCharacter, guaranteedCharacter, pityLightCone, guaranteedLightCone, steps, runs, distribution])

  useEffect(() => {
    if (!input) return
    const sequence = ++sequenceRef.current
    const timer = setTimeout(() => {
      setComputing(true)
      runWarpSimulation(input)
        .then((output) => {
          if (sequenceRef.current !== sequence) return
          setResult(output)
          setComputing(false)
        })
        .catch((error) => {
          console.warn('Warp simulation failed:', error)
          if (sequenceRef.current === sequence) setComputing(false)
        })
    }, SIM_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [input])

  return { result, computing }
}

// Defensive clamp: the form field is already normalized/clamped, but a stale or hand-edited save
// must never hand the worker a nonsense run count.
function clampSimRuns(runs: number): number {
  const value = Math.floor(Number(runs))
  if (!Number.isFinite(value)) return ADVANCED_DEFAULT_RUNS
  return Math.min(ADVANCED_MAX_RUNS, Math.max(ADVANCED_MIN_RUNS, value))
}

function SimpleSkinButton({ form }: { form: UseFormReturnType<WarpRequest> }) {
  const selectedBanner = getSkinBanner(form.getValues().simpleSkinGoal?.bannerId)
  const banner = SKIN_BANNERS.find((banner) => banner.enabled)

  if (selectedBanner?.enabled || !banner) return null

  return (
    <Flex justify='center'>
      <SkinBannerButton
        banner={banner}
        onClick={() => form.setFieldValue('simpleSkinGoal', clampSkinGoal(banner, 0, banner.draws.length))}
      />
    </Flex>
  )
}

function SimpleTargetResultRows({ form, targetResult }: {
  form: UseFormReturnType<WarpRequest>,
  targetResult: WarpTargetResult,
}) {
  if (targetResult.kind === WarpTargetKind.WARP) {
    return <WarpMilestoneRows milestones={targetResult.milestoneResults} rowKeyPrefix={targetResult.target.id}/>
  }

  const { skin } = targetResult.target
  const banner = getSkinBanner(skin.bannerId)

  if (!banner) return null

  return (
    <>
      <SkinHeaderRow
        skin={skin}
        banner={banner}
        onChange={(goal) => form.setFieldValue('simpleSkinGoal', goal)}
        onRemove={() => form.setFieldValue('simpleSkinGoal', null)}
      />
      <SkinDrawRows draws={targetResult.milestoneResults} rowKeyPrefix={targetResult.target.id}/>
    </>
  )
}

function QuickResultsTable(props: {
  form: UseFormReturnType<WarpRequest>,
  targetResults: WarpTargetResult[],
  request: EnrichedWarpRequest,
}) {
  const { form, targetResults, request } = props

  return (
    <Table className={classes.warpTable} style={{ tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, marginTop: 12 }}>
      <colgroup>
        <col style={{ width: '25%' }}/>
        <col/>
        <col/>
      </colgroup>
      <WarpTableHeader request={request}/>
      <Table.Tbody>
        {targetResults.map((targetResult) => (
          <SimpleTargetResultRows key={targetResult.target.id} form={form} targetResult={targetResult}/>
        ))}
      </Table.Tbody>
    </Table>
  )
}

function WarpSummary(props: { enriched: EnrichedWarpRequest }) {
  const { enriched } = props
  // The engine's pass budget is tickets plus starlight converted at 20:1; the separator shows the
  // two inputs the way the settings do — the tickets, then the raw starlight behind the rest
  const ticketPasses = passBudgetTickets(enriched.passes, enriched.starlightCount)

  return (
    <Divider
      mt={20} mb={20}
      label={
        <Flex align='center' gap={4} style={{ fontSize: 16 }}>
          {localeNumberComma(enriched.totalJade)}
          <img style={{ height: 16 }} src={Assets.getJade()}/>
          <span>+</span>
          {localeNumberComma(ticketPasses)}
          <PassIcon/>
          {enriched.starlightCount > 0 && (
            <>
              <span>+</span>
              {localeNumberComma(enriched.starlightCount)}
              <img style={{ height: 16 }} src={Assets.getStarlight()}/>
            </>
          )}
          {enriched.additionalPasses > 0 && (
            <>
              <span>+</span>
              {localeNumberComma(enriched.additionalPasses)}
              <PassIcon/>
            </>
          )}
          <span>+</span>
          {localeNumberComma(enriched.totalStarlight)}
          <img style={{ height: 16 }} src={Assets.getStarlight()}/>
          <span>=</span>
          {localeNumberComma(enriched.warps)}
          <PassIcon/>
        </Flex>
      }
      labelPosition='center'
    />
  )
}

function generateStrategyOptions() {
  const t = i18next.getFixedT(null, 'warpCalculatorTab', 'StrategyLabels')
  return [
    { value: String(WarpStrategy.S1), label: t('S1')/* 'S1 first' */ },
    { value: String(WarpStrategy.E0), label: t('E0')/* 'E0 first' */ },
    { value: String(WarpStrategy.E1), label: t('E1')/* 'E1 first' */ },
    { value: String(WarpStrategy.E2), label: t('E2')/* 'E2 first' */ },
    { value: String(WarpStrategy.E3), label: t('E3')/* 'E3 first' */ },
    { value: String(WarpStrategy.E4), label: t('E4')/* 'E4 first' */ },
    { value: String(WarpStrategy.E5), label: t('E5')/* 'E5 first' */ },
    { value: String(WarpStrategy.E6), label: t('E6')/* 'E6 first' */ },
  ]
}
