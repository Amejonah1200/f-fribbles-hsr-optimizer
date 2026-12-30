import { SaveState } from 'lib/state/saveState'
import { useGlobalStore } from 'lib/stores/app/appStore'
import { gridStore } from 'lib/stores/gridStore'
import { useRelicStore } from 'lib/stores/relic/relicStore'
import { AppPages } from 'lib/tabs/navigation/constants'
import {
  handleDeleteLightCone,
  handleDeleteRelic,
  handleUpdateCharacter,
  handleUpdateLightCone,
  handleUpdateMaterial,
  handleUpdateRelic,
  initialScan,
  scannerChannel,
  type ScannerEvent,
  usePrivateScannerState,
  useScannerState,
} from 'lib/tabs/tabImport/scannerStore'
import { useRelicsTabStore } from 'lib/tabs/tabRelics/useRelicsTabStore'
import { debounceEffect } from 'lib/utils/frontendUtils'
import useWebSocket from 'partysocket/use-ws'
import {
  useEffect,
  useRef,
} from 'react'

// Re-export public API for backward compatibility
export { DEFAULT_WEBSOCKET_URL, scannerChannel, useScannerState } from 'lib/tabs/tabImport/scannerStore'

export function ScannerWebsocket() {
  const relicSelectionBuffer = useRef<string[]>([])

  const websocketUrl = usePrivateScannerState((s) => s.websocketUrl)

  // Ensure we mark ourselves as disconnected when the component unmounts
  useEffect(() => {
    return () => {
      usePrivateScannerState.getState().setConnected(false)
    }
  }, [])

  useWebSocket(websocketUrl, undefined, {
    onOpen: () => {
      usePrivateScannerState.getState().setConnected(true)
    },
    onClose: () => {
      usePrivateScannerState.getState().setConnected(false)
    },
    onMessage: (message) => {
      let event: ScannerEvent
      try {
        event = JSON.parse(message.data)
      } catch (e) {
        console.error('Failed to parse scanner message', e)
        return
      }

      const state = usePrivateScannerState.getState()

      try {
        // TODO: Optimize by batching updates to the db where possible
        switch (event.event) {
          case 'InitialScan':
            initialScan(state, event.data)
            break
          case 'GachaResult':
            // We don't store any state for gacha results
            // Since they are only relative currently
            break
          case 'PullsConfirmed':
            // The warp history tab handles this via the scanner channel; nothing to do here
            break
          case 'UpdateGachaFunds':
            state.updateGachaFunds(event.data)
            break
          case 'UpdateRelics': {
            event.data.forEach((relic) => {
              handleUpdateRelic(state, relic)
              relicSelectionBuffer.current.push(relic._uid)
            })
            const firstRerollRelic = event.data.find(
              (relic) => relic.reroll_substats && relic.reroll_substats.length > 0,
            )
            const { rerollRelic } = state
            if (firstRerollRelic) {
              state.setRerollRelic(firstRerollRelic)
            } else if (rerollRelic && event.data.some((relic) => relic._uid === rerollRelic._uid)) {
              // The relic with a pending reroll was synced back without one, so the reroll
              // was confirmed or cancelled in game and the preview is no longer pending
              state.setRerollRelic(null)
            }
            break
          }
          case 'UpdateMaterials':
            event.data.forEach((material) => {
              handleUpdateMaterial(state, material)
            })
            break
          case 'UpdateLightCones':
            event.data.forEach((lightCone) => {
              handleUpdateLightCone(state, lightCone)
            })
            break
          case 'UpdateCharacters':
            event.data.forEach((character) => {
              handleUpdateCharacter(state, character)
            })
            break
          case 'DeleteRelics': {
            const { rerollRelic } = state
            event.data.forEach((relicId) => {
              handleDeleteRelic(state, relicId)
            })
            if (rerollRelic && event.data.includes(rerollRelic._uid)) {
              state.setRerollRelic(null)
            }
            break
          }
          case 'DeleteLightCones':
            event.data.forEach((lightConeId) => {
              handleDeleteLightCone(state, lightConeId)
            })
            break
          case 'RelicBox':
            switch (event.data.kind) {
              case 'Confirmed':
                useScannerState.getState().setReconBoxRelic(null)
                break
              case 'Add':
                useScannerState.getState().addReconRelic(event.data.relic_id)
                useRelicStore.getState().registerReconRelic(event.data.relic_id)
                break
              case 'Open':
                useScannerState.getState().setReconBoxRelic(event.data.relic)
            }
            break
          default:
            console.error(`Unknown event: ${JSON.stringify(event)}`)
            break
        }
      } catch (e) {
        console.error('Error processing scanner event', event.event, e)
      }

      // Broadcast the event
      if (state.ingest) {
        // TODO: Should we always broadcast (ignore ingest flag?)
        scannerChannel.send(event)
      }

      debounceEffect('scannerWebsocketForceUpdates', 100, () => {
        const activeKey = useGlobalStore.getState().activeKey
        switch (activeKey) {
          case AppPages.RELICS:
            if (relicSelectionBuffer.current.length > 0) {
              const ids = Array.from(
                new Set(
                  relicSelectionBuffer.current.filter(
                    (id) => usePrivateScannerState.getState().relics[id], // Ensure the relic still exists
                  ),
                ),
              )

              useRelicsTabStore.getState().setSelectedRelicsIds(ids)
              relicSelectionBuffer.current = []
            }
            break
          case AppPages.OPTIMIZER:
            gridStore.optimizerGridApi()?.redrawRows()
            break
        }
      })

      SaveState.delayedSave()
    },
  })

  return null
}
