export const SPINNER_EXIT_MS = 750
const TURN_MS = 700
const RING_MS = 400
const ARC_START_MS = 300
const ARC_FULL_MS = 580
const TIP_LENGTH = 0.035
const ARC_LENGTH = 0.25
const clamp = (n: number) => Math.min(1, Math.max(0, n))
function ease(n: number) {
  const t = clamp(n)
  return t * t * (3 - 2 * t)
}

// All angles and lengths are clockwise turns from twelve o'clock.
export function createSpinnerMotion(active: boolean) {
  // A save acknowledged before pending was painted starts fully drawn.
  let elapsed = active ? 0 : ARC_FULL_MS
  let head = active ? 1 : 0.5
  let length = active ? TIP_LENGTH : ARC_LENGTH
  let erased = 0
  let exit: { start: number; head: number } | undefined
  let restore: { start: number; erased: number; length: number } | undefined

  return (delta: number, active: boolean, speed = 1) => {
    const previous = elapsed
    elapsed += delta
    const rate = speed / TURN_MS
    const opacity = ease((elapsed - ARC_START_MS) / 180)
    if (elapsed < RING_MS) {
      // Darken a short, fixed section of the moving tip. The cubic reaches
      // twelve o'clock at spin speed, without stopping to start a second stroke.
      const t = elapsed / RING_MS
      const ring = ease(t) + RING_MS * rate * t * t * (t - 1)
      return { ring, erased, head: ring, length, opacity }
    }

    if (previous < ARC_FULL_MS || active || restore) {
      // Rotate both ends together. Only the leading edge gets extra travel
      // as the arc grows, so its tail never slows down or backs up.
      const tail = head - length + Math.min(delta, elapsed - RING_MS) * rate
      if (previous < ARC_FULL_MS) {
        const growth = ease((elapsed - RING_MS) / (ARC_FULL_MS - RING_MS))
        length = TIP_LENGTH + (ARC_LENGTH - TIP_LENGTH) * growth
      }
      if (exit) {
        restore = { start: elapsed, erased, length }
        exit = undefined
      }
      if (restore) {
        const progress = ease((elapsed - restore.start) / 180)
        erased = restore.erased * (1 - progress)
        length = restore.length + (ARC_LENGTH - restore.length) * progress
        if (progress === 1) restore = undefined
      }
      head = tail + length
    } else {
      exit ??= { start: previous, head }
      const progress = clamp((elapsed - exit.start) / SPINNER_EXIT_MS)
      // The tail catches the tip at noon, then the grey stroke unwinds.
      const travel = Math.ceil(exit.head + 0.16) - exit.head
      head = exit.head + travel * clamp(progress / 0.44)
      length = ARC_LENGTH * (1 - ease((progress - 0.16) / 0.28))
      erased = ease((progress - 0.44) / 0.56)
    }
    return { ring: 1 - erased, erased, head, length, opacity }
  }
}
