import type { UseFormReturnType } from '@mantine/form'
import {
  AdvancedStepKind,
  type AdvancedIncomeStep,
  type AdvancedPullStep,
  type AdvancedStep,
  WarpType,
  type WarpRequest,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import { uuid } from 'lib/utils/miscUtils'
import type { CharacterId } from 'types/character'
import type { LightConeId } from 'types/lightCone'

// --- Single gateway: every mutation goes through here ---

function setSteps(form: UseFormReturnType<WarpRequest>, steps: AdvancedStep[]) {
  form.setFieldValue('advancedSteps', steps)
}

// --- Mutations ---

// A new pull step starts required with no cap; the target is chosen before the step is added
// (null is kept for saved plans whose target selection was lost — the sim skips those steps).
// Exactly one target field is set, matching the banner type.
export function addPullStep(form: UseFormReturnType<WarpRequest>, warpType: WarpType.CHARACTER, characterId: CharacterId | null): void
export function addPullStep(form: UseFormReturnType<WarpRequest>, warpType: WarpType.LIGHTCONE, lightConeId: LightConeId | null): void
export function addPullStep(form: UseFormReturnType<WarpRequest>, warpType: WarpType, targetId: string | null) {
  const step: AdvancedPullStep = {
    kind: AdvancedStepKind.PULL,
    id: uuid(),
    warpType,
    characterId: warpType === WarpType.CHARACTER ? targetId as CharacterId | null : null,
    lightConeId: warpType === WarpType.LIGHTCONE ? targetId as LightConeId | null : null,
    maxPulls: null,
    required: true,
  }
  setSteps(form, [...form.getValues().advancedSteps, step])
}

// An income step starts empty: no label and zero warps until filled in.
export function addIncomeStep(form: UseFormReturnType<WarpRequest>) {
  const step: AdvancedIncomeStep = {
    kind: AdvancedStepKind.INCOME,
    id: uuid(),
    label: '',
    warps: 0,
  }
  setSteps(form, [...form.getValues().advancedSteps, step])
}

export function removeStep(form: UseFormReturnType<WarpRequest>, index: number) {
  setSteps(form, form.getValues().advancedSteps.filter((_, stepIndex) => stepIndex !== index))
}

export function moveStep(form: UseFormReturnType<WarpRequest>, activeId: string, overId: string) {
  const steps = [...form.getValues().advancedSteps]
  const fromIndex = steps.findIndex((step) => step.id === activeId)
  const toIndex = steps.findIndex((step) => step.id === overId)

  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return

  const [step] = steps.splice(fromIndex, 1)
  steps.splice(toIndex, 0, step)
  setSteps(form, steps)
}

export function updateIncomeStep(form: UseFormReturnType<WarpRequest>, index: number, patch: Partial<Pick<AdvancedIncomeStep, 'label' | 'warps'>>) {
  const steps = form.getValues().advancedSteps.map((step, stepIndex) => {
    if (stepIndex !== index || step.kind !== AdvancedStepKind.INCOME) return step
    return { ...step, ...patch }
  })
  setSteps(form, steps)
}

export function updatePullStep(form: UseFormReturnType<WarpRequest>, index: number, patch: Partial<Pick<AdvancedPullStep, 'characterId' | 'lightConeId' | 'maxPulls' | 'required'>>) {
  const steps = form.getValues().advancedSteps.map((step, stepIndex) => {
    if (stepIndex !== index || step.kind !== AdvancedStepKind.PULL) return step
    return { ...step, ...patch }
  })
  setSteps(form, steps)
}

// Switches a pull step between banners. The banners are mechanically independent, so the previous
// target does not carry over: the step ends up with no target chosen until the user picks one.
export function switchPullStepBanner(form: UseFormReturnType<WarpRequest>, index: number, warpType: WarpType) {
  const steps = form.getValues().advancedSteps
  const step = steps[index]
  // No-op for income steps or steps already on the requested banner — keeping the array identity
  // stable avoids re-dispatching an unchanged simulation.
  if (step == null || step.kind !== AdvancedStepKind.PULL || step.warpType === warpType) return

  setSteps(form, steps.map((candidate, stepIndex) => {
    if (stepIndex !== index || candidate.kind !== AdvancedStepKind.PULL) return candidate
    return { ...candidate, warpType, characterId: null, lightConeId: null }
  }))
}
