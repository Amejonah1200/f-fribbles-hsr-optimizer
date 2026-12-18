import { scannerChannel, useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import { useWarpHistoryStore } from 'lib/tabs/tabWarpHistory/useWarpHistoryStore'
import { debounceEffect } from 'lib/utils/frontendUtils'
import { useEffect } from 'react'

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
  const { connected, ingest, websocketUrl, lastScanData } = useScannerState.getState()
  const uid = lastScanData?.metadata?.uid
  if (!connected || !ingest || uid == null) return null
  const baseUrl = httpBaseUrl(websocketUrl)
  return baseUrl ? { baseUrl, uid } : null
}

/**
 * Keeps the warp history tab in step with the scanner: fetches the archiver's history when Live
 * Import is on and connected, shows each pull as the capture sees it, then lets the archiver's own
 * record confirm it.
 */
export function useWarpHistorySync() {
  const connected = useScannerState((s) => s.connected)
  const ingest = useScannerState((s) => s.ingest)
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const uid = useScannerState((s) => s.lastScanData?.metadata?.uid ?? null)

  useEffect(() => {
    const store = useWarpHistoryStore.getState()
    if (connected && ingest && uid != null) {
      const baseUrl = httpBaseUrl(websocketUrl)
      if (baseUrl) {
        void store.fetchPulls(baseUrl, uid)
      }
    } else {
      store.clear()
    }
  }, [connected, ingest, websocketUrl, uid])

  scannerChannel.use((event) => {
    if (event.event !== 'GachaResult') return
    // The channel only carries events while Live Import is on, and only while the websocket is
    // open, so the pull can be shown at once; the archiver's record confirms it shortly after
    useWarpHistoryStore.getState().appendGachaResult(event.data)
    debounceEffect('warpHistoryReconcile', 1500, () => {
      const target = scannerTarget()
      if (target) {
        void useWarpHistoryStore.getState().fetchPulls(target.baseUrl, target.uid)
      }
    })
  }, [])
}