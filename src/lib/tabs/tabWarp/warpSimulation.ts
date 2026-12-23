/*
Monte Carlo core for the Warp Planner's Advanced mode: seeded simulation of an ordered plan of
income / pull steps against the character and light cone banners.

Kept dependency-free on purpose (runs inside the shared worker pool and is unit-testable on the
main thread): each banner's pull distribution (pmf) and 50/50 rate are inputs.

Semantics (see docs/dev/warp-planner-advanced-mode.md):
- The banners are mechanically independent: each tracks its own pity / guaranteed state, and both
  carry across the steps of that banner (pity resets after ANY 5★ on it).
- 5★ sampling is conditioned on X > pity; the step spends X - pity pulls (hard pity falls out:
  pity 89 -> next 5★ costs exactly 1).
- Optional steps are skipped entirely while their banner's guarantee is active (the guarantee is
  saved); on a lost 50/50 they are abandoned (warps spent, guarantee gained for later steps).
- Must-get steps pull through 50/50 losses until obtained.
- maxPulls caps the pulls made per step; only the pulls actually made are spent.
- Balance is clamped at 0 (no debt); broke steps are skipped, never free-obtained.
*/

export type WarpSimBanner = {
  // Pull distribution of a fresh banner, index 0 = pull 1.
  pmf: number[],
  // Probability of winning the 50/50 on this banner (character: 0.5625, light cone: 0.78125).
  fiftyFifty: number,
  // Starting pity counter (pulls already made without a 5★ on this banner).
  pity: number,
  // Starting guaranteed state on this banner.
  guaranteed: boolean,
}

// Pull steps name their banner by index into WarpSimInput.banners (0 = character, 1 = light cone).
export type WarpSimStep =
  | { kind: 'income', warps: number }
  | { kind: 'pull', banner: number, required: boolean, maxPulls: number | null, active: boolean }

export type WarpSimInput = {
  warps: number,
  // One entry per banner; the banners are mechanically independent (separate pity / guarantees).
  banners: WarpSimBanner[],
  steps: WarpSimStep[],
  runs: number,
  seed: number,
}

export type WarpSimOutput = {
  runs: number,
  // Per pull step (in plan order, income steps excluded): runs that obtained the step, and the
  // total warps spent on those runs (average = warpsSum / acquired, shown as "—" when 0).
  stepAcquired: number[],
  stepWarpsSum: number[],
  // Overall rows: every pull step obtained / every required pull step obtained.
  allCount: number,
  allWarpsSum: number,
  requiredCount: number,
  requiredWarpsSum: number,
}

// mulberry32: fast 32-bit PRNG. Each run gets its own seeded stream (the base seed advances once
// per run), so results are deterministic and prefix-stable: the aggregates for N runs are the same
// regardless of whether M > N runs were simulated.
function createRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function buildCumulative(pmf: number[]): number[] {
  const cumulative: number[] = []
  let acc = 0
  for (const p of pmf) {
    acc += p
    cumulative.push(acc)
  }
  return cumulative
}

// Draws the pull number X of the next 5★ on a fresh banner, conditioned on X > pity, and returns
// the additional pulls needed (X - pity). Binary-searches the first index j >= pity with
// cum[j] >= threshold, where threshold is uniform in [cum[pity-1], cum[last]).
function samplePullsToFiveStar(rng: () => number, pmf: number[], cumulative: number[], pity: number): number {
  const lastIndex = pmf.length - 1
  if (lastIndex < 0) return 1

  const below = pity > 0 ? cumulative[pity - 1] : 0
  const remaining = cumulative[lastIndex] - below
  // No probability mass at or above pity (impossible with valid input): treat as a single pull.
  if (remaining <= 0) return 1

  const threshold = below + rng() * remaining
  let low = pity
  let high = lastIndex
  while (low < high) {
    const mid = (low + high) >> 1
    if (cumulative[mid] >= threshold) high = mid
    else low = mid + 1
  }
  return low + 1 - pity
}

export function simulateWarpPlan(input: WarpSimInput): WarpSimOutput {
  const { warps, steps, runs, banners, seed } = input

  const cumulatives = banners.map((banner) => buildCumulative(banner.pmf))
  // Hard cap per banner. During a run pity always stays below the last index (a 5★ must land by
  // the hard cap, and pity only advances up to a sampled X).
  const maxPities = banners.map((banner) => Math.max(0, banner.pmf.length - 1))

  const stepAcquired: number[] = []
  const stepWarpsSum: number[] = []
  for (const step of steps) {
    if (step.kind === 'pull') {
      stepAcquired.push(0)
      stepWarpsSum.push(0)
    }
  }

  let allCount = 0
  let allWarpsSum = 0
  let requiredCount = 0
  let requiredWarpsSum = 0

  let streamSeed = seed >>> 0

  for (let run = 0; run < runs; run++) {
    streamSeed = (streamSeed + 0x9E3779B9) >>> 0
    const rng = createRng(streamSeed)

    // Clamp each banner's starting pity into its distribution.
    const pities = banners.map((banner, index) => Math.min(Math.max(0, Math.floor(banner.pity)), maxPities[index]))
    const guarantees = banners.map((banner) => banner.guaranteed)
    let balance = Math.max(0, Math.floor(warps))
    let allObtained = true
    let requiredObtained = true
    let runWarps = 0
    let pullIndex = 0

    for (const step of steps) {
      if (step.kind === 'income') {
        balance += Math.max(0, Math.floor(step.warps))
        continue
      }

      let obtained = false

      const banner = banners[step.banner]
      // Skipped: no target chosen, optional step while this banner's guarantee is active (the
      // guarantee is saved for later), or broke. Skipped steps are never obtained (no free obtains).
      const canAttempt = banner != null && step.active && balance > 0 && (step.required || !guarantees[step.banner])

      if (canAttempt && banner) {
        let pullsMade = 0
        let capRemaining = step.maxPulls == null ? Infinity : step.maxPulls

        for (;;) {
          if (capRemaining <= 0 || balance <= 0) break

          const cost = samplePullsToFiveStar(rng, banner.pmf, cumulatives[step.banner], pities[step.banner])
          const spent = Math.min(cost, capRemaining, balance)
          balance -= spent
          pullsMade += spent
          pities[step.banner] += spent

          // Cap or balance ran out before the 5★ landed; pity already advanced.
          if (spent < cost) break

          // 5★ arrived — pity resets after any 5★, including a lost 50/50.
          pities[step.banner] = 0

          if (guarantees[step.banner] || rng() < banner.fiftyFifty) {
            guarantees[step.banner] = false
            obtained = true
            break
          }

          // Lost the 50/50: standard 5★, guarantee gained for later steps on this banner.
          guarantees[step.banner] = true
          if (!step.required) break // Optional step: abandon; the warps for the loss are spent.
          // Must-get: loop again — the next 5★ is guaranteed.
        }

        runWarps += pullsMade
        if (obtained) {
          stepAcquired[pullIndex]++
          stepWarpsSum[pullIndex] += pullsMade
        }
      }

      if (!obtained) {
        allObtained = false
        if (step.required) requiredObtained = false
      }
      pullIndex++
    }

    if (allObtained) {
      allCount++
      allWarpsSum += runWarps
    }
    if (requiredObtained) {
      requiredCount++
      requiredWarpsSum += runWarps
    }
  }

  return { runs, stepAcquired, stepWarpsSum, allCount, allWarpsSum, requiredCount, requiredWarpsSum }
}