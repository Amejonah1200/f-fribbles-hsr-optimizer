import type { V4ParserMaterial } from 'lib/importer/kelzFormatParser'
import type { WarpRequest } from 'lib/tabs/tabWarp/warpCalculatorTypes'

// The account's warp standing the planner falls back to: the pity each banner type stands at plus the account's
// jades, Pass tickets, and Undying Starlight, as the archiver's GET /accounts/{uid}/gacha reports them (the scanner's
// live funds and materials override the funds while a capture runs). The planner uses it whenever
// a box is left empty — a typed number is always the user's own. See
// docs/dev/warp-planner-account-pity.md.

/** One banner type's pity, as the archiver's standing reports it */
export type AccountBannerPity = {
  /** Pulls since the account's last 5★ on this banner type */
  pity: number,
  /** Whether the account's next 5★ is guaranteed to be the featured one */
  guaranteed: boolean,
}

export type AccountWarpPity = {
  character: AccountBannerPity | null,
  lightCone: AccountBannerPity | null,
}

/** The warp currency, as the archiver's standing counts it from the bag */
export type AccountFunds = {
  /** Stellar Jade plus Oneric Shards — the account's currency */
  jades: number,
  /** Star Rail Special Passes (material 102), for the event warps */
  passes: number,
  /** Raw Undying Starlight (material 252), unconverted */
  starlight: number,
}

/** The account's warp standing, as GET /accounts/{uid}/gacha reports it: the pity the planner
 * falls back to, plus the warp currency the bag holds */
export type AccountGacha = {
  pity: AccountWarpPity,
  funds: AccountFunds,
}

/** What the planner resolves empty boxes against: the account's banner pity plus its warp currency.
 * Pity and currency come from the archiver's standing and live GachaResult events — the scanner's
 * live funds and materials override the currency while a capture runs. */
export type AccountWarpSnapshot = AccountWarpPity & {
  jades: number | null,
  /** Pass tickets on hand (material 102) */
  passes: number | null,
  /** Raw Undying Starlight on hand (material 252), converted to passes at STARLIGHT_PER_PASS */
  starlightCount: number | null,
}

/** No account read yet — or none connected */
export const EMPTY_ACCOUNT_WARP_PITY: AccountWarpPity = { character: null, lightCone: null }

/** The 5★ pity update a GachaResult event carries, as the archiver's websocket sends it: an
 * AddPity's amount climbs the counter, a ResetPity's amount is the counter the batch's 5★ left it
 * at, with the guarantee state the 5★ set */
export type GachaPityUpdate =
  | { kind: 'AddPity', amount: number }
  | { kind: 'ResetPity', amount: number, set_guarantee: boolean }

/** Reads the archiver's account standing into the two banner types the planner simulates, plus the
 * warp currency. Only the Character (11) and LightCone (12) pools matter — standard and departure
 * warps have no place in the plan, and a pool the standing can't read is left null rather than
 * guessed at. Null when the answer isn't a standing at all */
export function parseAccountGacha(body: unknown): AccountGacha | null {
  const record = body as { funds?: unknown, pools?: unknown } | null | undefined
  if (record == null || !Array.isArray(record.pools)) return null

  let character: AccountBannerPity | null = null
  let lightCone: AccountBannerPity | null = null
  for (const entry of record.pools) {
    const pool = entry as { gacha_type?: unknown, pity5?: unknown, guarantee5?: unknown } | null
    const bannerPity = toBannerPity(pool)
    if (bannerPity == null) continue
    if (pool?.gacha_type === 11) character = bannerPity
    else if (pool?.gacha_type === 12) lightCone = bannerPity
  }

  const funds = record.funds as { stellar_jade?: unknown, oneric_shards?: unknown, special_passes?: unknown, starlight?: unknown } | null | undefined
  return {
    pity: { character, lightCone },
    funds: {
      jades: countOf(funds?.stellar_jade) + countOf(funds?.oneric_shards),
      passes: countOf(funds?.special_passes),
      starlight: countOf(funds?.starlight),
    },
  }
}

/** A funds count as the standing sends it — anything unreadable stands at none */
function countOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

function toBannerPity(record: { pity5?: unknown, guarantee5?: unknown } | null): AccountBannerPity | null {
  const pity = record?.pity5
  if (typeof pity !== 'number' || !Number.isFinite(pity) || pity < 0) return null
  // Event banners always know their guarantee; a null (an unknown one) reads as not guaranteed
  return { pity: Math.floor(pity), guaranteed: record?.guarantee5 === true }
}

/** Moves the account snapshot by a live GachaResult event's 5★ update. Standard banners and
 * unreadable updates leave the snapshot as it was. With no snapshot yet, an increment starts the
 * counter at the event's own amount — the debounced standing re-read corrects it either way */
export function applyGachaResultPity(
  snapshot: AccountWarpPity,
  bannerType: string,
  pity5: GachaPityUpdate | null | undefined,
): AccountWarpPity {
  const slot = bannerType === 'Character' ? 'character' : bannerType === 'LightCone' ? 'lightCone' : null
  if (slot == null) return snapshot
  if (pity5 == null || !Number.isFinite(pity5.amount) || pity5.amount < 0) return snapshot

  const current = snapshot[slot]
  const next: AccountBannerPity = pity5.kind === 'ResetPity'
    ? { pity: pity5.amount, guaranteed: pity5.set_guarantee }
    : { pity: (current?.pity ?? 0) + pity5.amount, guaranteed: current?.guaranteed ?? false }
  return { ...snapshot, [slot]: next }
}

/** How much Undying Starlight makes one Pass — the exchange rate the archiver's warps_in_hand uses */
export const STARLIGHT_PER_PASS = 20

/** The account's Pass tickets on hand (material 102 — the scanner's material bag key) */
export function accountWarpPasses(materials: Record<string, V4ParserMaterial>): number {
  return materials['102']?.count ?? 0
}

/** The account's raw Undying Starlight on hand (material 252), unconverted */
export function accountStarlight(materials: Record<string, V4ParserMaterial>): number {
  return materials['252']?.count ?? 0
}

/** The values the planner actually starts from: every empty (null) field takes the account's state,
 * and a typed number is the user's own and wins. Each banner resolves on its own — the guarantee
 * follows its banner's pity box, so an empty box means the account decides both. The returned
 * `passes` is the plan's whole pass budget: the resolved tickets plus the resolved starlight
 * converted at 20:1 — the engine only ever sees one combined number */
export function resolveAccountValues(
  values: Pick<WarpRequest, 'pityCharacter' | 'guaranteedCharacter' | 'pityLightCone' | 'guaranteedLightCone' | 'jades' | 'passes' | 'starlightCount'>,
  account: AccountWarpSnapshot,
): {
  jades: number,
  passes: number,
  starlightCount: number,
  pityCharacter: number,
  guaranteedCharacter: boolean,
  pityLightCone: number,
  guaranteedLightCone: boolean,
} {
  const characterPity = values.pityCharacter
  const lightConePity = values.pityLightCone
  const passes = values.passes ?? account.passes ?? 0
  const starlightCount = values.starlightCount ?? account.starlightCount ?? 0
  return {
    jades: values.jades ?? account.jades ?? 0,
    passes: passes + Math.floor(starlightCount / STARLIGHT_PER_PASS),
    starlightCount,
    pityCharacter: characterPity ?? account.character?.pity ?? 0,
    guaranteedCharacter: characterPity == null
      ? (account.character?.guaranteed ?? values.guaranteedCharacter)
      : values.guaranteedCharacter,
    pityLightCone: lightConePity ?? account.lightCone?.pity ?? 0,
    guaranteedLightCone: lightConePity == null
      ? (account.lightCone?.guaranteed ?? values.guaranteedLightCone)
      : values.guaranteedLightCone,
  }
}

/** The inverse of resolveAccountValues' pass budget: the engine's combined passes split back into
 * their ticket portion. The resolver always composes passes as tickets + floor(starlight /
 * STARLIGHT_PER_PASS), so this recovers the tickets exactly; the max(0, …) guard only matters for a
 * request that never went through the resolver */
export function passBudgetTickets(passes: number, starlightCount: number): number {
  return Math.max(0, passes - Math.floor(starlightCount / STARLIGHT_PER_PASS))
}
