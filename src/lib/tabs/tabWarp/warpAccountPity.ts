import type { V4ParserMaterial } from 'lib/importer/kelzFormatParser'
import type { WarpRequest } from 'lib/tabs/tabWarp/warpCalculatorTypes'

// The account's warp standing the planner falls back to: the pity each banner type stands at (as the
// archiver's GET /accounts/{uid}/summary reports it) plus the account's jades and passes (read live
// from the scanner's funds and materials). The planner uses it whenever a box is left empty — a
// typed number is always the user's own. See docs/dev/warp-planner-account-pity.md.

/** One banner type's pity, as the archiver's summary reports it */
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

/** What the planner resolves empty boxes against: the account's banner pity plus its warp currency.
 * Pity comes from the archiver's summary and live GachaResult events; jades and passes come from the
 * scanner's live funds and materials. */
export type AccountWarpSnapshot = AccountWarpPity & {
  jades: number | null,
  passes: number | null,
}

/** No account read yet — or none connected */
export const EMPTY_ACCOUNT_WARP_PITY: AccountWarpPity = { character: null, lightCone: null }

/** The 5★ pity update a GachaResult event carries, as the archiver's websocket sends it: an
 * AddPity's amount climbs the counter, a ResetPity's amount is the counter the batch's 5★ left it
 * at, with the guarantee state the 5★ set */
export type GachaPityUpdate =
  | { kind: 'AddPity', amount: number }
  | { kind: 'ResetPity', amount: number, set_guarantee: boolean }

/** Reads the archiver's account summary into the two banner types the planner simulates. Only the
 * Character and LightCone pools matter — standard and departure warps have no place in the plan, and
 * a pool the summary can't read is left null rather than guessed at */
export function parseAccountSummary(body: unknown): AccountWarpPity {
  const pools = (body as { pools?: unknown } | null | undefined)?.pools
  if (!Array.isArray(pools)) return EMPTY_ACCOUNT_WARP_PITY

  let character: AccountBannerPity | null = null
  let lightCone: AccountBannerPity | null = null
  for (const entry of pools) {
    const record = entry as { pool?: unknown, pity5?: unknown, guarantee5?: unknown } | null
    const bannerPity = toBannerPity(record)
    if (bannerPity == null) continue
    if (record?.pool === 'Character') character = bannerPity
    else if (record?.pool === 'LightCone') lightCone = bannerPity
  }
  return { character, lightCone }
}

function toBannerPity(record: { pool?: unknown, pity5?: unknown, guarantee5?: unknown } | null): AccountBannerPity | null {
  const pity = record?.pity5
  if (typeof pity !== 'number' || !Number.isFinite(pity) || pity < 0) return null
  // Event banners always know their guarantee; a null (an unknown one) reads as not guaranteed
  return { pity: Math.floor(pity), guaranteed: record?.guarantee5 === true }
}

/** Moves the account snapshot by a live GachaResult event's 5★ update. Standard banners and
 * unreadable updates leave the snapshot as it was. With no snapshot yet, an increment starts the
 * counter at the event's own amount — the debounced summary re-read corrects it either way */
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

/** The account's warp passes: the Pass tickets on hand plus the Undying Starlight converted at 20
 * starlight per pass — the same conversion the archiver's warps_in_hand uses. Material ids 102 (Pass)
 * and 252 (Undying Starlight) are the scanner's material bag keys. */
export function accountWarpPasses(materials: Record<string, V4ParserMaterial>): number {
  const specialPasses = materials['102']?.count ?? 0
  const undyingStarlight = materials['252']?.count ?? 0
  return specialPasses + Math.floor(undyingStarlight / 20)
}

/** The values the planner actually starts from: every empty (null) field takes the account's state,
 * and a typed number is the user's own and wins. Each banner resolves on its own — the guarantee
 * follows its banner's pity box, so an empty box means the account decides both */
export function resolveAccountValues(
  values: Pick<WarpRequest, 'pityCharacter' | 'guaranteedCharacter' | 'pityLightCone' | 'guaranteedLightCone' | 'jades' | 'passes'>,
  account: AccountWarpSnapshot,
): { jades: number, passes: number, pityCharacter: number, guaranteedCharacter: boolean, pityLightCone: number, guaranteedLightCone: boolean } {
  const characterPity = values.pityCharacter
  const lightConePity = values.pityLightCone
  return {
    jades: values.jades ?? account.jades ?? 0,
    passes: values.passes ?? account.passes ?? 0,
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
