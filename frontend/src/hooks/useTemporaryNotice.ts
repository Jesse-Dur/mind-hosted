import { useCallback, useLayoutEffect, useRef, useState } from "react"

const statusProps = { role: "status", "aria-live": "polite" } as const

export function useTemporaryNotice<T extends object>(
  notice: T | null,
  { durationMs, autoExitMs = 0, onDismiss }: {
    durationMs: number
    autoExitMs?: number
    onDismiss: (notice: T) => void
  },
) {
  const [exiting, setExiting] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  // A render with a new callback shouldn't extend the notice's lifetime.
  const onDismissRef = useRef(onDismiss)
  useLayoutEffect(() => { onDismissRef.current = onDismiss }, [onDismiss])

  const dismiss = useCallback(() => {
    if (notice) onDismissRef.current(notice)
  }, [notice])

  const startExit = useCallback((delayMs: number) => {
    window.clearTimeout(timer.current)
    setExiting(true)
    timer.current = window.setTimeout(dismiss, delayMs)
  }, [dismiss])

  // A replacement owns a fresh timer, even if it arrives during an exit.
  useLayoutEffect(() => {
    if (!notice) return
    setExiting(false)
    timer.current = window.setTimeout(() => {
      if (autoExitMs) startExit(autoExitMs)
      else dismiss()
    }, durationMs)
    return () => window.clearTimeout(timer.current)
  }, [notice, durationMs, autoExitMs, dismiss, startExit])

  return { statusProps, exiting, dismiss, startExit }
}
