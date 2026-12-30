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

/** One account the archiver holds, as its account list says of it */
type ArchiverAccount = {
  uid: number,
  /** The account's nickname, null until a login or an export has said one */
  nickname: string | null,
}

/** Reads the accounts the archiver holds. The list names each account, so no account's profile
 * is asked for separately; the nickname is a nicety, so an entry that says none stands as its
 * uid alone */
async function fetchAccounts(baseUrl: string): Promise<ArchiverAccount[]> {
  const response = await fetch(`${baseUrl}/accounts`)
  if (!response.ok) throw new Error(`the archiver answered ${response.status}`)
  const body: unknown = await response.json()
  if (!Array.isArray(body)) return []

  const accounts: ArchiverAccount[] = []
  for (const entry of body) {
    if (entry == null || typeof entry !== 'object') continue
    const record = entry as { uid?: unknown, nickname?: unknown }
    const uid = record.uid
    if (typeof uid !== 'number' || !Number.isFinite(uid)) continue
    if (accounts.some((account) => account.uid === uid)) continue
    const nickname = typeof record.nickname === 'string' && record.nickname !== '' ? record.nickname : null
    accounts.push({ uid, nickname })
  }
  return accounts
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
      <div>{t(($) => $.Import.LiveImport.AdvancedSettings.Account)}</div>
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
