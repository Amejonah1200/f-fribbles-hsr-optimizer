import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ActionIcon,
  Button,
  Flex,
  NumberInput,
  SegmentedControl,
  Select,
  TextInput,
} from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import {
  IconCheck,
  IconGripVertical,
  IconPlus,
  IconX,
} from '@tabler/icons-react'
import { getCharacterConfig } from 'lib/conditionals/resolver/characterConfigRegistry'
import { Assets } from 'lib/rendering/assets'
import {
  computeLcTransform,
  DEFAULT_LC_IMAGE_OFFSET,
} from 'lib/rendering/lcImageTransform'
import { getGameMetadata } from 'lib/state/gameMetadata'
import {
  HiddenSelectHost,
  useHiddenSelectTrigger,
} from 'lib/tabs/tabWarp/HiddenSelectTrigger'
import classes from 'lib/tabs/tabWarp/WarpAdvancedPanel.module.css'
import type { AdvancedSimulation } from 'lib/tabs/tabWarp/WarpAdvancedResults'
import { WarpAdvancedResults } from 'lib/tabs/tabWarp/WarpAdvancedResults'
import {
  addIncomeStep,
  addPullStep,
  moveStep,
  removeStep,
  switchPullStepBanner,
  updateIncomeStep,
  updatePullStep,
} from 'lib/tabs/tabWarp/warpAdvancedSteps'
import {
  ADVANCED_MAX_RUNS,
  AdvancedDistribution,
  type AdvancedIncomeStep,
  type AdvancedPullStep,
  type AdvancedStep,
  AdvancedStepKind,
  isPremiumCharacter,
  isPremiumLightCone,
  type WarpRequest,
  WarpType,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import {
  LC_PREVIEW_HEIGHT,
  LC_PREVIEW_WIDTH,
} from 'lib/tabs/tabWarp/WarpTargetHeaderCard'
import unifiedClasses from 'lib/tabs/tabWarp/WarpUnifiedTable.module.css'
import { HeaderText } from 'lib/ui/HeaderText'
import { CharacterSelect } from 'lib/ui/selectors/CharacterSelect'
import { LightConeSelect } from 'lib/ui/selectors/LightConeSelect'
import type {
  CharacterOptions,
  LcOptions,
} from 'lib/ui/selectors/optionGenerator'
import { showImageOnLoad } from 'lib/utils/frontendUtils'
import type {
  CSSProperties,
  HTMLAttributes,
} from 'react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { CharacterId } from 'types/character'
import type { LightConeId } from 'types/lightCone'

const premiumCharacterFilter = (option: CharacterOptions[CharacterId]) => isPremiumCharacter(option.id)
const premiumLightConeFilter = (option: LcOptions[LightConeId]) => isPremiumLightCone(option.id)

// Plan editor for Advanced mode: runs/distribution controls, the drag-to-reorder step list, and
// the simulated results below. The simulation itself is dispatched by useAdvancedWarpSimulation
// in WarpCalculatorTab; results stay visible while a newer dispatch is in flight.
export function WarpAdvancedPanel(props: {
  form: UseFormReturnType<WarpRequest>,
  simulation: AdvancedSimulation,
}) {
  const { form, simulation } = props
  const { t } = useTranslation('warpCalculatorTab', { keyPrefix: 'SectionTitles' })
  const steps = form.getValues().advancedSteps
  const addCharacterPull = useHiddenSelectTrigger()
  const addLightConePull = useHiddenSelectTrigger()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 1 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  )

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    moveStep(form, String(active.id), String(over.id))
  }

  return (
    <Flex direction='column' gap={12} style={{ marginTop: 16 }}>
      <Flex gap={16} justify='flex-end'>
        <Flex direction='column' gap={2} w={130}>
          <HeaderText>{t('Runs') /* Runs */}</HeaderText>
          <NumberInput
            size='xs'
            min={1}
            max={ADVANCED_MAX_RUNS}
            allowNegative={false}
            hideControls
            {...form.getInputProps('advancedRuns')}
          />
        </Flex>
        <Flex direction='column' gap={2} w={170}>
          <HeaderText>{t('Distribution') /* Distribution */}</HeaderText>
          <Select
            size='xs'
            data={[
              { value: AdvancedDistribution.EMPIRICAL, label: t('DistributionEmpirical') /* Empirical */ },
              { value: AdvancedDistribution.CALCULATED, label: t('DistributionCalculated') /* Calculated */ },
            ]}
            value={form.getValues().advancedDistribution}
            onChange={(val) => {
              if (val) form.setFieldValue('advancedDistribution', val as AdvancedDistribution)
            }}
            comboboxProps={{ keepMounted: false, width: 'target' }}
            allowDeselect={false}
          />
        </Flex>
      </Flex>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={steps.map((step) => step.id)} strategy={verticalListSortingStrategy}>
          <div className={classes.stepList}>
            {steps.map((step, index) => <SortableStepRow key={step.id} form={form} step={step} index={index} />)}
          </div>
        </SortableContext>
      </DndContext>

      <Flex gap={8} py={4}>
        <Button variant='subtle' size='xs' leftSection={<IconPlus size={14} />} onClick={addCharacterPull.open}>
          {t('AddCharacterStep') /* Add character step */}
        </Button>
        <Button variant='subtle' size='xs' leftSection={<IconPlus size={14} />} onClick={addLightConePull.open}>
          {t('AddLightConeStep') /* Add light cone step */}
        </Button>
        <Button variant='subtle' size='xs' leftSection={<IconPlus size={14} />} onClick={() => addIncomeStep(form)}>
          {t('AddIncomeStep') /* Add income step */}
        </Button>
        <HiddenSelectHost>
          <CharacterSelect
            value={null}
            onChange={(characterId) => {
              if (characterId) addPullStep(form, WarpType.CHARACTER, characterId)
            }}
            opened={addCharacterPull.opened}
            onOpenChange={addCharacterPull.onOpenChange}
            optionFilter={premiumCharacterFilter}
          />
          <LightConeSelect
            value={null}
            onChange={(lightConeId) => {
              if (lightConeId) addPullStep(form, WarpType.LIGHTCONE, lightConeId)
            }}
            opened={addLightConePull.opened}
            onOpenChange={addLightConePull.onOpenChange}
            optionFilter={premiumLightConeFilter}
            clearable={false}
          />
        </HiddenSelectHost>
      </Flex>

      <WarpAdvancedResults steps={steps} simulation={simulation} />
    </Flex>
  )
}

function SortableStepRow(props: {
  form: UseFormReturnType<WarpRequest>,
  step: AdvancedStep,
  index: number,
}) {
  const { form, step, index } = props
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: step.id,
    animateLayoutChanges: () => false,
  })

  const dragHandleProps = useMemo(() => ({ ...attributes, ...listeners }), [attributes, listeners])

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: transform ? transition : undefined,
    opacity: isDragging ? 0.45 : undefined,
    zIndex: isDragging ? 1 : undefined,
    position: 'relative',
  }

  const rowProps = {
    form,
    index,
    dragHandleRef: setActivatorNodeRef,
    dragHandleProps,
  }

  return (
    <div ref={setNodeRef} style={style}>
      {step.kind === AdvancedStepKind.INCOME
        ? <IncomeStepRow {...rowProps} step={step} />
        : <PullStepRow {...rowProps} step={step} />}
    </div>
  )
}

type RowProps = {
  form: UseFormReturnType<WarpRequest>,
  index: number,
  dragHandleRef?: (node: HTMLElement | null) => void,
  dragHandleProps?: HTMLAttributes<HTMLElement>,
}

function PullStepRow(props: RowProps & { step: AdvancedPullStep }) {
  const { form, step, index, dragHandleRef, dragHandleProps } = props
  const { t } = useTranslation('warpCalculatorTab', { keyPrefix: 'SectionTitles' })
  const select = useHiddenSelectTrigger()

  const isChar = step.warpType === WarpType.CHARACTER
  const characterId = step.characterId
  const lightConeId = step.lightConeId
  const name = isChar
    ? (characterId ? getGameMetadata().characters[characterId]?.name : null)
    : (lightConeId ? getGameMetadata().lightCones[lightConeId]?.name : null)
  const portraitOffset = characterId ? getCharacterConfig(characterId)?.display.gridPortraitOffset : undefined
  const lcTransform = lightConeId
    ? computeLcTransform(getGameMetadata().lightCones[lightConeId]?.imageOffset ?? DEFAULT_LC_IMAGE_OFFSET, LC_PREVIEW_WIDTH, LC_PREVIEW_HEIGHT)
    : null

  return (
    <div className={classes.stepRow}>
      {characterId && (
        <img
          src={Assets.getCharacterPreviewById(characterId)}
          className={unifiedClasses.previewImage}
          draggable={false}
          decoding='async'
          onLoad={showImageOnLoad}
          // The preview class's translateY(-31%) lift is tuned for the 64px-tall Multi target
          // table cells, where an absolutely positioned image statically sits at the cell's top.
          // In this flex row an abspos image would instead be statically centered (as the sole
          // flex item) and the lift would land the artwork's bottom in view — top: 0 anchors it
          // to the row's top edge so the framing matches the table cells.
          style={{
            top: 0,
            ...(portraitOffset != null ? { marginTop: -(portraitOffset * 0.5) } : undefined),
          }}
        />
      )}
      {lightConeId && lcTransform && (
        <div className={unifiedClasses.previewImageLcWrap} style={{ width: LC_PREVIEW_WIDTH, height: LC_PREVIEW_HEIGHT }}>
          <img
            src={Assets.getLightConePortraitById(lightConeId)}
            className={unifiedClasses.previewImageLc}
            draggable={false}
            decoding='async'
            onLoad={showImageOnLoad}
            style={{ transform: `translateY(${lcTransform.dy}px) scale(${lcTransform.scale})` }}
          />
        </div>
      )}

      <div ref={dragHandleRef} className={unifiedClasses.dragHandle} {...dragHandleProps}>
        <IconGripVertical size={14} />
      </div>

      <SegmentedControl
        size='xs'
        data={[
          { label: t('Character'), /* Character */ value: String(WarpType.CHARACTER) },
          { label: t('LightCone'), /* Light Cone */ value: String(WarpType.LIGHTCONE) },
        ]}
        value={String(step.warpType)}
        onChange={(val) => switchPullStepBanner(form, index, Number(val) as WarpType)}
      />

      <div className={classes.targetCell} onClick={select.open}>
        <span className={classes.targetName}>{name ?? '—'}</span>
      </div>

      <div className={classes.rowControls}>
        <Flex direction='column' gap={2} w={110}>
          <HeaderText>{t('MaxPulls') /* Max pulls */}</HeaderText>
          <NumberInput
            size='xs'
            min={1}
            allowNegative={false}
            hideControls
            placeholder='∞'
            value={step.maxPulls ?? ''}
            onChange={(val) => updatePullStep(form, index, { maxPulls: parseCap(val) })}
          />
        </Flex>
        <Flex direction='column' gap={2}>
          <HeaderText>{t('Required') /* Required */}</HeaderText>
          <SegmentedControl
            size='xs'
            data={[
              { label: <IconX size={14} />, value: 'false' },
              { label: <IconCheck size={14} />, value: 'true' },
            ]}
            value={String(step.required)}
            onChange={(val) => updatePullStep(form, index, { required: val === 'true' })}
          />
        </Flex>
        <ActionIcon size={32} variant='subtle' color='gray' onClick={() => removeStep(form, index)}>
          <IconX size={18} />
        </ActionIcon>
      </div>

      <HiddenSelectHost>
        {isChar
          ? (
            <CharacterSelect
              value={characterId}
              onChange={(selectedId) => updatePullStep(form, index, { characterId: selectedId ?? null })}
              opened={select.opened}
              onOpenChange={select.onOpenChange}
              optionFilter={premiumCharacterFilter}
            />
          )
          : (
            <LightConeSelect
              value={lightConeId}
              onChange={(selectedId) => updatePullStep(form, index, { lightConeId: selectedId ?? null })}
              opened={select.opened}
              onOpenChange={select.onOpenChange}
              optionFilter={premiumLightConeFilter}
            />
          )}
      </HiddenSelectHost>
    </div>
  )
}

function IncomeStepRow(props: RowProps & { step: AdvancedIncomeStep }) {
  const { form, step, index, dragHandleRef, dragHandleProps } = props
  const { t } = useTranslation('warpCalculatorTab', { keyPrefix: 'SectionTitles' })

  return (
    <div className={`${classes.stepRow} ${classes.incomeRow}`}>
      <div ref={dragHandleRef} className={unifiedClasses.dragHandle} {...dragHandleProps}>
        <IconGripVertical size={14} />
      </div>

      <Flex direction='column' gap={2} style={{ flex: 1, maxWidth: 360 }}>
        <HeaderText>{t('StepLabel') /* Label */}</HeaderText>
        <TextInput
          size='xs'
          value={step.label}
          onChange={(event) => updateIncomeStep(form, index, { label: event.currentTarget.value })}
        />
      </Flex>
      <Flex direction='column' gap={2} w={120}>
        <HeaderText>{t('Warps') /* Warps */}</HeaderText>
        <NumberInput
          size='xs'
          min={0}
          allowNegative={false}
          hideControls
          placeholder='0'
          value={step.warps}
          onChange={(val) => updateIncomeStep(form, index, { warps: parseWarps(val) })}
        />
      </Flex>

      <Flex flex={1} />

      <ActionIcon size={32} variant='subtle' color='gray' onClick={() => removeStep(form, index)}>
        <IconX size={18} />
      </ActionIcon>
    </div>
  )
}

// A cap is a positive integer; empty/invalid means no cap (null).
function parseCap(val: number | string): number | null {
  const parsed = typeof val === 'number' ? val : parseInt(val, 10)
  if (!Number.isFinite(parsed) || parsed < 1) return null
  return Math.floor(parsed)
}

function parseWarps(val: number | string): number {
  const parsed = typeof val === 'number' ? val : parseInt(val, 10)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.floor(parsed)
}
