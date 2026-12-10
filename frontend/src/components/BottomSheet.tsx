import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { useSwipeDismiss } from '../hooks/useSwipeDismiss'
import { logger } from '../logger'
import { onPopped, pushEntry, releaseEntry } from '../nav'
import { SHEET_TITLE_ID } from '../sheets'

interface BottomSheetProps {
  isOpen: boolean
  onClose: () => void
  children: ComponentChildren
  panelClass?: string
  /** Changes when other content takes the open sheet's place: the panel scrolls back to its top. */
  contentKey?: unknown
}

export const BottomSheet = ({
  isOpen,
  onClose,
  children,
  panelClass,
  contentKey,
}: BottomSheetProps): JSX.Element => {
  const dialogRef = useRef<HTMLDialogElement>(null)
  // The history entry this sheet owns while it is open (see nav.ts), and the subscription that
  // tells it Back removed that entry.
  const entryRef = useRef<number | null>(null)
  const unsubscribeRef = useRef<(() => void) | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen
  // Set while this component closes the dialog itself, so its `close` event is not taken for the
  // browser's (the event comes at once in some engines and in a later task in others).
  const ownCloseRef = useRef(false)

  const closeDialog = (): void => {
    const dialog = dialogRef.current
    if (!dialog?.open) return
    ownCloseRef.current = true
    dialog.close()
  }

  // The browser can close a modal dialog by itself: Android's back gesture and other close requests
  // close it with no history step. The sheet must close with it; otherwise the state still says
  // "open", the next sheet only swaps the content of a closed dialog and nothing shows again.
  const onDialogClose = (): void => {
    if (ownCloseRef.current) {
      ownCloseRef.current = false
      return
    }
    if (isOpenRef.current && !dialogRef.current?.open) {
      // Seen on Android's back gesture; logged so a sheet that stops opening again leaves a trace.
      logger.warn('sheet', 'the browser closed the open sheet')
      onCloseRef.current()
    }
  }

  const releaseOwnEntry = (): void => {
    unsubscribeRef.current?.()
    unsubscribeRef.current = null
    if (entryRef.current === null) return
    releaseEntry(entryRef.current)
    entryRef.current = null
  }

  // Button, backdrop, Escape and a drag down all end here: the dialog closes (its exit transition
  // is CSS, so the state changes at once) and the isOpen effect pops the entry.
  const handleClose = (): void => {
    closeDialog()
    onClose()
  }

  const { panelRef, resetPanel, handlers } = useSwipeDismiss({
    onDismiss: handleClose,
    enabled: isOpen,
  })

  useEffect(() => {
    if (isOpen) {
      resetPanel()
      // A close of ours whose event never came must not swallow the browser's next close.
      ownCloseRef.current = false
      dialogRef.current?.showModal()
      // `showModal` focuses the first control inside, and WebKit scrolls the panel down to it (a
      // How to's first alternative). The panel takes the focus instead, without scrolling.
      panelRef.current?.focus({ preventScroll: true })
      if (entryRef.current === null) {
        const token = pushEntry({ modal: true })
        entryRef.current = token
        // Back removed the entry (nav.ts has already updated its stack): the sheet closes.
        unsubscribeRef.current = onPopped(token, () => {
          entryRef.current = null
          unsubscribeRef.current = null
          onCloseRef.current()
        })
      }
    } else {
      closeDialog()
      releaseOwnEntry()
    }
  }, [isOpen])

  // A sheet opens at the top of its panel. The panel is one element for every sheet and WebKit
  // keeps its scroll while the dialog is closed: without this the title is out of sight and the
  // drag handle is refused (a drag never starts in a region scrolled away from its top). After the
  // effect above, so it runs after `showModal`.
  useEffect(() => {
    if (isOpen && panelRef.current) panelRef.current.scrollTop = 0
  }, [isOpen, contentKey])

  // A sheet that unmounts while open still gives its entry back.
  useEffect(() => releaseOwnEntry, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={SHEET_TITLE_ID}
      class="sheet-dialog fixed inset-0 z-50 m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-0"
      onClose={onDialogClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') handleClose()
      }}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop — wraps interactive children; role="button" is not valid here */}
      <div
        class="flex h-full w-full items-end justify-center"
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleClose()
        }}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && e.key === 'Enter') handleClose()
        }}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          class={`sheet-panel w-full rounded-t-card bg-surface outline-none lg:max-w-lg ${panelClass ?? 'sheet-pad px-6 pt-4'}`}
          {...handlers}
        >
          {/* The drag handle: the only part of the panel with touch-action: none. */}
          <div class="-mt-3 mb-1 flex h-8 touch-none items-center justify-center">
            <div class="h-1 w-10 rounded-pill bg-border" />
          </div>
          {children}
        </div>
      </div>
    </dialog>
  )
}
