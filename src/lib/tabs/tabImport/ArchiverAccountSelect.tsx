import {
  Flex,
  Select,
} from '@mantine/core'
import { useScannerState } from 'lib/tabs/tabImport/ScannerWebsocketClient'
import { httpBaseUrl } from 'lib/tabs/tabWarpHistory/useWarpHistorySync'
import {
  useEffect,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'

/** One account the archiver holds, as its account list and the account's own summary say of it */
type ArchiverAccount = {
  uid: number,
  /** The account's nickname from its last saved export; null until one has been seen */
  nickname: string | null,
}

/** The uid an account-list entry carries, or null when the entry says nothing readable */
function uidOf(entry: unknown): number | null {
  if (entry == null || typeof entry !== 'object') return null
  const uid = (entry as { uid?: unknown }).uid
  return typeof uid === 'number' && Number.isFinite(uid) ? uid : null
}

/** Reads the accounts the archiver holds, each with its nickname. The nickname is a nicety, so
 * an account whose summary can't be read stands as its uid alone */
async function fetchAccounts(baseUrl: string): Promise<ArchiverAccount[]> {
  const response = await fetch(`${baseUrl}/accounts`)
  if (!response.ok) throw new Error(`the archiver answered ${response.status}`)
  const body: unknown = await response.json()
  if (!Array.isArray(body)) return []

  const uids: number[] = []
  for (const entry of body) {
    const uid = uidOf(entry)
    if (uid != null && !uids.includes(uid)) uids.push(uid)
  }

  return Promise.all(uids.map(async (uid) => {
    let nickname: string | null = null
    try {
      const detail = await fetch(`${baseUrl}/accounts/${uid}`)
      if (detail.ok) {
        const record: unknown = await detail.json()
        const named = record != null && typeof record === 'object' ? (record as { nickname?: unknown }).nickname : null
        if (typeof named === 'string' && named !== '') nickname = named
      }
    } catch {
      // The summary is a nicety; the uid stands without it
    }
    return { uid, nickname } satisfies ArchiverAccount
  }))
}

/** The account the optimizer loads from the archiver, picked from the ones it holds. It lives
 * among the Advanced Settings: most people have one account and never touch it. With nothing
 * picked — or a pick the archiver doesn't hold anymore — its first account is the default, the
 * way its list orders them */
export function ArchiverAccountSelect() {
  const { t } = useTranslation('importSaveTab')
  const websocketUrl = useScannerState((s) => s.websocketUrl)
  const selectedUid = useScannerState((s) => s.selectedUid)
  const setSelectedUid = useScannerState((s) => s.setSelectedUid)
  const baseUrl = httpBaseUrl(websocketUrl)

  const [accounts, setAccounts] = useState<ArchiverAccount[]>([])

  // The list behind the websocket's, read afresh whenever the address changes — the panel
  // mounts this with the picker, so opening Advanced Settings is itself the refresh
  useEffect(() => {
    if (baseUrl == null) return
    let cancelled = false
    void (async () => {
      try {
        const fetched = await fetchAccounts(baseUrl)
        if (!cancelled) setAccounts(fetched)
      } catch {
        if (!cancelled) setAccounts([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseUrl])

  // Settle the pick on an account the archiver holds, and keep it settled
  useEffect(() => {
    if (accounts.length === 0) return
    if (selectedUid != null && accounts.some((account) => account.uid === selectedUid)) return
    setSelectedUid(accounts[0].uid)
  }, [accounts, selectedUid, setSelectedUid])

  if (accounts.length === 0) return null

  const picked = selectedUid != null && accounts.some((account) => account.uid === selectedUid)
    ? selectedUid
    : accounts[0].uid

  return (
    <Flex direction='column'>
      <div>{t('Import.LiveImport.AdvancedSettings.Account')}</div>
      <Select
        data={accounts.map((account) => ({
          value: String(account.uid),
          label: account.nickname != null ? `${account.nickname} (${account.uid})` : String(account.uid),
        }))}
        value={String(picked)}
        onChange={(value) => {
          if (value != null) setSelectedUid(Number(value))
        }}
      />
    </Flex>
  )
}
