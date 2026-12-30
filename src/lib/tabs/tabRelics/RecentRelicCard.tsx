import {
  Divider,
  Progress,
  Tooltip,
} from '@mantine/core'
import chroma from 'chroma-js'
import { buffedCharacters } from 'lib/importer/kelzFormatParser'
import { RelicScorer } from 'lib/relics/scoring/relicScorer'
import {
  GRADE_CONFIG,
  type ValidGrade,
} from 'lib/relics/scoring/scoringConstants'
import type { PotentialResult } from 'lib/relics/scoring/types'
import { Assets } from 'lib/rendering/assets'
import { ScoringType } from 'lib/scoring/scoringConfig'
import { getGameMetadata } from 'lib/state/gameMetadata'
import {
  getCharacterById,
  getCharacters,
} from 'lib/stores/character/characterStore'
import { getRelicById } from 'lib/stores/relic/relicStore'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import classes from 'lib/tabs/tabRelics/RecentRelicCard.module.css'
import { RelicPreview } from 'lib/tabs/tabRelics/RelicPreview'
import { useRelicsTabStore } from 'lib/tabs/tabRelics/useRelicsTabStore'
import {
  memo,
  useMemo,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { CharacterId } from 'types/character'
import type { Relic } from 'types/relic'

interface RelicCardProps {
  relic?: Relic
  scoringCharacter?: CharacterId | null
  setSelectedRelicID?: (relicID: string) => void
  isSelected?: boolean
}

const token = {
  colorPrimary: 'var(--primary-subtle)',
  colorPrimaryBg: 'color-mix(in srgb, var(--layer-inset) 25%, transparent)',
  colorBgContainer: 'var(--layer-1)',
  colorBorderSecondary: 'var(--border-default)',
  colorTextSecondary: 'var(--text-secondary)',
  colorText: 'var(--text-primary)',
}

export const RecentRelicCard = memo((props: RelicCardProps) => {
  const { relic, scoringCharacter, setSelectedRelicID, isSelected } = props
  const excludedRelicPotentialCharacters = useRelicsTabStore(
    (s) => s.excludedRelicPotentialCharacters,
  )
  const { t } = useTranslation('relicsTab', { keyPrefix: 'RecentlyUpdatedRelics' })
  const { t: tCharacters } = useTranslation('gameData', { keyPrefix: 'Characters' })

  // Calculate score for the selected character
  const { score, potentialScore } = useMemo(() => {
    if (!relic || !scoringCharacter) return {}
    const score = RelicScorer.scoreCurrentRelic(relic, scoringCharacter)
    const potentialScore = RelicScorer.scoreRelicPotential(relic, scoringCharacter, true)
    return { score, potentialScore }
  }, [relic, scoringCharacter])

  // While a relic recon is ongoing, the best-for rows also compare this relic's
  // potential against the character's currently equipped relic in the same slot
  const isRecon = useScannerState((s) => s.reconBoxRelic != null)

  // Calculate top characters for the relic
  const topCharacters = useMemo(() => {
    const chars = getGameMetadata().characters
    const characterList = getCharacters()

    return relic && (Object.keys(chars) as (keyof typeof chars)[])
      .filter((id) => !excludedRelicPotentialCharacters.includes(id) && !buffedCharacters[id])
      .map((id) => {
        const score = RelicScorer.scoreRelicPotential(relic, id, false)
        return {
          id,
          rarity: chars[id].rarity,
          name: tCharacters(($) => $[id].Name),
          score,
          isSelected: id === scoringCharacter,
          icon: Assets.getCharacterAvatarById(id),
          equipPotentialDiff: computeEquipPotentialDiff(relic, id, score),
        }
      })
      .sort((a, b) => {
        // Break ties by score -> rarity -> character priority
        const pctDiff = b.score.bestPct - a.score.bestPct
        if (pctDiff !== 0) {
          return pctDiff
        }

        const rarityDiff = b.rarity - a.rarity
        if (rarityDiff !== 0) {
          return rarityDiff
        }

        const aRank = characterList.findIndex((c) => c.id === a.id)
        const bRank = characterList.findIndex((c) => c.id === b.id)
        return (aRank === -1 ? 999 : aRank) - (bRank === -1 ? 999 : bRank)
      })
      .slice(0, 5)
  }, [relic, scoringCharacter, excludedRelicPotentialCharacters, tCharacters, isRecon])

  // Skip render if no relic
  if (!relic) {
    return (
      <div>
        <RelicPreview relic={undefined} />
      </div>
    )
  }

  const avgPotential = Math.floor(potentialScore?.averagePct ?? 0)
  const maxPotential = Math.floor(potentialScore?.bestPct ?? 0)

  // A maxed-out relic has no upgrade rolls left, so its average and max potential
  // are the same — the best-for rows collapse them into a single number
  const gradeConfig = GRADE_CONFIG[relic.grade as ValidGrade]
  const isMaxed = gradeConfig != null && relic.enhance >= gradeConfig.maxEnhance

  return (
    <div
      className={classes.cardContainer}
      style={{
        display: 'flex',
        flexDirection: 'column',
        border: isSelected ? `2px solid ${token.colorPrimary}` : '2px solid transparent',
        backgroundColor: isSelected ? `${token.colorPrimaryBg}` : 'transparent',
      }}
    >
      <RelicPreview
        relic={relic}
        characterId={scoringCharacter}
        score={score}
        scoringType={score ? ScoringType.SUBSTAT_SCORE : ScoringType.NONE}
        setSelectedRelic={(relic) => setSelectedRelicID?.(relic.id)}
      />
      <div
        className={classes.bottomPanel}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          backgroundColor: token.colorBgContainer,
          border: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        {potentialScore && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div
                className={classes.sectionLabel}
                style={{ color: token.colorTextSecondary }}
              >
                {t(($) => $.Potential) /* POTENTIAL */}
              </div>
            </div>

            <Progress.Root size='xs' style={{ lineHeight: 0 }}>
              <Progress.Section value={avgPotential} color={getColorAtPercent(avgPotential)} />
              <Progress.Section value={maxPotential - avgPotential} color={getColorAtPercent(maxPotential)} />
            </Progress.Root>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div
                className={classes.statText}
                style={{ color: token.colorTextSecondary }}
              >
                {t(($) => $.Avg) /* AVG */}: <span className={classes.scoreHighlight} style={{ color: getColorAtPercent(avgPotential) }}>{avgPotential}%</span>
              </div>
              <div
                className={classes.statText}
                style={{ color: token.colorTextSecondary }}
              >
                {t(($) => $.Max) /* MAX */}: <span className={classes.scoreHighlight} style={{ color: getColorAtPercent(maxPotential) }}>{maxPotential}%</span>
              </div>
            </div>
          </div>
        )}

        {/* Top characters potential */}
        {(topCharacters?.length ?? 0) > 0 && (
          <>
            {potentialScore && <Divider style={{ margin: '0' }} />}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                className={classes.sectionLabel}
                style={{ color: token.colorTextSecondary }}
              >
                {t(($) => $.BestFor) /* BEST FOR */}
              </div>

              <div className={classes.characterList} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {topCharacters?.map((char) => {
                  const maxPct = Math.floor(char.score.bestPct)
                  const avgPct = Math.floor(char.score.averagePct)
                  const equipDiff = char.equipPotentialDiff

                  return (
                    <div key={char.id} style={{ display: 'flex', flexDirection: 'column', padding: '2px 4px', gap: 2 }}>
                      <div
                        className={classes.characterRow}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: char.isSelected ? token.colorPrimaryBg : 'transparent',
                        }}
                        onClick={() => setSelectedRelicID?.(relic.id)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <img
                            src={char.icon}
                            alt={char.name}
                            className={classes.characterAvatar}
                            style={{ border: `1px solid ${token.colorBorderSecondary}` }}
                          />
                          <div
                            className={classes.characterName}
                            style={{
                              color: char.isSelected ? token.colorPrimary : token.colorText,
                              fontWeight: char.isSelected ? 600 : 400,
                            }}
                          >
                            {char.name}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Tooltip label={t(($) => $.Tooltip) /* Average and maximum potential scores for this character */}>
                            <div className={classes.scoreText}>
                              <span style={{ color: getColorAtPercent(avgPct) }}>{avgPct}%</span>
                              {equipDiff && equipDiff.average !== 0 && (
                                <span style={{ color: equipDiff.average > 0 ? positiveDiffColor : negativeDiffColor }}>
                                  {`${equipDiff.average > 0 ? '+' : ''}${equipDiff.average}%`}
                                </span>
                              )}
                              {!isMaxed && (
                                <>
                                  <span style={{ color: token.colorTextSecondary }}>/</span>
                                  <span style={{ color: getColorAtPercent(maxPct) }}>{maxPct}%</span>
                                  {equipDiff && equipDiff.best !== 0 && (
                                    <span style={{ color: equipDiff.best > 0 ? positiveDiffColor : negativeDiffColor }}>
                                      {`${equipDiff.best > 0 ? '+' : ''}${equipDiff.best}%`}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </Tooltip>
                        </div>
                      </div>

                      <Progress.Root size='xs' style={{ lineHeight: 0 }}>
                        <Progress.Section value={avgPct} color={getColorAtPercent(avgPct)} />
                        <Progress.Section value={maxPct - avgPct} color={getColorAtPercent(maxPct)} />
                      </Progress.Root>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
})

RecentRelicCard.displayName = 'RecentRelicCard'

type EquipPotentialDiff = {
  average: number,
  best: number,
}

// Potential difference between a relic and the one a character currently has
// equipped in the same slot, when both are from the same set
function computeEquipPotentialDiff(
  relic: Relic,
  charId: CharacterId,
  score: PotentialResult,
): EquipPotentialDiff | null {
  const equippedRelic = getRelicById(getCharacterById(charId)?.equipped[relic.part])
  if (!equippedRelic || equippedRelic.set !== relic.set) {
    return null
  }

  const equippedScore = RelicScorer.scoreRelicPotential(equippedRelic, charId, false)
  return {
    average: Math.floor(score.averagePct) - Math.floor(equippedScore.averagePct),
    best: Math.floor(score.bestPct) - Math.floor(equippedScore.bestPct),
  }
}

// Modified slightly from the est tbp cards
const highRollColor = '#218cff'
const midRollColor = '#63a9ff'
const lowRollColor = '#9aa3ae'

// Potential diff colors for the best-for rows during relic recon
const positiveDiffColor = '#22c55e'
const negativeDiffColor = '#ef4444'

const colorScale = chroma.scale([lowRollColor, midRollColor, highRollColor])
  .domain([20, 50, 80])
  .mode('lab')

function getColorAtPercent(percent: number) {
  percent = Math.max(0, Math.min(80, percent))
  return colorScale(percent).hex()
}
