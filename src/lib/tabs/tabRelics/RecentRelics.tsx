import { type Parts } from 'lib/constants/constants'
import { ReliquaryArchiverParser } from 'lib/importer/importConfig'
import { useRelicStore } from 'lib/stores/relic/relicStore'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import { RecentRelicCard } from 'lib/tabs/tabRelics/RecentRelicCard'
import { useRelicsTabStore } from 'lib/tabs/tabRelics/useRelicsTabStore'
import {
  memo,
  useCallback,
  useMemo,
} from 'react'
import { useShallow } from 'zustand/react/shallow'

function padArray<T>(array: T[], length: number, filler: T): T[] {
  return [...array, ...Array(length - array.length).fill(filler)]
}

const RECON_BORDER_COLOR = '#ffd700'

export const RecentRelics = memo(() => {
  const { focusCharacter: scoringCharacter, selectedRelicId, setSelectedRelicsIds } = useRelicsTabStore(
    useShallow((s) => ({
      focusCharacter: s.focusCharacter,
      selectedRelicId: s.selectedRelicId,
      setSelectedRelicsIds: s.setSelectedRelicsIds,
    })),
  )
  const recentRelicIDs = useScannerState((s) => s.recentRelics)
  const reconBoxRelic = useScannerState((s) => s.reconBoxRelic)
  const { allRelics, reconRelicIdByPart } = useRelicStore(useShallow((s) => ({
    allRelics: s.relicsById,
    reconRelicIdByPart: s.reconRelicIdByPart,
  })))

  const recentRelics = recentRelicIDs
    .map((id) => allRelics[id])
    .filter((relic) => relic != null)

  const setSelectedRelicID = useCallback((id: string) => {
    setSelectedRelicsIds([id])
  }, [setSelectedRelicsIds])

  // Parse the relic box relic into a full relic so it can be previewed
  const incomingReconRelic = useMemo(() => {
    if (!reconBoxRelic) return null
    return ReliquaryArchiverParser.parseRelic({
      ...reconBoxRelic,
      location: '',
      lock: false,
      discard: false,
      _uid: 'foo',
    }, {})
  }, [reconBoxRelic])

  // While a relic recon is ongoing, the original relic and the box relic take
  // over the first two slots of the recent relics row
  const reconPair = useMemo(() => {
    if (!reconBoxRelic || !incomingReconRelic) return null
    const part = reconBoxRelic.slot.replace(/\s+/g, '') as Parts
    const originalRelicId = reconRelicIdByPart[part]
    const originalRelic = originalRelicId ? allRelics[originalRelicId] : undefined
    if (!originalRelic) return null
    return { originalRelic, incomingRelic: incomingReconRelic }
  }, [reconBoxRelic, incomingReconRelic, allRelics, reconRelicIdByPart])

  // The recon pair occupies the first two slots, so only show the remaining recent relics
  const visibleRelics = reconPair ? recentRelics.slice(2, 6) : recentRelics.slice(0, 6)

  return (
    <div
      style={{
        display: 'flex',
        gap: 10,
        justifyContent: 'space-between',
        padding: '0px 10px 10px 10px',
      }}
    >
      {reconPair && (
        <div
          style={{
            display: 'flex',
            gap: 4,
            // outline is painted outside the box, so the pair stays aligned
            // with the neighboring cards instead of being pushed out by a border
            outline: `2px solid ${RECON_BORDER_COLOR}`,
            borderRadius: 'var(--radius-md)',
          }}
        >
          <RecentRelicCard
            key={reconPair.originalRelic.id}
            relic={reconPair.originalRelic}
            isSelected={reconPair.originalRelic.id === selectedRelicId}
            scoringCharacter={scoringCharacter}
            setSelectedRelicID={setSelectedRelicID}
          />
          <RecentRelicCard
            key='recon-incoming'
            relic={reconPair.incomingRelic}
            scoringCharacter={scoringCharacter}
          />
        </div>
      )}
      {padArray(visibleRelics, reconPair ? 4 : 6, undefined).map((relic, i) => (
        <RecentRelicCard
          key={relic?.id ?? i}
          relic={relic}
          isSelected={relic?.id === selectedRelicId}
          scoringCharacter={scoringCharacter}
          setSelectedRelicID={setSelectedRelicID}
        />
      ))}
    </div>
  )
})
RecentRelics.displayName = 'RecentRelics'
