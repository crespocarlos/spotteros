import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { EQUIPMENT_LIST, EQUIPMENT_PRESETS } from '../../constants/equipment'
import * as onboarding from '../../i18n/en/onboarding'
import { Button } from '../../ui/Button'
import { Chip } from '../../ui/Chip'
import { Collapsible, chevronClass, collapsibleTrigger } from '../../ui/Collapsible'
import { FormSection } from '../../ui/FormSection'
import { Icon } from '../../ui/Icon'
import { FieldError, invalidProps } from './FieldError'
import type { StepProps } from './model'

type ItemState = 'none' | 'own' | 'avoid'

// Tap order: not owned, owned, avoid, and round again.
const NEXT: Record<ItemState, ItemState> = { none: 'own', own: 'avoid', avoid: 'none' }
const STATE_WORDS: Record<ItemState, string> = onboarding.equipmentStates

// What each state looks like: shape and icon differ, not only colour.
const LOOK: Record<ItemState, string> = {
  none: 'border-border text-text-muted',
  own: 'border-accent bg-accent/20 text-accent-hover',
  avoid: 'border-dashed border-danger bg-danger/10 text-danger-soft line-through',
}

const ItemChip = ({
  label,
  state,
  onClick,
  decorative = false,
}: {
  label: string
  state: ItemState
  onClick?: () => void
  decorative?: boolean
}): JSX.Element => {
  const content = (
    <>
      {state === 'own' && <Icon name="check" size={16} />}
      {state === 'avoid' && <Icon name="slash" size={16} />}
      <span>{label}</span>
    </>
  )
  const cls = `inline-flex min-h-11 items-center gap-2 rounded-pill border px-4 text-sm transition-colors duration-(--duration-fast) ease-out ${LOOK[state]}`
  if (decorative) return <span class={cls.replace('min-h-11', 'min-h-7 px-3')}>{content}</span>
  return (
    <button
      type="button"
      aria-label={onboarding.equipmentChip(label, STATE_WORDS[state], STATE_WORDS[NEXT[state]])}
      onClick={onClick}
      class={cls}
    >
      {content}
    </button>
  )
}

const sameSet = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((k) => b.includes(k))

/** The equipment list by category, in the order the catalogue has them. */
const EQUIPMENT_GROUPS: [string, typeof EQUIPMENT_LIST][] = (() => {
  const groups = new Map<string, typeof EQUIPMENT_LIST>()
  for (const item of EQUIPMENT_LIST)
    groups.set(item.category, [...(groups.get(item.category) ?? []), item])
  return [...groups]
})()

const counts = (keys: string[], owned: string[], avoided: string[]) => {
  const own = keys.filter((k) => owned.includes(k))
  const avoid = own.filter((k) => avoided.includes(k)).length
  return { have: own.length - avoid, avoid }
}
const countText = ({ have, avoid }: { have: number; avoid: number }): string =>
  onboarding.equipmentCount(have, avoid)

/**
 * One list for what you own and what you never want to use: each item cycles not owned, owned,
 * avoid. The data stays two lists: `equipment` (owned, avoided ones included) and
 * `avoidEquipment` (the owned items marked avoid).
 */
export const EquipmentStep = ({ values, errors, update, setEquipment }: StepProps): JSX.Element => {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [announcement, setAnnouncement] = useState('')
  const owned = values.equipment
  const avoided = values.avoidEquipment
  const stateOf = (key: string): ItemState =>
    avoided.includes(key) ? 'avoid' : owned.includes(key) ? 'own' : 'none'

  const setState = (key: string, label: string, state: ItemState): void => {
    update(
      {
        equipment:
          state === 'none' ? owned.filter((k) => k !== key) : [...new Set([...owned, key])],
        avoidEquipment:
          state === 'avoid' ? [...new Set([...avoided, key])] : avoided.filter((k) => k !== key),
      },
      'equipment',
    )
    setAnnouncement(onboarding.equipmentAnnounce(label, STATE_WORDS[state]))
  }
  const setCategory = (keys: string[], all: boolean): void =>
    update(
      {
        equipment: all ? [...new Set([...owned, ...keys])] : owned.filter((k) => !keys.includes(k)),
        avoidEquipment: all ? avoided : avoided.filter((k) => !keys.includes(k)),
      },
      'equipment',
    )
  const allKeys = EQUIPMENT_LIST.map((item) => item.key)
  const allSelected = owned.length === allKeys.length

  return (
    <FormSection
      title={onboarding.equipmentTitle}
      required
      sectionProps={{ ...invalidProps('equipment', errors.equipment), tabIndex: -1 }}
      action={
        <Button variant="ghost" onClick={() => setEquipment(allSelected ? [] : allKeys)}>
          {allSelected ? onboarding.clearAll : onboarding.selectAll}
        </Button>
      }
    >
      <div class="flex flex-col gap-label-gap">
        <p class="text-sm text-text-secondary">{onboarding.equipmentHowTo}</p>
        <div class="flex flex-wrap items-center gap-2" aria-hidden="true">
          <ItemChip label={onboarding.notOwned} state="none" decorative />
          <ItemChip label={onboarding.haveIt} state="own" decorative />
          <ItemChip label={onboarding.neverUse} state="avoid" decorative />
        </div>
      </div>
      <div class="flex flex-col gap-label-gap">
        <p class="text-xs font-medium uppercase tracking-wide text-text-muted">
          {onboarding.quickStart}
        </p>
        <div class="flex flex-wrap gap-2">
          {EQUIPMENT_PRESETS.map((preset) => (
            <Chip
              key={preset.key}
              selected={sameSet(owned, preset.keys)}
              onClick={() => setEquipment(preset.keys)}
            >
              {onboarding.presets[preset.key]}
            </Chip>
          ))}
        </div>
        <p class="text-caption text-text-muted">{onboarding.presetHint}</p>
      </div>
      <p class="text-sm text-text-secondary" data-equipment-total>
        {onboarding.equipmentTotal(countText(counts(allKeys, owned, avoided)), allKeys.length)}
      </p>
      <span role="status" class="sr-only">
        {announcement}
      </span>
      <div class="flex flex-col gap-2">
        {EQUIPMENT_GROUPS.map(([category, items]) => {
          const id = `equipment-${category.replace(/\W+/g, '-').toLowerCase()}`
          const isOpen = open[category] === true
          const keys = items.map((item) => item.key)
          const allIn = keys.every((k) => owned.includes(k))
          return (
            <div key={category} class="rounded-control border border-border px-3">
              <button
                type="button"
                {...collapsibleTrigger(isOpen, id)}
                onClick={() => setOpen((prev) => ({ ...prev, [category]: !isOpen }))}
                class="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm text-text-primary"
              >
                <span class="truncate">{category}</span>
                <span class="flex shrink-0 items-center gap-2 text-text-muted">
                  <span class="whitespace-nowrap text-caption">
                    {countText(counts(keys, owned, avoided))}
                  </span>
                  <Icon name="chevron" size={16} class={chevronClass(isOpen)} />
                </span>
              </button>
              <Collapsible open={isOpen} id={id}>
                <div class="flex flex-col gap-2 pb-3 pt-1">
                  <div class="flex justify-end">
                    <Button variant="ghost" onClick={() => setCategory(keys, !allIn)}>
                      {allIn ? onboarding.categoryNone : onboarding.categoryAll}
                    </Button>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    {items.map((item) => (
                      <ItemChip
                        key={item.key}
                        label={item.label}
                        state={stateOf(item.key)}
                        onClick={() => setState(item.key, item.label, NEXT[stateOf(item.key)])}
                      />
                    ))}
                  </div>
                </div>
              </Collapsible>
            </div>
          )
        })}
      </div>
      <FieldError id="equipment" message={errors.equipment} />
      <FieldError id="avoidEquipment" message={errors.avoidEquipment} />
    </FormSection>
  )
}
