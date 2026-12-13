import { useLayoutEffect, useRef, useState } from "react"
import { createSpinnerMotion } from "./spinnerMotion"
import "../styles/savingSpinner.css"

// A sync flush can animate many rows and headers at once. Share the browser
// frame request, but keep each spinner's start time and exit independent.
const ticks = new Set<FrameRequestCallback>()
let frame: number | undefined

function paintSpinners(now: number) {
  frame = requestAnimationFrame(paintSpinners)
  for (const tick of ticks) tick(now)
}

function startTicking(tick: FrameRequestCallback) {
  ticks.add(tick)
  frame ??= requestAnimationFrame(paintSpinners)
}

function stopTicking(tick: FrameRequestCallback) {
  ticks.delete(tick)
  if (ticks.size === 0 && frame !== undefined) {
    cancelAnimationFrame(frame)
    frame = undefined
  }
}

interface Props {
  active: boolean
  size?: number
  outerRingWidth?: number
  exitOnMount?: boolean
  onVisibilityChange?: (visible: boolean) => void
}

export function SavingSpinner({ active, size = 12, outerRingWidth, exitOnMount = false, onVisibilityChange }: Props) {
  // Standalone spinners scale from a 12px view box. An outer ring hugs its host button.
  const center = outerRingWidth === undefined ? 6 : size / 2
  const radius = outerRingWidth === undefined ? 4.5 : center - outerRingWidth / 2
  const track = useRef<SVGCircleElement>(null)
  const arc = useRef<SVGCircleElement>(null)
  const motion = useRef<ReturnType<typeof createSpinnerMotion> | null>(null)
  const [present, setPresent] = useState(active || exitOnMount)
  const visible = active || present
  useLayoutEffect(() => { onVisibilityChange?.(visible) }, [visible, onVisibilityChange])

  useLayoutEffect(() => {
    if (!visible) {
      motion.current = null
      return
    }
    if (active) setPresent(true)
    const ring = track.current!, tip = arc.current!
    const circumference = 2 * Math.PI * radius
    function stroke(circle: SVGCircleElement, length: number) {
      circle.setAttribute("stroke-dasharray", `${length * circumference} ${circumference * 2}`)
      circle.setAttribute("stroke-width", String((outerRingWidth ?? 1.5) * Math.min(1, length / 0.035)))
    }
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const advance = motion.current ??= createSpinnerMotion(active)
    let last: ReturnType<typeof advance> | undefined
    let previous = performance.now()
    function tick(now: number) {
      const delta = Math.max(0, now - previous)
      previous = now
      const next = advance(delta, active)
      if (!active && next.erased === 1) {
        stopTicking(tick)
        setPresent(false)
        return
      }
      // During steady rotation only the arc's transform changes.
      if (next.ring !== last?.ring) stroke(ring, next.ring)
      if (next.erased !== last?.erased) ring.setAttribute("stroke-dashoffset", String(-next.erased * circumference))
      if (next.length !== last?.length) stroke(tip, next.length)
      if (next.opacity !== last?.opacity) tip.setAttribute("stroke-opacity", String(next.opacity))
      last = next
      tip.setAttribute("transform", `rotate(${(next.head - next.length) * 360 - 90} ${center} ${center})`)
    }
    function updateMotion() {
      stopTicking(tick)
      last = undefined
      if (!preference.matches) {
        previous = performance.now()
        startTicking(tick)
        tick(previous)
      } else if (!active) {
        setPresent(false)
      } else {
        stroke(ring, 1)
        ring.setAttribute("stroke-dashoffset", "0")
        stroke(tip, 0.25)
        tip.setAttribute("stroke-opacity", "1")
        tip.setAttribute("transform", `rotate(-90 ${center} ${center})`)
      }
    }
    updateMotion()
    preference.addEventListener("change", updateMotion)
    return () => {
      stopTicking(tick)
      preference.removeEventListener("change", updateMotion)
    }
  }, [active, visible, center, radius, outerRingWidth])

  if (!visible) return null
  return (
    <svg className="saving-spinner" data-active={active} aria-hidden="true" width={size} height={size} viewBox={`0 0 ${center * 2} ${center * 2}`} fill="none" strokeLinecap="round">
      <circle ref={track} cx={center} cy={center} r={radius} stroke="#ddd" transform={`rotate(-90 ${center} ${center})`} />
      <circle ref={arc} cx={center} cy={center} r={radius} stroke="#aaa" />
    </svg>
  )
}
