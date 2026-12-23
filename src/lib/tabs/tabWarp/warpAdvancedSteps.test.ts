import type { UseFormReturnType } from '@mantine/form'
import { Bronya } from 'lib/conditionals/character/1100/Bronya'
import { Clara } from 'lib/conditionals/character/1100/Clara'
import {
  AdvancedStepKind,
  type AdvancedStep,
  type WarpRequest,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import {
  addIncomeStep,
  addPullStep,
  moveStep,
  removeStep,
  updateIncomeStep,
  updatePullStep,
} from 'lib/tabs/tabWarp/warpAdvancedSteps'
import {
  expect,
  test,
} from 'vitest'

const CHAR_A = Bronya.id
const CHAR_B = Clara.id

// Minimal stand-in for the Mantine form: only getValues().advancedSteps and setFieldValue are exercised.
function fakeForm(initial: AdvancedStep[]) {
  let steps = initial
  const form = {
    getValues: () => ({ advancedSteps: steps }),
    setFieldValue: (_field: string, value: AdvancedStep[]) => {
      steps = value
    },
  } as unknown as UseFormReturnType<WarpRequest>
  return { form, current: () => steps }
}

function makeIncomeStep(patch: Partial<Extract<AdvancedStep, { kind: AdvancedStepKind.INCOME }>> = {}): AdvancedStep {
  return { kind: AdvancedStepKind.INCOME, id: 'income', label: '', warps: 0, ...patch }
}

function makePullStep(patch: Partial<Extract<AdvancedStep, { kind: AdvancedStepKind.PULL }>> = {}): AdvancedStep {
  return { kind: AdvancedStepKind.PULL, id: 'pull', characterId: null, maxPulls: null, required: true, ...patch }
}

test('addPullStep appends a required uncapped step with a fresh id', () => {
  const { form, current } = fakeForm([])
  addPullStep(form, CHAR_A)
  const steps = current()
  expect(steps).toHaveLength(1)
  expect(steps[0]).toMatchObject({ kind: AdvancedStepKind.PULL, characterId: CHAR_A, maxPulls: null, required: true })
  expect((steps[0] as Extract<AdvancedStep, { kind: AdvancedStepKind.PULL }>).id).toEqual(expect.any(String))
})

test('addPullStep accepts a null character (saved-plan placeholder; the sim skips it)', () => {
  const { form, current } = fakeForm([])
  addPullStep(form, null)
  expect(current()[0]).toMatchObject({ kind: AdvancedStepKind.PULL, characterId: null })
})

test('addIncomeStep appends an empty income step', () => {
  const { form, current } = fakeForm([])
  addIncomeStep(form)
  const steps = current()
  expect(steps).toHaveLength(1)
  expect(steps[0]).toMatchObject({ kind: AdvancedStepKind.INCOME, label: '', warps: 0 })
})

test('removeStep drops only the indexed step', () => {
  const { form, current } = fakeForm([makePullStep({ id: 'a' }), makeIncomeStep({ id: 'b' }), makePullStep({ id: 'c' })])
  removeStep(form, 1)
  expect(current().map((step) => step.id)).toEqual(['a', 'c'])
})

test('moveStep reorders steps by id', () => {
  const { form, current } = fakeForm([makePullStep({ id: 'a' }), makeIncomeStep({ id: 'b' }), makePullStep({ id: 'c' })])
  moveStep(form, 'c', 'a')
  expect(current().map((step) => step.id)).toEqual(['c', 'a', 'b'])
})

test('moveStep is a no-op for unknown ids or the same position', () => {
  const initial = [makePullStep({ id: 'a' }), makeIncomeStep({ id: 'b' })]
  const { form, current } = fakeForm(initial)

  moveStep(form, 'missing', 'a')
  expect(current()).toBe(initial)

  moveStep(form, 'a', 'a')
  expect(current()).toBe(initial)

  moveStep(form, 'a', 'b')
  expect(current().map((step) => step.id)).toEqual(['b', 'a'])
})

test('updateIncomeStep patches only income steps', () => {
  const { form, current } = fakeForm([makePullStep({ id: 'a' }), makeIncomeStep({ id: 'b', warps: 10 })])

  updateIncomeStep(form, 0, { warps: 99 }) // index 0 is a pull step: ignored
  expect(current()[0]).toEqual(makePullStep({ id: 'a' }))

  updateIncomeStep(form, 1, { label: 'Simulated Universe', warps: 42 })
  expect(current()[1]).toMatchObject({ kind: AdvancedStepKind.INCOME, id: 'b', label: 'Simulated Universe', warps: 42 })
})

test('updatePullStep patches only pull steps', () => {
  const { form, current } = fakeForm([makePullStep({ id: 'a' }), makeIncomeStep({ id: 'b' })])

  updatePullStep(form, 1, { required: false }) // index 1 is an income step: ignored
  expect(current()[1]).toEqual(makeIncomeStep({ id: 'b' }))

  updatePullStep(form, 0, { characterId: CHAR_B, maxPulls: 90, required: false })
  expect(current()[0]).toMatchObject({ kind: AdvancedStepKind.PULL, id: 'a', characterId: CHAR_B, maxPulls: 90, required: false })
})

test('updates leave other steps untouched', () => {
  const { form, current } = fakeForm([
    makeIncomeStep({ id: 'a', warps: 5 }),
    makePullStep({ id: 'b', characterId: CHAR_A }),
    makePullStep({ id: 'c', characterId: CHAR_B }),
  ])

  updatePullStep(form, 2, { maxPulls: 30 })

  expect(current()[0]).toEqual(makeIncomeStep({ id: 'a', warps: 5 }))
  expect(current()[1]).toEqual(makePullStep({ id: 'b', characterId: CHAR_A }))
  expect(current()[2]).toMatchObject({ id: 'c', maxPulls: 30 })
})
