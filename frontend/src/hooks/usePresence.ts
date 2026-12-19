import { useLayoutEffect, useState, useSyncExternalStore } from "react"

const QUERY = "(prefers-reduced-motion: reduce)"

function subscribe(listener: () => void) {
  const media = window.matchMedia(QUERY)
  media.addEventListener("change", listener)
  return () => media.removeEventListener("change", listener)
}

const skipSubscription = () => () => {}
const prefersReducedMotion = () => window.matchMedia(QUERY).matches
const noMotionPreference = () => false

export function usePresence(open: boolean, exitMs: number) {
  const [retained, setRetained] = useState(open)
  const present = open || retained
  const reducedMotion = useSyncExternalStore(
    present ? subscribe : skipSubscription,
    present ? prefersReducedMotion : noMotionPreference,
    noMotionPreference,
  )

  useLayoutEffect(() => {
    if (open || reducedMotion) {
      setRetained(open)
      return
    }
    if (!retained) return
    const timer = window.setTimeout(() => setRetained(false), exitMs)
    return () => window.clearTimeout(timer)
  }, [open, retained, reducedMotion, exitMs])

  return { present, exiting: present && !open, reducedMotion }
}
