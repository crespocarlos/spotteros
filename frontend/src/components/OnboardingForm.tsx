import { useEffect, useRef, useState } from 'preact/hooks'
import { type DataFailure, data } from '../data'
import { draftKey, useDraft } from '../hooks/useDraft'
import { usePageEntry } from '../hooks/usePageEntry'
import { useStepEntries } from '../hooks/useStepEntries'
import * as app from '../i18n/en/app'
import * as onboarding from '../i18n/en/onboarding'
import { formatList, LANGUAGE, languageName } from '../i18n/format'
import type { Profile } from '../types'
import { Button } from '../ui/Button'
import { PageHeader } from '../ui/PageHeader'
import { StickyActions } from '../ui/StickyActions'
import { AboutStep } from './onboarding/AboutStep'
import { EquipmentStep } from './onboarding/EquipmentStep'
import { HealthStep } from './onboarding/HealthStep'
import {
  EMPTY,
  ERROR_KEY,
  FIELD_LABELS,
  FIELD_ORDER,
  type FieldErrors,
  fromProfile,
  isDraftOf,
  normalised,
  STEPS,
  type StepProps,
  stepOf,
  validateField,
  validateFields,
} from './onboarding/model'
import { ScheduleStep } from './onboarding/ScheduleStep'
import { StepProgress } from './onboarding/StepProgress'
import { type FieldKey, type FormState, SERVER_FIELD_TO_KEY, toProfile } from './profileForm.ts'

interface OnboardingFormProps {
  /** Handles a sign-in or enrollment problem (a screen of its own); returns true when it did. */
  onFailure: (failure: DataFailure) => boolean
  onComplete: () => void
  onCancel?: () => void
  /** Where Back goes, in words, when `onCancel` is set ("workouts"). */
  backTo?: string
  resubmit?: boolean
  /** The Preferences page: one page with every section and no stepper, saved as an update. */
  updateOnly?: boolean
  initialProfile?: Profile | null | undefined
  /** Whose draft this is; without it nothing is stored. */
  userId?: string | undefined
}

const STEP_VIEWS = [AboutStep, ScheduleStep, EquipmentStep, HealthStep]
const LAST = STEPS.length - 1

/**
 * The profile form. During onboarding (and when a person edits their answers while they wait) it
 * is four steps with a progress bar and a draft kept on the device until the save succeeds; the
 * Preferences page shows the same four step components on one page, without the stepper.
 */
export function OnboardingForm({
  onFailure,
  onComplete,
  onCancel,
  backTo = app.placeWorkouts,
  resubmit = false,
  updateOnly = false,
  initialProfile = null,
  userId,
}: OnboardingFormProps) {
  const paged = !updateOnly
  const draft = useDraft(paged && userId ? draftKey(userId) : null, isDraftOf(userId ?? ''))
  const [values, setValues] = useState<FormState>(
    () => draft.initial?.values ?? (initialProfile ? fromProfile(initialProfile) : EMPTY),
  )
  const [step, setStep] = useState(() => draft.initial?.step ?? 0)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const pendingFocus = useRef<FieldKey | null>(null)
  const stepRef = useRef<HTMLDivElement>(null)
  const changed = useRef(false)

  // The preferences page is a full page: Back and the system Back do the same thing.
  const goBack = usePageEntry(onCancel !== undefined, onCancel ?? (() => {}))

  // A resubmit with nothing to prefill means the previous answers could not be loaded.
  const prefLoadError = resubmit && initialProfile === null

  // Keep the draft current (not on the first render: nothing has changed yet).
  useEffect(() => {
    if (!changed.current || !userId) return
    draft.save({ v: 1, userId, step, values })
  }, [values, step])

  // After a render that asked for it: the first field to fix gets the focus and is scrolled to.
  useEffect(() => {
    const key = pendingFocus.current
    if (!key) return
    pendingFocus.current = null
    const el = document.getElementById(`field-${key}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    // The equipment error lands on the first chip (a preset) so the fix is one tap away.
    const target =
      key === 'equipment' ? el?.querySelector<HTMLElement>('button[aria-pressed]') : null
    ;(target ?? el)?.focus()
  })

  const clearError = (key: FieldKey) =>
    setErrors((prev) => {
      if (!(key in prev)) return prev
      const { [key]: _gone, ...rest } = prev
      return rest
    })

  const update: StepProps['update'] = (changes, errorKey) => {
    changed.current = true
    setValues((prev) => ({ ...prev, ...changes }))
    clearError(errorKey)
  }
  const set: StepProps['set'] = (key, value) =>
    update({ [key]: value } as Pick<FormState, typeof key>, ERROR_KEY[key])

  // The "rather avoid" list can only hold equipment that is selected.
  const setEquipment = (equipment: string[]) =>
    update(
      { equipment, avoidEquipment: values.avoidEquipment.filter((k) => equipment.includes(k)) },
      'equipment',
    )

  // Validate one field when it loses focus. It only adds an error: one that is already shown
  // (the server's, say) goes away when the answer changes, not when focus moves on.
  const blur = (key: FieldKey) => {
    const message = validateField(key, values)
    if (message) setErrors((prev) => (prev[key] ? prev : { ...prev, [key]: message }))
  }

  const showErrors = (found: FieldErrors, keys: FieldKey[]): boolean => {
    const first = FIELD_ORDER.find((key) => keys.includes(key) && found[key])
    setErrors((prev) => ({
      ...Object.fromEntries(Object.entries(prev).filter(([k]) => !keys.includes(k as FieldKey))),
      ...found,
    }))
    setErrorMessage(null)
    if (!first) return false
    pendingFocus.current = first
    if (paged) setStep(stepOf(first))
    return true
  }

  const goTo = (next: number) => {
    changed.current = true
    setStep(next)
    setErrorMessage(null)
    // The new step takes the focus, so a screen reader starts at its title.
    setTimeout(() => {
      stepRef.current?.focus()
      window.scrollTo?.(0, 0)
    }, 0)
  }

  // Every step after the first has an entry too: the system Back goes one step back, answers kept.
  useStepEntries(paged, step, (previous) => goTo(previous))

  const doSubmit = async (profile: ReturnType<typeof toProfile>) => {
    setIsSubmitting(true)
    setErrorMessage(null)
    const mode = updateOnly ? 'update' : resubmit ? 'resubmit' : 'submit'
    try {
      const res = await data.saveProfile(mode, profile)
      if (!res.ok) {
        const failure = res.error
        if (onFailure(failure)) return
        if (failure.kind === 'invalid_profile' && failure.fields) {
          const fieldErrors: FieldErrors = {}
          for (const [field, message] of Object.entries(failure.fields)) {
            const key = SERVER_FIELD_TO_KEY[field]
            if (key) fieldErrors[key] = message
          }
          if (Object.keys(fieldErrors).length > 0) {
            showErrors(fieldErrors, FIELD_ORDER)
          } else {
            // Nothing maps to a field on the page, so show what the server said.
            setErrorMessage(Object.values(failure.fields)[0] ?? onboarding.needsLook)
          }
        } else if (failure.kind === 'offline') {
          setErrorMessage(onboarding.saveOffline)
        } else {
          setErrorMessage(onboarding.saveFailed)
        }
        return
      }
      draft.clear()
      onComplete()
    } finally {
      setIsSubmitting(false)
    }
  }

  const next = () => {
    const keys = STEPS[step]?.fields ?? []
    if (!showErrors(validateFields(keys, values), keys)) goTo(step + 1)
  }

  const handleSubmit = (e: Event) => {
    e.preventDefault()
    if (paged && step < LAST) return next()
    if (showErrors(validateFields(FIELD_ORDER, values), FIELD_ORDER)) return
    void doSubmit(toProfile(values))
  }

  // A saved profile to compare with: until a field differs there is nothing to update.
  const dirty = !initialProfile || normalised(values) !== normalised(fromProfile(initialProfile))
  const noChanges = updateOnly && !dirty

  // Only what is on the page: the fields of the step on show (all of them on the one-page form).
  const visible = paged ? (STEPS[step]?.fields ?? []) : FIELD_ORDER
  const invalidKeys = visible.filter((key) => errors[key])
  const summary =
    invalidKeys.length > 0
      ? onboarding.pleaseFix(formatList(invalidKeys.map((key) => FIELD_LABELS[key])))
      : null

  const StepView = STEP_VIEWS[step] ?? AboutStep
  const stepProps: StepProps = { values, errors, set, update, setEquipment, blur }
  const title = updateOnly
    ? onboarding.titleUpdate
    : resubmit
      ? onboarding.titleResubmit
      : onboarding.titleFirst
  // Before the first block, the form says which language the coach writes it in (one per deployment).
  const description = updateOnly
    ? onboarding.descriptionUpdate
    : `${resubmit ? onboarding.descriptionUpdate : onboarding.descriptionFirst} ${onboarding.programLanguage(languageName(LANGUAGE))}`
  const submitLabel = isSubmitting
    ? onboarding.saving
    : noChanges
      ? onboarding.noChanges
      : updateOnly
        ? onboarding.updatePreferences
        : resubmit
          ? onboarding.saveChanges
          : onboarding.saveAndContinue

  return (
    <div class="app-shell min-h-screen bg-app-bg text-text-primary">
      <div class="mx-auto flex max-w-lg flex-col px-5 pt-8">
        {onCancel ? (
          <PageHeader title={title} description={description} backTo={backTo} onBack={goBack} />
        ) : (
          <header class="pb-4">
            <h1 class="text-xl font-bold">{title}</h1>
            <p class="mt-hint-gap text-sm text-text-secondary">{description}</p>
          </header>
        )}
        {paged && <StepProgress step={step} />}

        {prefLoadError && (
          <div class="mb-field-gap rounded-control bg-warning/20 px-4 py-3 text-sm text-warning-soft">
            {onboarding.prefLoadError}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate class="flex flex-col gap-section-gap pb-6">
          {paged ? (
            <section
              ref={stepRef}
              tabIndex={-1}
              aria-label={STEPS[step]?.title}
              class="flex flex-col gap-section-gap outline-none"
            >
              <StepView {...stepProps} />
            </section>
          ) : (
            STEP_VIEWS.map((View, i) => <View key={STEPS[i]?.id} {...stepProps} />)
          )}

          <StickyActions message={summary ?? errorMessage}>
            {paged && (step > 0 || onCancel) && (
              <Button variant="secondary" onClick={() => (step > 0 ? goTo(step - 1) : goBack())}>
                {app.back}
              </Button>
            )}
            {/* Two keys, two elements: with one element reused, the tap on Next on the last-but-one step turns the
                same button into the submit button before the click's default action, and the form is sent
                without the last step ever being shown. */}
            {paged && step < LAST ? (
              <Button key="next" full onClick={next}>
                {onboarding.next}
              </Button>
            ) : (
              <Button
                key="save"
                type="submit"
                size="lg"
                full
                loading={isSubmitting}
                disabled={noChanges}
              >
                {submitLabel}
              </Button>
            )}
          </StickyActions>
        </form>
      </div>
    </div>
  )
}
