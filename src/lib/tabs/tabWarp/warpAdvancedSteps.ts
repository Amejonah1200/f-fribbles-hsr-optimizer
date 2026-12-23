import type { UseFormReturnType } from '@mantine/form'
import {
  AdvancedStepKind,
  type AdvancedIncomeStep,
  type AdvancedPullStep,
  type AdvancedStep,
  type WarpRequest,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import { uuid } from 'lib/utils/miscUtils'
import type { CharacterId } from 'types/character'

// --- Single gateway: every mutation goes through here ---

function setSteps(form: UseFormReturnType<WarpRequest>, steps: AdvancedStep[]) {
  form.setFieldValue('advancedSteps', steps)
}

// --- Mutations ---

// A new pull step starts required with no cap; the character is chosen before the step is added
// (null is kept for saved plans whose character selection was lost — the sim skips those steps).
export function addPullStep(form: UseFormReturnType<WarpRequest>, characterId: CharacterId | null) {
  const step: AdvancedPullStep = {
    kind: AdvancedStepKind.PULL,
    id: uuid(),
    characterId,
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

export function updatePullStep(form: UseFormReturnType<WarpRequest>, index: number, patch: Partial<Pick<AdvancedPullStep, 'characterId' | 'maxPulls' | 'required'>>) {
  const steps = form.getValues().advancedSteps.map((step, stepIndex) => {
    if (stepIndex !== index || step.kind !== AdvancedStepKind.PULL) return step
    return { ...step, ...patch }
  })
  setSteps(form, steps)
}
