import {
  scannerChannel,
  useScannerState,
} from 'lib/tabs/tabImport/ScannerWebsocketClient'
import {
  type AccountGacha,
  accountStarlight,
  accountWarpPasses,
  type AccountWarpSnapshot,
  applyGachaResultPity,
  EMPTY_ACCOUNT_WARP_PITY,
  parseAccountGacha,
} from 'lib/tabs/tabWarp/warpAccountPity'
import { httpBaseUrl } from 'lib/tabs/tabWarpHistory/useWarpHistorySync'
import { debounceEffect } from 'lib/utils/frontendUtils'
import {
  useCallback,
  useEffect,
  useState,
} from 'react'

// How long a pull waits for the archiver's records to settle before the standing is re-read
const GACHA_REFETCH_DEBOUNCE_MS = 2000

/** Reads the archiver's account standing, or null when it can't be reached or read */
async function fetchAccountGacha(baseUrl: string, uid: number): Promise<AccountGacha | null> {
  try {
    const response = await fetch(`${baseUrl}/accounts/${uid}/gacha`)
    if (!response.ok) return null
    return parseAccountGacha(await response.json())
  } catch {
    // Best-effort: the planner works without the archiver, and a failed read keeps the last one
    return null
  }
}

/** The archiver the planner reads the account's pity from, read fresh for debounced follow-ups —
 * null while the scanner isn't connected, Live Import is off, warp resource importing is off, or
 * no account is picked yet */
function accountTarget(): { baseUrl: string, uid: number } | null {
  const { connected, ingest, ingestWarpResources, websocketUrl, lastScanData, selectedUid } = useScannerState.getState()
  if (!connected || !ingest || !ingestWarpResources) return null
  const uid = lastScanData?.metadata?.uid ?? selectedUid
  if (uid == null) return null
  const baseUrl = httpBaseUrl(websocketUrl)
  return baseUrl ? { baseUrl, uid } : null
}

// Mirrors live scanner state into the account snapshot the warp planner falls back to: the pity from
// the archiver's standing (plus live GachaResult events), and the jades, passes, and starlight from
// the archiver's funds — the scanner's live funds and materials override them while a capture runs.
// The returned snapshot is what empty boxes resolve against — none of it is ever written into the
// form, so a number the user typed is never overwritten.
export function useWarpScannerSync(): AccountWarpSnapshot {
  const [accountPity, setAccountPity] = useState(EMPTY_ACCOUNT_WARP_PITY)
  // The account's currency, held so it survives a disconnect (like pity) and clears only when warp
  // resource importing is turned off; the scanner store itself resets on disconnect.
  const [accountJades, setAccountJades] = useState<number | null>(null)
  const [accountPasses, setAccountPasses] = useState<number | null>(null)
  const [accountStarlightCount, setAccountStarlightCount] = useState<number | null>(null)

  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const ingestWarpResources = useScannerState((s) => s.ingestWarpResources)
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const uid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? s.selectedUid)
  const gachaFunds = useScannerState((s) => s.gachaFunds)
  const materials = useScannerState((s) => s.materials)

  const baseUrl = connected && ingest && ingestWarpResources && uid != null ? httpBaseUrl(websocketUrl) : null

  // Applies an archiver standing read: the pity always stands in for the account's; the funds only
  // when the scanner hasn't read its own — the scanner's live funds are fresher during a capture,
  // and its material bag arrives with them
  const takeGacha = useCallback((gacha: AccountGacha) => {
    setAccountPity(gacha.pity)
    if (useScannerState.getState().gachaFunds == null) {
      setAccountJades(gacha.funds.jades)
      setAccountPasses(gacha.funds.passes)
      setAccountStarlightCount(gacha.funds.starlight)
    }
  }, [])

  // Read the account's standing when the archiver (re)appears or the picked account changes
  useEffect(() => {
    if (baseUrl == null || uid == null) return
    let cancelled = false
    void (async () => {
      const gacha = await fetchAccountGacha(baseUrl, uid)
      if (!cancelled && gacha != null) takeGacha(gacha)
    })()
    return () => {
      cancelled = true
    }
  }, [baseUrl, uid, takeGacha])

  // Snapshot the account's jades, passes, and starlight from the scanner's live funds and materials.
  // The funds arrive with — or after — the initial scan that fills the material bag, so funds being
  // present means the bag is too; with no funds read yet, or after a disconnect resets the store,
  // the last snapshot stays put.
  useEffect(() => {
    if (!ingestWarpResources) {
      setAccountJades(null)
      setAccountPasses(null)
      setAccountStarlightCount(null)
      return
    }
    if (gachaFunds == null) return
    setAccountJades(gachaFunds.stellar_jade + gachaFunds.oneric_shards)
    setAccountPasses(accountWarpPasses(materials))
    setAccountStarlightCount(accountStarlight(materials))
  }, [ingestWarpResources, gachaFunds, materials])

  // Turning warp resource importing off also turns the account fallback off
  useEffect(() => {
    if (!ingestWarpResources) setAccountPity(EMPTY_ACCOUNT_WARP_PITY)
  }, [ingestWarpResources])

  // A debounced standing re-read lets the archiver's own records settle the snapshot after pulls
  const refetchAfterPulls = useCallback(() => {
    debounceEffect('warpAccountPityRefetch', GACHA_REFETCH_DEBOUNCE_MS, () => {
      const target = accountTarget()
      if (target == null) return
      void fetchAccountGacha(target.baseUrl, target.uid).then((gacha) => {
        if (gacha != null) takeGacha(gacha)
      })
    })
  }, [takeGacha])

  scannerChannel.use((event) => {
    if (!useScannerState.getState().ingestWarpResources) return

    switch (event.event) {
      case 'GachaResult':
        // Live pulls move the account snapshot — never a pity number the user typed
        setAccountPity((prev) => applyGachaResultPity(prev, event.data.banner_type, event.data.pity_5))
        refetchAfterPulls()
        break

      case 'PullsConfirmed':
        // The archiver corrected its records; re-read the authoritative standing
        refetchAfterPulls()
        break
    }
  }, [refetchAfterPulls])

  return { ...accountPity, jades: accountJades, passes: accountPasses, starlightCount: accountStarlightCount }
}
