# Warp Planner — Advanced Mode (design spec)

Status: **implemented** (characters + light cones) — all design decisions confirmed with the
requester (2026-12-23). LC support and the empirical data refresh landed after v1.

Source reference: Kotlin Monte Carlo planner at
`/mnt/c/Workspace/Projects/Kotlin/untitled/src/main/kotlin/pullsim/Main.kt`
(`pullsPlanningWithRestrictions` + `PULL_NUM_STATS`), ported with confirmed bug fixes.
(The Kotlin original is characters-only; light cone support is an extension.)

---

## 1. Overview

Add a third mode — **Advanced** — to the Warp Planner (`Simple | Multi Target | Advanced`),
implementing the Kotlin pull-planning simulation as a seeded Monte Carlo run inside the
existing `WorkerPool`, with a per-5★ step list model:

- Each plan step is either an **income step** (adds warps to the balance) or a **pull step**
  (attempts to obtain exactly one 5★ — a character or a light cone — with its own warp cap and
  required/optional flag).
- Pity / guaranteed state **carries across steps** (real HSR banner behavior), which is what
  makes the optional-target mechanics meaningful. Character and light cone banners are
  **mechanically independent**: each tracks its own pity / guarantee.
- Results: acquisition chance + average warps per pull step, plus two overall rows.

Out of scope (deferred by the requester):

- **Skin goals** — no skins in Advanced Mode (Simple/Multi keep theirs).

---

## 2. Confirmed decision log

| # | Decision | Outcome |
|---|----------|---------|
| 1 | `Pull.guaranteed` semantics | `true` = must-get (pull through 50/50 losses); `false` = optional (abandon on loss) |
| 2 | Optional + currently guaranteed | **Skip the step entirely**, keep the guarantee (intentional — don't spend the guarantee on optional targets) |
| 3 | `pullNext` free-obtain carry-over | **Bug** — removed |
| 4 | `maxPulls` intent | Per-step attempt budget: attempt up to `maxPulls` pulls; only the pulls actually made are spent; target not obtained when the cap is hit |
| 5 | `balance < 0` free-obtain path | **Bug** — removed; broke steps are skipped |
| 6 | `pullsGained` | Modeled as its **own income step** (pull steps carry no income field) |
| 7 | Pity reset | Reset after **any** 5★, including a lost 50/50 (abandoned optional steps) |
| 8 | Pity progress on capped attempts | **Tracked** — pity advances by the pulls made when an attempt ends without a 5★ |
| 9 | Engine | **Monte Carlo** (seeded → deterministic), not exact PMF math |
| 10 | Pull distribution | **User-selectable**: Empirical (starrailstation community data, see §6) default / Calculated (PMF engine arrays) |
| 11 | Pity conditioning | **Fixed**: sample `X` conditioned on `X > pity`, spend `X − pity` (Kotlin spent raw `X`) |
| 12 | Constraint granularity | **Per 5★** (each pull step = one 5★); income is its own step |
| 13 | Plan data | **Separate Advanced plan** (`advancedSteps`), independent from Multi's `targets` |
| 14 | Broke handling | **Clamp at 0** — no debt (Kotlin allowed negative balances) |
| 15 | Light cones | **Supported**: per-step banner type (character / light cone) with **independent pity + guarantee tracks** (settings already carry `pityLightCone` / `guaranteedLightCone`); LC empirical data from starrailstation API 3049 |
| 16 | Skins | **None** in Advanced |
| 17 | Pity/guaranteed carry | **Carry across steps** (not Multi's per-target reset) |
| 18 | Results | Per pull step + **two** overall rows: "All steps" and "Required steps" |
| 19 | Stats | Chance **+ avg warps** (conditional on obtaining) |
| 20 | Runs | **Worker, configurable**: default **100,000**, max **1,000,000** |
| 21 | Worker chunking | **Single task** per computation on one pooled worker |
| 22 | Mode label | "Advanced" + blue **New** badge (`NewFeatureKey.WARP_ADVANCED`) |
| 23 | Pull step row | Banner toggle (character / light cone) + the matching select (premium filter); switching banners clears the target; duplicates auto-suffixed in results |
| 24 | Income step row | Optional label + warps number |
| 25 | `maxPulls` default | **No cap** (Kotlin's 180 default silently truncated 3+ loss chains ≈ 8% of must-get attempts) |
| 26 | Results mirroring | **Pull steps only** — income rows are plan-only inputs, not results rows |

---

## 3. Bug fixes vs. the Kotlin original

The port must NOT replicate these Kotlin behaviors (all confirmed as bugs/unwanted):

1. **Free-obtain branch** — Kotlin's `if (balance < 0 || pullNext) { … if (balance >= 0) gotCharacters.add(char.name) }`
   marked a target obtained with **zero pulls** when a previous target left the balance negative
   (or was deferred) and `pullsGained` restored solvency. → Broke/deferred steps are simply
   **skipped**; later steps still get their normal chance.
2. **Overspend on cap** — Kotlin deducted the *full* pulls-to-5★ even when it exceeded
   `maxPulls`. → Spend only `min(cost, remainingCap, balance)`.
3. **Stale pity after abandon** — the optional-abandon path (`continue` after a lost 50/50)
   skipped `pity = 0` even though a standard 5★ was obtained. → Pity resets after any 5★.
4. **No pity progress on capped attempts** — → pity advances by the pulls made.
5. **Raw-`X` pity sampling** — Kotlin resampled until `X ≥ pity` and spent `X` directly,
   overcharging by ~`pity` warps on the first 5★. → Condition on `X > pity`, spend `X − pity`
   (matches the existing engine's `pityAdjustedPmf`).
6. **Debt** — Kotlin allowed the balance to go negative and carry it forward. → Clamp at 0.

---

## 4. Simulation semantics (authoritative algorithm)

### Inputs (per task)

- `warps` — initial balance from the shared settings, computed exactly like the existing engine's
  `enrichWarpRequest`: `floor(totalJade / 160) + totalPasses` (+ income options), plus the
  starlight refund `floor(multiplier * initialWarps)`.
- `banners` — one entry per banner type (`[character, light cone]`, indexed like the `WarpType`
  enum), each `{ pmf, fiftyFifty, pity, guaranteed }`:
  - `pity` (char 0–89 / LC 0–79), `guaranteed` — starting state from the shared settings panel
    (`pityCharacter` / `guaranteedCharacter`, `pityLightCone` / `guaranteedLightCone`).
  - `pmf` — pull distribution, index 0 = pull 1, normalized (empirical or calculated; §6).
  - `fiftyFifty` — `character5050` (0.5625) / `lightCone5050` (0.78125).
- `steps` — ordered plan (see §5 data model), reduced to sim steps:
  `{ kind: 'income', warps }` | `{ kind: 'pull', banner, required, maxPulls: number | null }`.
- `runs` — iteration count (default 100k, max 1M).
- Seeded RNG (fixed base seed, e.g. splitmix32/mulberry32). One seeded stream per task →
  results for N runs are a prefix-stable extension of results for M > N runs.

### Per-run state

```
balance    = warps
pities     = [char pity, lc pity]     // per banner; carries across that banner's steps; reset after ANY 5★ on it
guarantees = [char guaranteed, lc guaranteed]  // per banner; carries across that banner's steps
```

### Per step (in order)

```
income step:  balance += warps;  continue

pull step (b = step.banner):
  if (!required && guarantees[b]) → SKIP       // save the guarantee (confirmed intentional)
  if (balance <= 0)               → SKIP       // broke; never free-obtain (bug fix #1)

  pullsMade = 0
  loop:
    remainingCap = (maxPulls == null) ? ∞ : maxPulls - pullsMade
    if remainingCap <= 0 → BREAK (not obtained; cap spent)
    if balance <= 0      → BREAK (not obtained; balance exhausted)

    X    = sample banners[b].pmf conditioned on X > pities[b]   // 5★ lands at fresh pull X
    cost = X - pities[b]                                        // additional pulls needed (fix #5)
    spent = min(cost, remainingCap, balance)                    // fixes #2, #6
    balance -= spent
    pullsMade += spent
    pities[b] += spent

    if spent < cost → BREAK (no 5★ within cap/balance; pity already advanced — fix #4)

    // 5★ arrived; pity resets (fix #3)
    pities[b] = 0
    win = guarantees[b] || rng() < banners[b].fiftyFifty        // 0.5625 char / 0.78125 LC
    if win:
      guarantees[b] = false
      OBTAINED → record, BREAK
    else:
      guarantees[b] = true                                      // standard 5★; guarantee gained
      if (!required) → BREAK (abandon; warps for the loss already spent)
      // must-get: loop again — next 5★ is guaranteed
```

Notes:

- `sample(X | X > pity)`: with cumulative `cum[]` over the pmf, draw `u` uniform in
  `[cum[pity-1]..1)` (treat `cum[-1] = 0`) and binary-search for the first index `j ≥ pity`
  with `cum[j] ≥ u`; `X = j + 1`. Hard pity falls out naturally (pity 89 → X = 90 → cost 1).
- A pull step with **no target selected** for its banner is treated as skipped (not obtained),
  mirroring Multi mode's null-target steps.
- The banners never interact: a character 50/50 loss gains the **character** guarantee only; it
  neither advances nor guarantees the light cone banner, and vice versa.

### Per-run accounting

- Per pull step: `acquired: bool`; when acquired, `stepWarps += pullsMade` (all 5★ attempts of
  that step, including lost 50/50s for must-gets).
- Per run: `runWarps` = Σ `pullsMade` over all pull steps.
- Runners-up counters:
  - `allSteps`: every **pull** step acquired (income steps trivially satisfied, excluded).
  - `requiredSteps`: every **required** pull step acquired (optional steps may be skipped/abandoned).
- Aggregates returned to the UI:
  - per step: `acquiredCount`, `warpsSumConditional`
  - overall: `allCount`, `allWarpsSum`, `requiredCount`, `requiredWarpsSum`
- UI derives: chance % = `count / runs * 100`; avg warps = `warpsSum / count`
  (show "—" when `count == 0`).

---

## 5. Data model & persistence

`src/lib/tabs/tabWarp/warpCalculatorTypes.ts`:

```ts
export enum PlannerMode { SIMPLE = 'simple', MULTI = 'multi', ADVANCED = 'advanced' }

export enum AdvancedStepKind { INCOME = 'income', PULL = 'pull' }

export type AdvancedIncomeStep = {
  kind: AdvancedStepKind.INCOME,
  id: string,
  label: string,          // optional free-text, may be ''
  warps: number,          // ≥ 0
}

export type AdvancedPullStep = {
  kind: AdvancedStepKind.PULL,
  id: string,
  warpType: WarpType,               // which banner the step pulls from (CHARACTER | LIGHTCONE)
  characterId: CharacterId | null,  // set when warpType = CHARACTER; null until chosen → sim skips
  lightConeId: LightConeId | null,  // set when warpType = LIGHTCONE; null until chosen → sim skips
  maxPulls: number | null,          // null = no cap (default)
  required: boolean,                // default true (Kotlin guaranteed=true default)
}

export type AdvancedStep = AdvancedIncomeStep | AdvancedPullStep
```

`WarpRequest` additions (persisted through `SaveState` / `normalizeWarpRequest`):

```ts
advancedSteps: AdvancedStep[]                 // default []
advancedRuns: number                          // default 100_000, clamped [1, 1_000_000]
advancedDistribution: 'empirical' | 'calculated'  // default 'empirical'
```

`normalizeWarpRequest` must sanitize: step kinds/ids, `warpType` (unknown → `CHARACTER`, the
legacy default for plans saved before LC support), **exactly one** target id surviving per step
(the one matching `warpType`), `maxPulls` (positive integer or null), `required` boolean, income
`warps ≥ 0`, `advancedRuns` clamp, unknown distribution → `'empirical'`.

Step mutations (add/remove/move/update) live in a new
`src/lib/tabs/tabWarp/warpAdvancedSteps.ts`, mirroring `warpTargetMutations.ts` conventions
(single `setSteps` gateway, `uuid()` ids). No reflow logic is needed (steps are flat/independent).

---

## 6. Distributions

`src/lib/tabs/tabWarp/warpRates.ts`:

- **Empirical** (default): raw observed 5★ pull-number counts from starrailstation.com community
  warp data, fetched 2026-12-23 and **embedded programmatically** (no runtime fetches, no manual
  transcription — a one-off script in `/tmp` rewrites the file in place):
  - Characters: `https://starrailstation.com/api/v1/warp_fetch/2049?compare_id=0`
    (`stats.by_rollnum_pulls_5`), truncated at hard pity 90 → `empiricalCharacterDistribution`.
  - Light cones: `https://starrailstation.com/api/v1/warp_fetch/3049?compare_id=0`
    (`stats.by_rollnum_pulls_5`), truncated at hard pity 80 → `empiricalLightConeDistribution`.
  Sparse counts beyond hard pity are data noise and are discarded; each PMF is normalized over
  its truncated range (index 0 = pull 1). Raw counts stay in the file as `CHARACTER_PULL_NUM_STATS`
  / `LIGHTCONE_PULL_NUM_STATS` for provenance. (The original Kotlin `PULL_NUM_STATS` was replaced
  by the character API data.)
- **Calculated**: the existing soft-pity model arrays the PMF engine uses —
  `characterDistribution` (0.6% base, soft pity from 73, hard cap 90) and
  `lightConeDistribution` (hard cap 80).

The selected arrays are **sent to the worker as input** (one per banner), keeping the worker pure.

---

## 7. Worker integration

Follow the existing `estTbp` worker pattern:

- `WorkerType.WARP_SIMULATION` added to `src/lib/worker/workerUtils.ts`.
- `src/lib/worker/warpSimWorker.ts` — dispatch case added to `baseWorker.ts`
  (lazy `import()`), calls the pure sim core.
- Pure simulation core in `src/lib/tabs/tabWarp/warpSimulation.ts`
  (`simulateWarpPlan(input): WarpSimOutput`) — unit-testable on the main thread too.
- `src/lib/worker/warpSimWorkerRunner.ts` — input/output types +
  `runWarpSimulation(input): Promise<WarpSimOutput>` via the shared `workerPool` singleton
  (single task; no chunking). Optional: hash-cache results like `estbpOutputCache`.

**Worker I/O:**

```ts
// in
{ workerType: WorkerType.WARP_SIMULATION,
  warps: number,
  banners: Array<{ pmf: number[], fiftyFifty: number, pity: number, guaranteed: boolean }>,  // [char, lc]
  steps: Array<
    | { kind: 'income', warps: number }
    | { kind: 'pull', banner: number, required: boolean, maxPulls: number | null, active: boolean }
  >,
  runs: number, seed: number }

// out
{ runs: number,
  stepAcquired: number[], stepWarpsSum: number[],   // per pull step (in order)
  allCount: number, allWarpsSum: number,
  requiredCount: number, requiredWarpsSum: number }
```

Notes (added during implementation):

- `banner` is the index into `banners` (0 = character, 1 = light cone — the `WarpType` enum
  values); `active: false` marks a pull step whose target was never chosen — the sim skips it
  (not obtained), mirroring §4's null-target rule. The runner derives it from the target id
  matching the step's banner type.
- Each banner carries its own `fiftyFifty` (`character5050` = 0.5625 / `lightCone5050` = 0.78125)
  and `pmf`, so the worker stays pure.
- Per-run seeding: the base seed advances once per run before creating that run's RNG stream, so
  N-run aggregates are a prefix-stable extension of M > N runs with the same inputs.

**Staleness/perf rules:**

- The `WorkerPool` is shared with optimizer tasks — **never** call `cancelQueue()`/`terminate()`
  from this feature. Instead use latest-request-wins: tag each dispatch with a sequence id and
  ignore stale resolutions.
- Debounce dispatch ~250–300 ms after form changes (the planner recomputes on every keystroke).
- While computing: keep the previous results visible with a spinner/loading indicator.

---

## 8. UI

`WarpCalculatorTab.tsx`:

- SegmentedControl becomes `Simple | Multi Target | Advanced`; Advanced gets the blue **New**
  badge: add `WARP_ADVANCED = 'warp_advanced'` to `NewFeatureKey` + `ACTIVE_NEW_FEATURES`,
  `markFeatureSeen` when selected (mirror the `WARP_MULTI_TARGET` pattern).
- Advanced bypasses `calculateWarps` (the PMF engine); a hook
  (e.g. `useAdvancedWarpSimulation`) watches the enriched request + steps + runs + distribution,
  debounces, dispatches the worker task, and holds results in state. `WarpSummary` still renders
  (shared enriched request). The Strategy select stays Simple-only. `SkinJadeWarning` is not
  shown (no skins).

New `WarpAdvancedPanel.tsx` (below the mode selector, replaces the Multi table area):

- **Controls row** (Advanced only): runs `NumberInput` (default 100 000, max 1 000 000) and a
  distribution `Select` (Empirical / Calculated, default Empirical).
- **Step list**: drag-to-reorder via dnd-kit sortable (like `WarpUnifiedTable`), one row per step:
  - *Pull step*: drag handle, banner toggle (Character / Light Cone SegmentedControl — switching
    clears the target), target portrait (character watermark / LC portrait via
    `computeLcTransform`) + the matching select (premium filter), `maxPulls` NumberInput
    (empty = no cap; placeholder "∞"), required/optional SegmentedControl (✓/✗, like
    `GuaranteedField`, default required), remove ActionIcon. Duplicate targets are allowed;
    results auto-suffix (`Phainon #2`).
  - *Income step*: drag handle, label TextInput (optional), warps NumberInput (min 0),
    remove ActionIcon; visually distinct from pull rows.
- **Add buttons**: "Add character step" (opens hidden `CharacterSelect`), "Add light cone step"
  (opens hidden `LightConeSelect`, premium filter) — both like Multi's add flow — and
  "Add income step" (appends an empty income step).

New `WarpAdvancedResults.tsx`:

- Table with one row per **pull step** (target name — character or light cone — acquisition
  chance %, avg warps), then two overall rows: **All steps obtained** and **Required steps only**
  (chance % + avg total warps for qualifying runs). Empty plan → empty/zero state.

---

## 9. i18n, docs, tests

- **i18n**: add keys to `public/locales/en_US/warpCalculatorTab.yaml` only
  (`fallbackLng: 'en_US'` covers other locales). Keys: `SectionTitles.Advanced`,
  `AddCharacterStep`, `AddLightConeStep`, `AddIncomeStep`, `Runs`, `Distribution`,
  `DistributionEmpirical`, `DistributionCalculated`, `AllSteps`, `RequiredSteps`,
  `ColumnTitles.AdvancedTarget`, etc.
- **Docs**: add an "Advanced Mode" section to `docs/guides/en/warp-planner.md`
  (steps model, per-step constraints, overall rows, simulation note + seed determinism).
- **Tests** (vitest, follow existing `*.test.ts` colocated style):
  - `warpSimulation.test.ts` — determinism (same seed → identical output); sanity probabilities
    (huge budget + must-get ≈ 100%); optional-skip preserves the guarantee; abandon-on-loss
    transfers the guarantee to a later must-get; cap limits warps spent; broke steps skip;
    pity=89 → next 5★ costs exactly 1 (conditioning); income steps raise the balance.
  - `warpAdvancedSteps.test.ts` — add/remove/move/update invariants.
  - Normalization — extend `warpCalculatorController.test.ts` (or new) for `advancedSteps`
    migration/clamping and `advancedRuns`/`advancedDistribution` defaults.
- **Typecheck/lint**: `npm run typecheck:fast`, `npm run lint`, `npm run vitest:fast`.

---

## 10. File layout summary

| File | Change |
|------|--------|
| `src/lib/tabs/tabWarp/warpCalculatorTypes.ts` | `PlannerMode.ADVANCED`, step types, request fields |
| `src/lib/tabs/tabWarp/warpAdvancedSteps.ts` | new — step mutations |
| `src/lib/tabs/tabWarp/warpSimulation.ts` | new — pure seeded sim core |
| `src/lib/tabs/tabWarp/warpRates.ts` | empirical char/LC distributions (starrailstation API data, embedded) |
| `src/lib/tabs/tabWarp/WarpAdvancedPanel.tsx` | new — controls + step list UI |
| `src/lib/tabs/tabWarp/WarpAdvancedResults.tsx` | new — results table |
| `src/lib/tabs/tabWarp/WarpCalculatorTab.tsx` | third segment + badge; Advanced render branch + sim hook |
| `src/lib/tabs/tabWarp/warpCalculatorController.ts` | normalize advanced fields |
| `src/lib/worker/workerUtils.ts` | `WorkerType.WARP_SIMULATION` |
| `src/lib/worker/warpSimWorker.ts` | new — worker entry |
| `src/lib/worker/warpSimWorkerRunner.ts` | new — runner + I/O types |
| `src/lib/worker/baseWorker.ts` | dispatch case |
| `src/lib/constants/newFeatures.ts` | `WARP_ADVANCED` key + active set |
| `public/locales/en_US/warpCalculatorTab.yaml` | new keys |
| `docs/guides/en/warp-planner.md` | Advanced Mode section |
| tests | `warpSimulation.test.ts`, `warpAdvancedSteps.test.ts`, normalization tests |

---

## 11. Deferred / future work

- **Light cone targets**: implemented — per-step banner type, independent pity/guaranteed tracks,
  empirical LC distribution (API 3049) + calculated `lightConeDistribution` option.
- Possible follow-ups: chunking runs across pooled workers for >1M runs, exporting plans,
  per-step labels beyond the target name.