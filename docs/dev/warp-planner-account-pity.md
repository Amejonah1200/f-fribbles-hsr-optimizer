# Warp Planner — account sync (design spec)

Status: **implemented** (pity + guarantee + jades + passes + starlight) — all design decisions
confirmed with the requester (2026-12-23).

---

## 1. Overview

The Warp Planner's resource inputs can start from the **account's live standing** instead of typed
numbers. The contract is one sentence:

> **An empty box takes the account's value; a typed number is the user's own and the scanner never
> overwrites it.**

Empty means `null` in the form (`DEFAULT_WARP_REQUEST`), and the empty box shows a gray
**placeholder** with the account value — what the plan will start from until a number is typed over
it. This applies to:

- `pityCharacter` / `pityLightCone` — pulls since the account's last 5★ on each banner
- `guaranteedCharacter` / `guaranteedLightCone` — the 50/50 state behind each pity counter
- `jades` — Stellar Jade + Oneiric Shards
- `passes` — Pass tickets on hand
- `starlightCount` — raw Undying Starlight on hand; the plan converts it to passes at 20:1 and adds
  it to the pass budget

Everything is gated behind the existing **Import tab → "warp resources" toggle**
(`ingestWarpResources`); turning it off clears the account snapshot (placeholders fall back to `0`
and the Guaranteed controls become editable again).

---

## 2. Confirmed decision log

| # | Decision | Outcome |
|---|----------|---------|
| 1 | Empty-vs-typed contract | `null` = account mode; any typed number (including `0`) wins |
| 2 | Jades/passes source | **Frontend scanner store** (`gachaFunds` / `materials`) — the archiver's HTTP summary has funds but no materials |
| 3 | Pity source | **Archiver HTTP**: `GET {httpBaseUrl(websocketUrl)}/accounts/{uid}/summary` (`pools` → `Character` / `LightCone` → `pity5` + `guarantee5`) |
| 4 | Live pity updates | `GachaResult` websocket events adjust the in-memory snapshot; a debounced (2 s) summary refetch lets the archiver's records settle. `PullsConfirmed` refetches too |
| 5 | Guarantee locking | While a pity box is empty **and** the account is known, the Guaranteed control shows the account's guarantee, locked; a typed pity (or no account) hands it back to the user |
| 6 | Disconnect behavior | The snapshot **persists** across a scanner disconnect (the store resets, the planner keeps the last known values); only the toggle clears it |
| 7 | Failure mode | Best-effort: a failed/unreachable summary read is silent and keeps the last snapshot (or empty state) |
| 8 | Form writes | The sync hook **never writes into the form** — resolution happens at plan time (`resolveAccountValues`), so typed numbers are untouchable |
| 9 | Passes / starlight split | The budget input is two boxes: **Passes** (tickets) and **Starlight** (raw Undying Starlight). The plan converts starlight at 20:1 (`STARLIGHT_PER_PASS`) when it resolves the budget — the engine only ever sees one combined `passes` number, so the summary equation, the skin path, and the advanced sim need no changes |
| 10 | Label clash | The refund-rate dropdown (None/Low/Avg/High) is labelled **Starlight refund**; the numeric box takes the clean **Starlight** label |
| 11 | Settings grid | Five resource fields in a two-column grid: **Additional resources** spans both columns so the grid has no empty cell |
| 12 | Results separator | Shows the budget the way the inputs do: jades + **Pass tickets** + **raw starlight** (+ additional income) (+ refund starlight) = warps. The ticket portion comes from `passBudgetTickets`, the inverse of the resolver's composition; the starlight term hides at 0, like additional income |

---

## 3. Data sources

### Pity (archiver summary)

`GET /accounts/{uid}/summary` reports one pool entry per banner type. Only `Character` and
`LightCone` matter (standard/departure have no place in a plan); a pool the summary can't read is
left `null` rather than guessed. `uid` = `lastScanData?.metadata?.uid ?? selectedUid`.

`GachaResult` events carry the 5★ update as:

- `AddPity { amount }` — climbs the counter
- `ResetPity { amount, set_guarantee }` — the counter the batch's 5★ left it at, plus the
  guarantee state that 5★ set

### Jades, passes & starlight (scanner store)

Read live from `useScannerState` (set by the initial scan, kept current by the scanner's
`UpdateGachaFunds` / `UpdateMaterials` events):

- `jades = gachaFunds.stellar_jade + gachaFunds.oneric_shards`
- `passes = materials['102'].count` — the Pass tickets on hand (`accountWarpPasses`)
- `starlightCount = materials['252'].count` — raw Undying Starlight (`accountStarlight`); material
  ids 102 / 252 are the scanner's bag keys

Funds arrive with — or after — the initial scan that fills the material bag, so funds being present
means the bag is too.

---

## 4. Resolution & normalization

- `resolveAccountValues(values, account)` (in `warpAccountPity.ts`) merges the form values with the
  account snapshot at plan time: every `null` field takes the account's, everything else passes
  through. Each budget field resolves on its own — typed tickets with empty starlight still take
  the account's starlight. The returned `passes` is the combined budget: resolved tickets plus
  `floor(resolved starlight / STARLIGHT_PER_PASS)`. The result is spread over the form values
  **before** `calculateWarps` / `enrichWarpRequest`, so the engine only ever sees concrete numbers.
- `normalizeWarpRequest` (save/load) reads a saved counter with `normalizeCount`: `null`, garbage,
  and `""` all read as **empty** (account mode survives a round trip instead of degrading to a
  typed zero); a finite number is floored and clamped at 0. A saved plan from before the
  starlight split has no `starlightCount` and reads as empty (account mode). Its old combined
  `passes` number loads as tickets — retype it once if the plan should match the old total.

### Whole numbers only

Jades, passes, starlight, and both pity counters are integer resources. The number fields set
`allowDecimal={false}` so a decimal can't be typed, and both normalization paths (`emptyToNull` on
change and `normalizeCount` on load) floor a fractional value as a backstop — a stray `1.5` (e.g.
from an old save) loads as `1` rather than carrying a decimal into the plan.

### The `""` trap

Mantine's `NumberInput` reports a **cleared** box as `""` (empty string), not `null` — and `""` is
not nullish, so `"" ?? accountValue` silently keeps `""` (which the engine then reads as `0`). The
settings panel's number fields therefore normalize on change (`emptyToNull`): `""` (or any
non-finite value) is stored as `null`, keeping the form's `number | null` contract intact. Without
this, an empty box showed the correct placeholder while the plan used 0.

---

## 5. File map

- `src/lib/tabs/tabWarp/warpAccountPity.ts` — pure helpers: `parseAccountSummary`,
  `applyGachaResultPity`, `accountWarpPasses`, `accountStarlight`, `resolveAccountValues`,
  `STARLIGHT_PER_PASS`; the `AccountWarpSnapshot` type.
- `src/lib/tabs/tabWarp/useWarpScannerSync.ts` — the sync hook: summary fetch + debounced refetch,
  `GachaResult` / `PullsConfirmed` handling, scanner-store subscription for jades/passes/starlight;
  returns the `AccountWarpSnapshot`.
- `src/lib/tabs/tabWarp/WarpCalculatorTab.tsx` — spreads `resolveAccountValues(values, account)`
  over the form values before calculating.
- `src/lib/tabs/tabWarp/WarpSettingsPanel.tsx` — account-value placeholders, Guaranteed locking,
  and the `emptyToNull` change normalization.
- `src/lib/tabs/tabWarp/warpCalculatorTypes.ts` — `WarpRequest` jades/passes/pity are
  `number | null`; `EnrichedWarpRequest` overrides them back to `number`.
- `src/lib/tabs/tabWarp/warpCalculatorController.ts` — `normalizeCount` / `normalizeWarpRequest`.