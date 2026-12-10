import type { ComponentChildren, JSX } from 'preact'
import { BottomSheet } from '../components/BottomSheet'

interface SheetProps {
  isOpen: boolean
  onClose: () => void
  /** Replaces the standard panel classes (padded, clearing the home indicator). */
  panelClass?: string | undefined
  /** Changes when other content takes the open sheet's place: the panel scrolls back to its top. */
  contentKey?: unknown
  children: ComponentChildren
}

/** The bottom sheet with the app's standard padding and safe-area classes. */
export const Sheet = ({
  isOpen,
  onClose,
  panelClass,
  contentKey,
  children,
}: SheetProps): JSX.Element => (
  <BottomSheet
    isOpen={isOpen}
    onClose={onClose}
    contentKey={contentKey}
    {...(panelClass ? { panelClass } : {})}
  >
    {children}
  </BottomSheet>
)
