import {
  characterDistribution,
  empiricalCharacterDistribution,
} from 'lib/tabs/tabWarp/warpRates'
import {
  type WarpSimInput,
  type WarpSimOutput,
  type WarpSimStep,
  simulateWarpPlan,
} from 'lib/tabs/tabWarp/warpSimulation'
import {
  describe,
  expect,
  test,
} from 'vitest'

const SEED = 12345

// Accounting tests force a 100% 50/50 win rate so every 5★ is obtained on its first roll and the
// warps sums are exact. Tests about the 50/50 itself pass 0.5625 explicitly.
const ALWAYS_WIN = 1

// A PMF with all mass on a single pull number: the 5★ position X is deterministic (X = index + 1),
// so only the 50/50 draws vary. Index 89 (X = 90) is the hard pity.
function pmfAt(index: number, length: number = 90): number[] {
  const pmf = new Array<number>(length).fill(0)
  pmf[index] = 1
  return pmf
}

function pullStep(patch: Partial<Extract<WarpSimStep, { kind: 'pull' }>> = {}): WarpSimStep {
  return { kind: 'pull', required: true, maxPulls: null, active: true, ...patch }
}

function incomeStep(warps: number): WarpSimStep {
  return { kind: 'income', warps }
}

function simulate(overrides: Partial<WarpSimInput> = {}): WarpSimOutput {
  return simulateWarpPlan({
    warps: 1000,
    pity: 0,
    guaranteed: false,
    steps: [],
    runs: 1000,
    pmf: pmfAt(89),
    fiftyFifty: ALWAYS_WIN,
    seed: SEED,
    ...overrides,
  })
}

describe('simulateWarpPlan', () => {
  test('is deterministic: the same input and seed produce identical output', () => {
    const input: WarpSimInput = {
      warps: 500,
      pity: 30,
      guaranteed: true,
      steps: [pullStep(), incomeStep(100), pullStep({ required: false, maxPulls: 40 })],
      runs: 2000,
      pmf: characterDistribution,
      fiftyFifty: 0.5625,
      seed: SEED,
    }
    expect(simulateWarpPlan(input)).toEqual(simulateWarpPlan(input))
  })

  test('pity 89 makes the next 5★ cost exactly 1 pull (conditioning)', () => {
    const out = simulate({ pity: 89, steps: [pullStep()] })
    expect(out.stepAcquired).toEqual([1000])
    expect(out.stepWarpsSum).toEqual([1000]) // 1 pull × 1000 runs
  })

  test('spends X - pity, not raw X', () => {
    // pity 50 with the 5★ always landing on pull 90: the step needs 40 more pulls, not 90.
    const out = simulate({ pity: 50, steps: [pullStep()] })
    expect(out.stepWarpsSum).toEqual([40 * 1000])
  })

  test('pity resets after a 5★ and later steps start fresh', () => {
    // First step: pity 50 -> cost 40, pity resets to 0. Second step: fresh -> cost 90.
    const out = simulate({ pity: 50, steps: [pullStep(), pullStep()] })
    expect(out.stepWarpsSum).toEqual([40 * 1000, 90 * 1000])
  })

  test('a capped attempt advances pity by the pulls made and spends only the cap', () => {
    // Step A: pity 50, cost 40, cap 30 -> spends 30, no 5★, pity becomes 80.
    // Step B: cost 90 - 80 = 10 -> obtained. An overspending port (full cost) or a stale pity
    // (no pity progress) would make step B cost 40 instead.
    const out = simulate({
      warps: 100,
      pity: 50,
      steps: [pullStep({ maxPulls: 30 }), pullStep()],
    })
    expect(out.stepAcquired).toEqual([0, 1000])
    expect(out.stepWarpsSum).toEqual([0, 10 * 1000])
    expect(out.allCount).toBe(0)
    expect(out.requiredCount).toBe(0)
  })

  test('the cap is a hard budget: cost above the cap means not obtained', () => {
    const out = simulate({ steps: [pullStep({ maxPulls: 50 })] })
    expect(out.stepAcquired).toEqual([0])
    expect(out.stepWarpsSum).toEqual([0])
    expect(out.allCount).toBe(0)
  })

  test('a cap that exactly fits the cost obtains the step', () => {
    const out = simulate({ steps: [pullStep({ maxPulls: 90 })] })
    expect(out.stepAcquired).toEqual([1000])
    expect(out.stepWarpsSum).toEqual([90 * 1000])
  })

  test('broke steps are skipped, never free-obtained, even when later income would cover them', () => {
    // Step A starts broke and must not be obtained; the income step funds step B normally.
    const out = simulate({ warps: 0, steps: [pullStep(), incomeStep(200), pullStep()] })
    expect(out.stepAcquired).toEqual([0, 1000])
    expect(out.stepWarpsSum).toEqual([0, 90 * 1000])
    expect(out.allCount).toBe(0)
    expect(out.requiredCount).toBe(0)
  })

  test('a step that runs out of balance mid-attempt keeps the pity progress', () => {
    // Step A: cost 90 but only 50 warps -> spends 50, no 5★, pity 50.
    // Income 100, then step B: cost 40 -> obtained.
    const out = simulate({ warps: 50, steps: [pullStep(), incomeStep(100), pullStep()] })
    expect(out.stepAcquired).toEqual([0, 1000])
    expect(out.stepWarpsSum).toEqual([0, 40 * 1000])
  })

  test('an optional step is skipped while guaranteed, preserving the guarantee for later steps', () => {
    // If the optional step were attempted it would burn the guarantee on a lost 50/50 (~44% of
    // runs) and step B would then cost more than the guaranteed 1 pull.
    const out = simulate({ pity: 89, guaranteed: true, fiftyFifty: 0.5625, steps: [pullStep({ required: false }), pullStep()] })
    expect(out.stepAcquired).toEqual([0, 1000])
    expect(out.stepWarpsSum).toEqual([0, 1 * 1000])
    expect(out.allCount).toBe(0) // The optional step was never obtained.
    expect(out.requiredCount).toBe(1000)
  })

  test('an abandoned optional step transfers the guarantee to a later must-get step', () => {
    // Optional A wins the 50/50 ~56.25% of runs; otherwise it is abandoned and hands the guarantee
    // to required B. B is always obtained with enough warps, so "all steps" runs == A obtained runs.
    const out = simulate({
      pity: 89,
      fiftyFifty: 0.5625,
      runs: 20000,
      steps: [pullStep({ required: false }), pullStep()],
    })
    expect(out.requiredCount).toBe(20000)
    expect(out.allCount).toBe(out.stepAcquired[0])
    const rate = out.stepAcquired[0] / 20000
    expect(rate).toBeGreaterThan(0.54)
    expect(rate).toBeLessThan(0.585)
  })

  test('the 50/50 win rate is 0.5625 (average warps per must-get run ≈ 1.4375 at cost 1 per 5★)', () => {
    // PMF concentrated on pull 1 with pity starting at 0: pity is always 0 between 5★s, so every
    // 5★ costs exactly 1 pull. A must-get run spends 1 (win) or 2 (loss, then guaranteed win):
    // average = 2 - w = 1.4375 for w = 0.5625.
    const runs = 20000
    const out = simulate({ pity: 0, fiftyFifty: 0.5625, runs, pmf: pmfAt(0), steps: [pullStep()] })
    expect(out.stepAcquired).toEqual([runs]) // Must-get: always obtained with a large budget.
    const avgWarps = out.stepWarpsSum[0] / runs
    expect(avgWarps).toBeGreaterThan(1.4)
    expect(avgWarps).toBeLessThan(1.48) // A 0.5 win rate would average 1.5; 0.5625 gives 1.4375.
  })

  test('a lost 50/50 on a must-get step keeps pulling until the rate-up arrives', () => {
    // With a guaranteed loss rate of 0 the step must survive one extra 5★ per loss; with enough
    // warps it still obtains the character, spending 2 pulls per 5★ (cost 1 each at pity 89...
    // the first 5★ resets pity, so the second costs 90).
    const out = simulate({ pity: 89, fiftyFifty: 0, runs: 10, warps: 1000, steps: [pullStep()] })
    expect(out.stepAcquired).toEqual([10])
    expect(out.stepWarpsSum[0] / 10).toBe(1 + 90) // First 5★ at pity 89 (cost 1), lost; second is fresh (cost 90) and guaranteed.
  })

  test('income steps raise the balance', () => {
    const funded = simulate({ warps: 0, steps: [incomeStep(100), pullStep()] })
    expect(funded.stepAcquired).toEqual([1000])
    expect(funded.stepWarpsSum).toEqual([90 * 1000])
    expect(funded.allCount).toBe(1000)

    const short = simulate({ warps: 0, steps: [incomeStep(50), pullStep()] })
    expect(short.stepAcquired).toEqual([0]) // 50 warps cannot reach the 90-pull 5★.
  })

  test('a pull step without a chosen character is skipped', () => {
    const out = simulate({ steps: [pullStep({ active: false })] })
    expect(out.stepAcquired).toEqual([0])
    expect(out.stepWarpsSum).toEqual([0])
    expect(out.allCount).toBe(0)
    expect(out.requiredCount).toBe(0)

    const optionalOut = simulate({ steps: [pullStep({ active: false, required: false })] })
    expect(optionalOut.stepAcquired).toEqual([0])
    expect(optionalOut.requiredCount).toBe(1000) // Not required: the overall row still passes.
  })

  test('negative starting warps are clamped to zero', () => {
    const out = simulate({ warps: -5, steps: [pullStep()] })
    expect(out.stepAcquired).toEqual([0])
  })

  test('a huge budget obtains every must-get step with probability ~1', () => {
    const out = simulateWarpPlan({
      warps: 100_000,
      pity: 0,
      guaranteed: false,
      steps: [pullStep(), pullStep(), pullStep()],
      runs: 5000,
      pmf: characterDistribution,
      fiftyFifty: 0.5625,
      seed: SEED,
    })
    expect(out.allCount / out.runs).toBeGreaterThan(0.999)
    expect(out.requiredCount).toBe(out.runs)
  })
})

describe('empiricalCharacterDistribution', () => {
  test('is a normalized PMF over pulls 1-90 peaking at pull 77', () => {
    expect(empiricalCharacterDistribution).toHaveLength(90)
    const total = empiricalCharacterDistribution.reduce((sum, p) => sum + p, 0)
    expect(total).toBeCloseTo(1, 9)

    let peak = 0
    for (let i = 1; i < empiricalCharacterDistribution.length; i++) {
      if (empiricalCharacterDistribution[i] > empiricalCharacterDistribution[peak]) peak = i
    }
    expect(peak).toBe(76) // Pull 77 — the soft-pity peak in the raw PULL_NUM_STATS counts.
  })
})