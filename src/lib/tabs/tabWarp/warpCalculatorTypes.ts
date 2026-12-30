import { Himeko } from 'lib/conditionals/character/1000/Himeko'
import { WeltB1 } from 'lib/conditionals/character/1000/WeltB1'
import { Bronya } from 'lib/conditionals/character/1100/Bronya'
import { Clara } from 'lib/conditionals/character/1100/Clara'
import { Gepard } from 'lib/conditionals/character/1100/Gepard'
import { Bailu } from 'lib/conditionals/character/1200/Bailu'
import { Yanqing } from 'lib/conditionals/character/1200/Yanqing'
import { getAllCharacterConfigs } from 'lib/conditionals/resolver/characterConfigRegistry'
import {
  getGameMetadata,
  isTrailblazerId,
} from 'lib/state/gameMetadata'
import type { CharacterId } from 'types/character'
import type { LightConeId } from 'types/lightCone'

// Notes: 626 to e6 and 960 to e6s5, 952 with 0.78125 on lc

export const characterWarpCap = 90
export const lightConeWarpCap = 80
export const character5050 = 0.5625
export const lightCone5050 = 0.78125

export enum WarpIncomeType {
  NONE,
  F2P,
  EXPRESS,
  BP_EXPRESS,
}

export enum PlannerMode {
  SIMPLE = 'simple',
  MULTI = 'multi',
  ADVANCED = 'advanced',
}

export enum AdvancedStepKind {
  INCOME = 'income',
  PULL = 'pull',
}

// Advanced mode plan steps, evaluated in order by the Monte Carlo simulation. Income steps add
// warps to the balance; pull steps attempt to obtain exactly one 5★ (see warpSimulation.ts).
export type AdvancedIncomeStep = {
  kind: AdvancedStepKind.INCOME,
  id: string,
  label: string, // optional free-text, may be ''
  warps: number, // >= 0
}

export type AdvancedPullStep = {
  kind: AdvancedStepKind.PULL,
  id: string,
  warpType: WarpType, // which banner the step pulls from (character and light cone banners are independent)
  characterId: CharacterId | null, // set when warpType = CHARACTER; null until chosen — the sim skips the step
  lightConeId: LightConeId | null, // set when warpType = LIGHTCONE; null until chosen — the sim skips the step
  maxPulls: number | null, // per-step attempt budget; null = no cap (default)
  required: boolean, // true = must-get (pull through 50/50 losses); false = optional (abandon on a loss)
}

export type AdvancedStep = AdvancedIncomeStep | AdvancedPullStep

export enum AdvancedDistribution {
  EMPIRICAL = 'empirical', // observed PULL_NUM_STATS counts (default)
  CALCULATED = 'calculated', // soft-pity model used by the PMF engine
}

export const ADVANCED_MIN_RUNS = 1
export const ADVANCED_DEFAULT_RUNS = 100_000
export const ADVANCED_MAX_RUNS = 1_000_000

export enum WarpStrategy {
  E0 = 0, // E0 -> S1 -> E6 -> S5
  E1 = 1, // E1 -> S1 -> E6 -> S5
  E2 = 2, // E2 -> S1 -> E6 -> S5
  E3 = 3, // E3 -> S1 -> E6 -> S5
  E4 = 4, // E4 -> S1 -> E6 -> S5
  E5 = 5, // E5 -> S1 -> E6 -> S5
  E6 = 6, // E6 -> S1 -> S5
  S1 = 7, // S1 -> E6 -> S5
}

export enum EidolonLevel {
  NONE = -1,
  E0,
  E1,
  E2,
  E3,
  E4,
  E5,
  E6,
}

export enum SuperimpositionLevel {
  NONE = 0,
  S1,
  S2,
  S3,
  S4,
  S5,
}

export enum StarlightRefund {
  REFUND_NONE = 'REFUND_NONE',
  REFUND_LOW = 'REFUND_LOW',
  REFUND_AVG = 'REFUND_AVG',
  REFUND_HIGH = 'REFUND_HIGH',
}

export enum WarpType {
  CHARACTER,
  LIGHTCONE,
}

export const StarlightMultiplier: Record<StarlightRefund, number> = {
  [StarlightRefund.REFUND_NONE]: 0.00,
  [StarlightRefund.REFUND_LOW]: 0.04,
  [StarlightRefund.REFUND_AVG]: 0.075,
  [StarlightRefund.REFUND_HIGH]: 0.11,
}

export type WarpRequest = {
  // An empty (null) budget means "start from the account's jades/passes/starlight", read live from
  // the scanner's funds and materials; a typed number is the user's own and the scanner never
  // overwrites it. Same account-mode contract as the pity counters below. `passes` holds the Pass
  // tickets on hand; `starlightCount` holds the raw Undying Starlight, which the planner converts
  // to passes at 20:1 when it resolves the plan's starting budget.
  passes: number | null,
  starlightCount: number | null,
  jades: number | null,
  income: string[],
  targets: PlannerTarget[],
  simpleSkinGoal: SkinGoal | null,
  plannerMode: PlannerMode,
  strategy: WarpStrategy,
  starlight: StarlightRefund,
  // An empty (null) pity counter means "start from the account's pity", read from the archiver's
  // summary; a typed number is the user's own and the scanner never overwrites it. The guarantee
  // only takes effect on its own while the pity box holds a number, or when no account is connected.
  pityCharacter: number | null,
  guaranteedCharacter: boolean,
  pityLightCone: number | null,
  guaranteedLightCone: boolean,
  // Advanced mode keeps its own plan, independent from Multi's targets.
  advancedSteps: AdvancedStep[],
  advancedRuns: number,
  advancedDistribution: AdvancedDistribution,
}

export enum WarpTargetKind {
  WARP = 'warp',
  SKIN = 'skin',
}

export type PlannerTarget = WarpTarget | SkinTarget

export type WarpTarget = {
  kind: WarpTargetKind.WARP,
  id: string,
  characterId: CharacterId | null,
  lightConeId: LightConeId | null,
  targetEidolonLevel: EidolonLevel,
  targetSuperimpositionLevel: SuperimpositionLevel,
  currentEidolonLevel: EidolonLevel,
  currentSuperimpositionLevel: SuperimpositionLevel,
}

export type SkinTarget = {
  kind: WarpTargetKind.SKIN,
  id: string,
  skin: SkinGoal,
}

// drawsDone: draws already made without the outfit. drawTarget: the last draw the player will go up to.
export type SkinGoal = {
  bannerId: string,
  drawsDone: number,
  drawTarget: number,
}

export type WarpMilestoneResult = { warps: number, wins: number }

// Skin rows show the jade cost through this draw and whether earlier goals leave enough jade to reach it.
export type SkinDrawResult = { draw: number, jades: number, wins: number, unaffordable: boolean }

export type WarpResult = null | {
  targetResults: WarpTargetResult[],
  request: EnrichedWarpRequest,
}

export type WarpTargetResult =
  | { kind: WarpTargetKind.WARP, target: WarpTarget, milestoneResults: Record<string, WarpMilestoneResult> }
  | { kind: WarpTargetKind.SKIN, target: SkinTarget, milestoneResults: Record<string, SkinDrawResult> }

export type EnrichedWarpRequest = {
  warps: number,
  totalStarlight: number,
  totalPasses: number,
  additionalPasses: number,
  totalJade: number,
  // Enrichment runs on the planner's resolved values: empty (account-mode) budgets and pity have
  // already been resolved into concrete numbers by then, so the enriched request always carries
  // numbers here. `passes` is the resolved Pass tickets plus the starlight converted at 20:1.
  jades: number,
  passes: number,
  starlightCount: number,
  pityCharacter: number,
  guaranteedCharacter: boolean,
  pityLightCone: number,
  guaranteedLightCone: boolean,
} & WarpRequest

export type WarpIncomeDefinition = {
  passes: number,
  id: string,
  version: string,
  type: WarpIncomeType,
  phase: number,
}

export const DEFAULT_WARP_TARGET: WarpTarget = {
  kind: WarpTargetKind.WARP,
  id: 'target-1',
  characterId: null,
  lightConeId: null,
  targetEidolonLevel: EidolonLevel.E6,
  targetSuperimpositionLevel: SuperimpositionLevel.S5,
  currentEidolonLevel: EidolonLevel.NONE,
  currentSuperimpositionLevel: SuperimpositionLevel.NONE,
}

export const DEFAULT_WARP_REQUEST: WarpRequest = {
  passes: null,
  starlightCount: null,
  jades: null,
  income: [],
  targets: [],
  simpleSkinGoal: null,
  plannerMode: PlannerMode.SIMPLE,
  strategy: WarpStrategy.E0,
  starlight: StarlightRefund.REFUND_AVG,
  pityCharacter: null,
  guaranteedCharacter: false,
  pityLightCone: null,
  guaranteedLightCone: false,
  advancedSteps: [],
  advancedRuns: ADVANCED_DEFAULT_RUNS,
  advancedDistribution: AdvancedDistribution.EMPIRICAL,
}

function generateOption(version: string, phase: number, type: WarpIncomeType, passes: number): WarpIncomeDefinition {
  return {
    passes,
    version,
    phase,
    type,
    id: generateOptionKey(version, phase, type),
  }
}

function generateOptionKey(version: string, phase: number, type: WarpIncomeType) {
  return `${version}_p${phase}_${type}`
}

export function generateOptions(
  version: string,
  f2pTotal: number,
  f2pFirstHalf: number,
  expressTotal: number,
  expressFirstHalf: number,
  bpTotal: number,
  bpFirstHalf: number,
) {
  return [
    generateOption(version, 1, WarpIncomeType.F2P, f2pFirstHalf),
    generateOption(version, 2, WarpIncomeType.F2P, f2pTotal - f2pFirstHalf),
    generateOption(version, 1, WarpIncomeType.EXPRESS, expressFirstHalf),
    generateOption(version, 2, WarpIncomeType.EXPRESS, expressTotal - expressFirstHalf),
    generateOption(version, 1, WarpIncomeType.BP_EXPRESS, bpFirstHalf),
    generateOption(version, 2, WarpIncomeType.BP_EXPRESS, bpTotal - bpFirstHalf),
  ]
}

export const NONE_WARP_INCOME_OPTION = generateOption('NONE', 0, WarpIncomeType.NONE, 0)

const excludedCharacterIds = new Set<CharacterId>([
  Bailu.id,
  Bronya.id,
  Clara.id,
  Gepard.id,
  Himeko.id,
  WeltB1.id,
  Yanqing.id,
])

export function isPremiumCharacter(id: CharacterId): boolean {
  const meta = getGameMetadata().characters
  if (meta[id] == null || meta[id].rarity !== 5 || isTrailblazerId(id)) return false
  if (meta[`${id}b1` as CharacterId] != null) return false
  if (excludedCharacterIds.has(id)) return false
  return true
}

let premiumLightConeIds: Set<LightConeId> | null = null
function getPremiumLightConeIds(): Set<LightConeId> {
  if (premiumLightConeIds) return premiumLightConeIds
  premiumLightConeIds = new Set<LightConeId>()
  for (const [charId, config] of getAllCharacterConfigs()) {
    if (isPremiumCharacter(charId) && config.defaultLightCone) {
      premiumLightConeIds.add(config.defaultLightCone)
    }
  }
  return premiumLightConeIds
}

export function isPremiumLightCone(id: LightConeId): boolean {
  return getPremiumLightConeIds().has(id)
}
