import {
  Flex,
  NumberInput,
  SegmentedControl,
  Select,
  Title as MantineTitle,
} from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import {
  IconCheck,
  IconX,
} from '@tabler/icons-react'
import i18next from 'i18next'
import { Assets } from 'lib/rendering/assets'
import {
  type AccountBannerPity,
  type AccountWarpSnapshot,
} from 'lib/tabs/tabWarp/warpAccountPity'
import { WarpIncomeOptions } from 'lib/tabs/tabWarp/warpCalculatorController'
import classes from 'lib/tabs/tabWarp/WarpCalculatorTab.module.css'
import {
  StarlightMultiplier,
  StarlightRefund,
  WarpIncomeType,
  type WarpRequest,
} from 'lib/tabs/tabWarp/warpCalculatorTypes'
import { PassIcon } from 'lib/tabs/tabWarp/WarpMilestoneTable'
import { VerticalDivider } from 'lib/ui/Dividers'
import { HeaderText } from 'lib/ui/HeaderText'
import { MultiSelectPills } from 'lib/ui/MultiSelectPills'
import {
  localeNumber,
  localeNumber_0,
  localeNumberComma,
} from 'lib/utils/i18nUtils'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

const HEADER_LABEL_GAP = 4

export function WarpSettingsPanel({ form, account }: { form: UseFormReturnType<WarpRequest>, account: AccountWarpSnapshot }) {
  const { t } = useTranslation('warpCalculatorTab', { keyPrefix: 'SectionTitles' })
  const { t: tPity } = useTranslation('warpCalculatorTab', { keyPrefix: 'PityCounter' })
  const { t: tCommon } = useTranslation('common')

  return (
    <Flex style={{ marginBottom: 30 }}>
      <Flex direction='column' flex={1}>
        <Title>
          <Flex justify='center' gap={10}>
            {t('Settings') /* Settings */}
          </Flex>
        </Title>

        <div className={classes.settingsGrid}>
          <ResourceNumberField label={t('Jades') /* Jades */} icon={Assets.getJade()} field='jades' accountValue={account.jades} form={form} />
          <ResourceNumberField label={t('Passes') /* Passes */} icon={Assets.getPass()} field='passes' accountValue={account.passes} form={form} />
          <ResourceNumberField
            label={t('Starlight') /* Starlight */}
            icon={Assets.getStarlight()}
            field='starlightCount'
            accountValue={account.starlightCount}
            form={form}
          />

          <Flex direction='column' gap={HEADER_LABEL_GAP}>
            <HeaderText>{t('StarlightRefund') /* Starlight refund */}</HeaderText>
            <Select
              leftSection={resourceIcon(Assets.getStarlight())}
              leftSectionWidth={34}
              leftSectionPointerEvents='none'
              styles={{ input: { paddingLeft: 42 } }}
              data={generateStarlightOptions()}
              comboboxProps={{ keepMounted: false, width: 'fit-content' }}
              value={form.getValues().starlight}
              onChange={(val) => {
                if (val != null) form.setFieldValue('starlight', val as StarlightRefund)
              }}
            />
          </Flex>

          <Flex direction='column' gap={HEADER_LABEL_GAP} style={{ overflow: 'hidden', gridColumn: 'span 2' }}>
            <HeaderText>{t('AdditionalResources') /* Additional resources */}</HeaderText>
            <MultiSelectPills
              placeholder={tCommon('None')}
              clearable
              size='xs'
              maxDisplayedValues={0}
              data={generateIncomeOptions()}
              dropdownWidth={500}
              value={form.getValues().income}
              onChange={(val) => form.setFieldValue('income', val)}
              renderOption={(option) => (
                <Flex align='center' gap={4}>
                  <span>{option.label}</span>
                  <PassIcon />
                </Flex>
              )}
            />
          </Flex>
        </div>
      </Flex>

      <VerticalDivider width={30} />

      <Flex direction='column' flex={1}>
        <Flex>
          <Title flex={1}>{t('Character') /* Character */}</Title>
          <Title flex={1}>{t('LightCone') /* Light Cone */}</Title>
        </Flex>

        <div className={classes.settingsGrid}>
          <PityField label={tPity('PityCounter') /* Pity counter */} field='pityCharacter' max={89} accountPity={account.character} form={form} />
          <PityField label={tPity('PityCounter') /* Pity counter */} field='pityLightCone' max={79} accountPity={account.lightCone} form={form} />
          <GuaranteedField
            label={tPity('Guaranteed') /* Guaranteed */}
            field='guaranteedCharacter'
            pityField='pityCharacter'
            accountPity={account.character}
            form={form}
          />
          <GuaranteedField
            label={tPity('Guaranteed') /* Guaranteed */}
            field='guaranteedLightCone'
            pityField='pityLightCone'
            accountPity={account.lightCone}
            form={form}
          />
        </div>
      </Flex>
    </Flex>
  )
}

function Title(props: { children: ReactNode, flex?: number }) {
  return (
    <MantineTitle order={5} style={{ margin: 0, marginBottom: 8, textAlign: 'center', flex: props.flex }}>
      {props.children}
    </MantineTitle>
  )
}

function resourceIcon(src: string) {
  return (
    <Flex align='center' justify='center' w='100%' h='60%' pl={2} style={{ borderRight: '1px solid var(--border-default)' }}>
      <img src={src} style={{ height: 24 }} />
    </Flex>
  )
}

/** Mantine's NumberInput reports a cleared box as "" rather than null. An empty box means "take the
 * account's value", so the form stores null — both the planner's account fallback and a saved plan
 * rely on null to mean account mode. These are whole-number counters, so a fractional value floors
 * to an integer (the fields also block decimals at the input, this is the backstop) */
function emptyToNull(value: number | string): number | null {
  if (value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.floor(parsed) : null
}

function ResourceNumberField(props: {
  label: string,
  icon: string,
  field: 'jades' | 'passes' | 'starlightCount',
  accountValue: number | null,
  form: UseFormReturnType<WarpRequest>,
}) {
  const { label, icon, field, accountValue, form } = props
  return (
    <Flex direction='column' gap={HEADER_LABEL_GAP}>
      <HeaderText>{label}</HeaderText>
      <NumberInput
        // An empty box falls back to the account's value — the placeholder shows what the plan
        // will start from until a number is typed over it
        placeholder={accountValue != null ? String(accountValue) : '0'}
        min={0}
        allowNegative={false}
        allowDecimal={false}
        style={{ width: '100%' }}
        hideControls
        leftSection={resourceIcon(icon)}
        leftSectionWidth={34}
        leftSectionPointerEvents='none'
        styles={{ input: { paddingLeft: 42 } }}
        {...form.getInputProps(field)}
        onChange={(value) => form.setFieldValue(field, emptyToNull(value))}
      />
    </Flex>
  )
}

function PityField(
  props: { label: string, field: 'pityCharacter' | 'pityLightCone', max: number, accountPity: AccountBannerPity | null, form: UseFormReturnType<WarpRequest> },
) {
  return (
    <Flex direction='column' gap={HEADER_LABEL_GAP}>
      <HeaderText>{props.label}</HeaderText>
      <NumberInput
        // An empty box falls back to the account's pity — the placeholder shows what the plan
        // will start from until a number is typed over it
        placeholder={props.accountPity != null ? String(props.accountPity.pity) : '0'}
        min={0}
        max={props.max}
        allowDecimal={false}
        style={{ width: '100%' }}
        hideControls
        {...props.form.getInputProps(props.field)}
        onChange={(value) => props.form.setFieldValue(props.field, emptyToNull(value))}
      />
    </Flex>
  )
}

function GuaranteedField(props: {
  label: string,
  field: 'guaranteedCharacter' | 'guaranteedLightCone',
  pityField: 'pityCharacter' | 'pityLightCone',
  accountPity: AccountBannerPity | null,
  form: UseFormReturnType<WarpRequest>,
}) {
  const { form, pityField, accountPity } = props
  // While the pity box is empty and the account is known, the account owns the banner's standing:
  // the control shows the account's guarantee, locked. A typed pity — or no account at all — hands
  // the control back to the user.
  const locked = form.getValues()[pityField] == null && accountPity != null
  const value = locked
    ? (accountPity?.guaranteed ?? false)
    : (form.getValues()[props.field] ?? false)

  return (
    <Flex direction='column' gap={HEADER_LABEL_GAP}>
      <HeaderText>{props.label}</HeaderText>
      <SegmentedControl
        fullWidth
        disabled={locked}
        data={[
          { label: <IconX size={18} />, value: 'false' },
          { label: <IconCheck size={18} />, value: 'true' },
        ]}
        value={String(value)}
        onChange={(val) => {
          if (!locked) form.setFieldValue(props.field, val === 'true')
        }}
      />
    </Flex>
  )
}

function generateIncomeOptions() {
  const t = i18next.getFixedT(null, 'warpCalculatorTab', 'IncomeOptions')
  const types = [WarpIncomeType.F2P, WarpIncomeType.EXPRESS, WarpIncomeType.BP_EXPRESS]

  return types.map((type) => ({
    group: t(`Type.${type}`),
    items: WarpIncomeOptions
      .filter((option) => option.type === type)
      .map((option) => {
        const totalPhases = Math.max(...WarpIncomeOptions.filter((o) => o.type === type && o.version === option.version).map((o) => o.phase))
        const labelPrefix = t('Label', {
          versionNumber: option.version,
          phaseNumber: option.phase,
          totalPhases: totalPhases,
          type: t(`Type.${option.type}`),
        })
        return {
          value: option.id,
          label: `${labelPrefix} +${localeNumberComma(option.passes)}`,
        }
      }),
  }))
}

function generateStarlightOptions() {
  const t = i18next.getFixedT(null, 'warpCalculatorTab', 'RefundLabels')
  return Object.values(StarlightRefund).map((refund) => ({
    value: refund,
    label: t(`${refund}_FULL`, { Percentage: refundLabel(refund, refund === StarlightRefund.REFUND_AVG) }),
  }))
}

function refundLabel(starlight: StarlightRefund, showDecimal: boolean = false) {
  const value = StarlightMultiplier[starlight] * 100
  return showDecimal ? localeNumber_0(value) : localeNumber(value)
}
