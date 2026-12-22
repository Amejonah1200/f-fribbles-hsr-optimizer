import {
  scannerChannel,
  useScannerState,
} from 'lib/tabs/tabImport/ScannerWebsocketClient'
import { useWarpHistoryStore } from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import { debounceEffect } from 'lib/utils/frontendUtils'
import {
  useEffect,
  useState,
} from 'react'

/** The archiver's HTTP address behind its websocket's, ws://host:port/ws to http://host:port */
export function httpBaseUrl(websocketUrl: string): string | null {
  try {
    const url = new URL(websocketUrl)
    if (url.protocol === 'ws:') url.protocol = 'http:'
    else if (url.protocol === 'wss:') url.protocol = 'https:'
    url.pathname = ''
    url.search = ''
    url.hash = ''
    return url.origin
  } catch {
    return null
  }
}

/** The scanner's state the warp history needs, read fresh for debounced follow-ups */
function scannerTarget(): { baseUrl: string, uid: number } | null {
  const { connected, ingest, websocketUrl, lastScanData, selectedUid } = useScannerState.getState()
  const uid = lastScanData?.metadata?.uid ?? selectedUid
  if (!connected || !ingest || uid == null) return null
  const baseUrl = httpBaseUrl(websocketUrl)
  return baseUrl ? { baseUrl, uid } : null
}

/** The account's standing with the archiver: whether it holds the account, asked while there's
 * no scan to load straight from. With nothing picked yet, the archiver's first account becomes
 * the default — its list orders the one to default to first — and GET /accounts/{uid} then says
 * whether the account is known. 'checking' covers both questions, so the tab never claims the
 * account is unknown before the archiver has answered */
export type ArchiverStanding = 'checking' | 'known' | 'unknown'

export function useArchiverStanding(): ArchiverStanding {
  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const hasScan = useScannerState((s) => s.lastScanData != null)
  const selectedUid = useScannerState((s) => s.selectedUid)
  const setSelectedUid = useScannerState((s) => s.setSelectedUid)
  const scannedUid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? null)
  const uid = scannedUid ?? selectedUid
  const baseUrl = httpBaseUrl(websocketUrl)

  const [standing, setStanding] = useState<ArchiverStanding>('checking')

  // Nothing picked yet: the archiver's first account is the default. An empty list, or one that
  // can't be read, leaves the account unknown — there is no account for the archiver to load
  useEffect(() => {
    if (!connected || !ingest || hasScan || uid != null || baseUrl == null) return
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch(`${baseUrl}/accounts`)
        if (!response.ok) throw new Error(`the archiver answered ${response.status}`)
        const body: unknown = await response.json()
        const first = Array.isArray(body) && body.length > 0 ? body[0] : null
        const firstUid = first != null && typeof first === 'object' && typeof (first as { uid?: unknown }).uid === 'number'
          ? (first as { uid: number }).uid
          : null
        if (firstUid == null || !Number.isFinite(firstUid)) {
          if (!cancelled) setStanding('unknown')
          return
        }
        if (!cancelled) setSelectedUid(firstUid)
      } catch {
        if (!cancelled) setStanding('unknown')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [connected, ingest, hasScan, uid, baseUrl, setSelectedUid])

  // The archiver confirms it holds the account — the history loads only on a yes
  useEffect(() => {
    if (!connected || !ingest || hasScan || uid == null || baseUrl == null) return
    let cancelled = false
    setStanding('checking')
    void (async () => {
      try {
        const response = await fetch(`${baseUrl}/accounts/${uid}`)
        if (!cancelled) setStanding(response.ok ? 'known' : 'unknown')
      } catch {
        if (!cancelled) setStanding('unknown')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [connected, ingest, hasScan, uid, baseUrl])

  return standing
}

/**
 * Keeps the warp history tab in step with the scanner: fetches the archiver's history when Live
 * Import is on and connected, shows each pull as the capture sees it, then lets the archiver's own
 * record confirm it. Without a scan the picked account stands in for the scanned one.
 *
 * Sync strategy:
 * - No entries yet: full fetch to populate
 * - Entries exist: fetch unconfirmed to reconcile, then fetch new confirmed since the latest
 * - PullsConfirmed websocket event: apply corrected records immediately
 */
export function useWarpHistorySync() {
  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const scannedUid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? null)
  const selectedUid = useScannerState((s) => s.selectedUid)
  const uid = scannedUid ?? selectedUid

  useEffect(() => {
    const store = useWarpHistoryStore.getState()
    if (connected && ingest && uid != null) {
      const baseUrl = httpBaseUrl(websocketUrl)
      if (baseUrl) {
        if (store.pulls.length === 0) {
          // No entries yet — full fetch
          void store.fetchPulls(baseUrl, uid)
        } else {
          // Entries exist — reconcile unconfirmed, then fetch new confirmed
          void store.fetchUnconfirmed(baseUrl, uid)
          void store.fetchConfirmedSince(baseUrl, uid)
        }
      }
    } else {
      store.clear()
    }
  }, [connected, ingest, websocketUrl, uid])

  // Handle GachaResult events — show the pull as the capture sees it
  scannerChannel.use((event) => {
    if (event.event !== 'GachaResult') return
    // The channel only carries events while Live Import is on, and only while the websocket is
    // open, so the pull can be shown at once; the archiver's record confirms it shortly after
    useWarpHistoryStore.getState().appendGachaResult(event.data)

    // After showing the optimistic pull, reconcile to pick up any corrections
    debounceEffect('warpHistoryReconcile', 1500, () => {
      const target = scannerTarget()
      if (target) {
        void useWarpHistoryStore.getState().fetchUnconfirmed(target.baseUrl, target.uid)
      }
    })
  }, [])

  // Handle PullsConfirmed events — the archiver pushed corrected records
  scannerChannel.use((event) => {
    if (event.event !== 'PullsConfirmed') return
    // Apply the corrected records immediately — no need to wait for a fetch
    useWarpHistoryStore.getState().mergeConfirmed(event.uid, event.pulls)
  }, [])
}
