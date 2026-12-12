import { useLayoutEffect, useState } from "react"
import { flushSync } from "react-dom"
import { SavingSpinner } from "../src/components/SavingSpinner"
import { SPINNER_EXIT_MS } from "../src/components/spinnerMotion"
import { MicButton } from "../src/components/MicButton"

export function SpinnerMotionFixture() {
  const [exiting, setExiting] = useState(false)
  const [run, setRun] = useState(0)
  useLayoutEffect(() => {
    window.runSpinnerMotionChecks = async () => {
      flushSync(() => setRun((value) => value + 1))
      try {
        return await runSpinnerMotionChecks(() => flushSync(() => setExiting(true)))
      } finally {
        flushSync(() => setExiting(false))
      }
    }
  }, [])
  return <main key={run} style={{ padding: 24, display: "flex", flexDirection: "column", gap: 12 }}>
    {[false, true].flatMap((stop) => [7, 12, 22, 33].map((size) => <div key={`${stop}:${size}`} style={{ display: "flex", alignItems: "center", gap: 20 }}>
      <span style={{ width: 160 }}>{size}px · {stop ? "unwinding" : "pending"}</span>
      <div data-spinner-motion={`${size}:${stop}`} style={{ width: 52, height: 52, display: "grid", placeItems: "center", background: "#fafafa", border: "1px solid #ddd" }}><SavingSpinner size={size} active={!exiting || !stop} /></div>
    </div>))}
    <div data-spinner-motion="scaled" style={{ transform: "scale(.73)", transformOrigin: "top left", width: 52, height: 52, display: "grid", placeItems: "center" }}><SavingSpinner active size={33} /></div>
    <div data-spinner-motion="microphone"><MicButton micState={exiting ? "idle" : "transcribing"} onMicClick={() => {}} /></div>
  </main>
}

export async function runSpinnerMotionChecks(stop: () => void) {
  const results: { test: string; passed: boolean }[] = []
  const check = (test: string, passed: boolean) => results.push({ test, passed })
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02
  const samples = [...document.querySelectorAll<HTMLElement>("[data-spinner-motion]")].map((sample) => {
    const svg = sample.querySelector<SVGSVGElement>(".saving-spinner")!
    const [track, arc] = svg.querySelectorAll("circle")
    const name = sample.dataset.spinnerMotion!
    const mic = name === "microphone"
    return { name, svg, track, arc, center: mic ? 14 : 6, radius: mic ? 13 : 4.5, before: svg.getBoundingClientRect(),
      trackMatrix: track.getScreenCTM()!, angles: new Set<number>(), fixed: true, centred: true, stationary: true,
      overlap: false, shrinking: false, unwinding: false }
  })
  const micIcon = document.querySelector<SVGSVGElement>('[data-spinner-motion="microphone"] button > svg')!
  let micClear = true
  const start = performance.now()
  let exitStart = 0
  while (!exitStart || performance.now() - exitStart < SPINNER_EXIT_MS + 100) {
    await new Promise(requestAnimationFrame)
    if (!exitStart && performance.now() - start > 1350) {
      exitStart = performance.now()
      stop()
    }
    for (const sample of samples) {
      const { svg, track, arc, before, trackMatrix, center, radius } = sample
      if (!svg.isConnected) continue
      const rect = svg.getBoundingClientRect()
      sample.fixed &&= (["x", "y", "width", "height"] as const).every((key) => near(rect[key], before[key]))
      const matrix = track.getScreenCTM()!
      sample.stationary &&= (["a", "b", "c", "d", "e", "f"] as const).every((key) => near(matrix[key], trackMatrix[key]))
      const rotation = arc.getScreenCTM()!
      const centre = new DOMPoint(center, center).matrixTransform(rotation)
      const edge = new DOMPoint(center + radius, center).matrixTransform(rotation)
      sample.centred &&= near(centre.x, rect.x + rect.width / 2) && near(centre.y, rect.y + rect.height / 2)
        && near(Math.hypot(edge.x - centre.x, edge.y - centre.y), rect.width * radius / (2 * center))
      if (sample.name === "microphone") {
        const icon = micIcon.querySelector("svg")!.getBoundingClientRect()
        const dx = Math.max(centre.x - icon.left, icon.right - centre.x)
        const dy = Math.max(centre.y - icon.top, icon.bottom - centre.y)
        micClear &&= micIcon.isConnected && getComputedStyle(micIcon).opacity === "1" && near(rect.width, 28)
          && Math.hypot(dx, dy) < radius - Number(track.getAttribute("stroke-width")) / 2
      }
      const ring = parseFloat(track.getAttribute("stroke-dasharray")!) / (2 * radius * Math.PI)
      const length = parseFloat(arc.getAttribute("stroke-dasharray")!) / (2 * radius * Math.PI)
      if (!exitStart) {
        sample.overlap ||= ring < 1 && length > 0 && Number(arc.getAttribute("stroke-opacity")) > 0
        if (length === 0.25) sample.angles.add(Math.floor((Math.atan2(rotation.b, rotation.a) + Math.PI) * 4 / Math.PI) % 8)
      } else {
        sample.shrinking ||= ring === 1 && length > 0 && length < 0.25
        sample.unwinding ||= length === 0 && ring > 0 && ring < 1
      }
    }
  }
  for (const sample of samples) {
    const { name } = sample
    check(`${name}: SVG bounds stay fixed`, sample.fixed)
    check(`${name}: grey track stays stationary`, sample.stationary)
    check(`${name}: arc follows the ring around its centre`, sample.centred)
    check(`${name}: arc visits all eight sectors`, sample.angles.size === 8)
    check(`${name}: dark stroke appears before the ring closes`, sample.overlap)
    check(`${name}: only completed work unwinds and disappears`, name.endsWith(":true") || name === "microphone"
      ? sample.shrinking && sample.unwinding && !sample.svg.isConnected : sample.svg.isConnected && !sample.shrinking && !sample.unwinding)
  }
  check("microphone: icon stays visible and clear of the transcription ring", micClear)
  return results
}
