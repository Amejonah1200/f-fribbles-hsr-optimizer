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
 * Keeps the warp history tab in step with the archiver's warp record: a GachaResult event
 * refetches the record, and PullsConfirmed — the history's rewrite of live pulls — does the
 * same, so the tab reads the record whole rather than patching rows itself. Both refetches
 * coalesce: a burst of events settles into one read.
 *
 * PullsConfirmed's payload is deliberately ignored — whether it carries the rewritten pulls or
 * the whole corrected history can't be told apart client-side, and the refetch settles it
 */
export function useWarpHistorySync() {
  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const scannedUid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? null)
  const selectedUid = useScannerState((s) => s.selectedUid)
  const uid = scannedUid ?? selectedUid

  useEffect(() => {
    const target = scannerTarget()
    if (target) {
      void useWarpHistoryStore.getState().fetchHistory(target.baseUrl, target.uid)
    } else {
      useWarpHistoryStore.getState().clear()
    }
  }, [connected, ingest, websocketUrl, uid])

  // GachaResult events arrive as live pulls are made. Their signature is kept, so the fetch that
  // follows can recognize the announced pulls as they land and let them animate in — and the
  // event is the refetch trigger, so the rows appear without waiting on the next pull
  scannerChannel.use((event) => {
    if (event.event !== 'GachaResult') return
    useWarpHistoryStore.getState().noteGachaResult(event.data)

    // The capture and the record share a clock to within a moment; read again once a burst
    // of events has settled
    debounceEffect('warpHistoryRefetch', 1500, () => {
      const target = scannerTarget()
      if (target) {
        void useWarpHistoryStore.getState().fetchHistory(target.baseUrl, target.uid)
      }
    })
  }, [])

  // PullsConfirmed arrives when the history confirms live pulls — or rewrites them under a
  // correction. The payload is ambiguous, so it only says: read the record again
  scannerChannel.use((event) => {
    if (event.event !== 'PullsConfirmed') return
    // The confirmation is about one account; an event for another stands alone
    const target = scannerTarget()
    if (target == null || target.uid !== event.uid) return
    debounceEffect('warpHistoryRefetch', 1500, () => {
      const current = scannerTarget()
      if (current) {
        void useWarpHistoryStore.getState().fetchHistory(current.baseUrl, current.uid)
      }
    })
  }, [])
}
