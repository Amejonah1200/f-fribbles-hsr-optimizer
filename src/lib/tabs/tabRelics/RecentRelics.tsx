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

const PAIR_BORDER_COLOR = '#ffd700'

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
  const rerollRelic = useScannerState((s) => s.rerollRelic)
  const activatedBuffs = useScannerState((s) => s.activatedBuffs)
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
    return { originalRelic, previewRelic: incomingReconRelic }
  }, [reconBoxRelic, incomingReconRelic, allRelics, reconRelicIdByPart])

  // While a relic reroll is pending, the original substats and the rerolled preview
  // take over the first two slots of the recent relics row
  const rerollPair = useMemo(() => {
    if (!rerollRelic?.reroll_substats?.length) return null
    const originalRelic = ReliquaryArchiverParser.parseRelic(rerollRelic, activatedBuffs, rerollRelic.substats)
    const rerolledRelic = ReliquaryArchiverParser.parseRelic(rerollRelic, activatedBuffs, rerollRelic.reroll_substats)
    if (!originalRelic || !rerolledRelic) return null
    return { originalRelic, previewRelic: rerolledRelic }
  }, [rerollRelic, activatedBuffs])

  // A recon and a reroll can't happen at the same time, but recon wins if they overlap
  const pair = reconPair ?? rerollPair

  // The pair occupies the first two slots, so only show the remaining recent relics
  const visibleRelics = pair ? recentRelics.slice(2, 6) : recentRelics.slice(0, 6)

  return (
    <div
      style={{
        display: 'flex',
        gap: 10,
        justifyContent: 'space-between',
        padding: '0px 10px 10px 10px',
      }}
    >
      {pair && (
        <div
          style={{
            display: 'flex',
            gap: 4,
            // outline is painted outside the box, so the pair stays aligned
            // with the neighboring cards instead of being pushed out by a border
            outline: `2px solid ${PAIR_BORDER_COLOR}`,
            borderRadius: 'var(--radius-md)',
          }}
        >
          <RecentRelicCard
            key={pair.originalRelic.id}
            relic={pair.originalRelic}
            isSelected={pair.originalRelic.id === selectedRelicId}
            scoringCharacter={scoringCharacter}
            setSelectedRelicID={setSelectedRelicID}
          />
          <RecentRelicCard
            key='pair-preview'
            relic={pair.previewRelic}
            scoringCharacter={scoringCharacter}
          />
        </div>
      )}
      {padArray(visibleRelics, pair ? 4 : 6, undefined).map((relic, i) => (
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
