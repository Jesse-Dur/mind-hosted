import { afterEach, beforeEach, expect, jest, mock, spyOn, test } from "bun:test"
import "fake-indexeddb/auto"
import { Window } from "happy-dom"
import { act } from "react"
import type { Root } from "react-dom/client"
import type { Thought } from "../types"

const browser = new Window({ url: "http://localhost" })
for (const name of ["window", "document", "navigator", "localStorage", "Element", "Node", "HTMLElement", "MutationObserver", "ResizeObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === "window" ? browser : browser[name] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const matchMedia = browser.matchMedia.bind(browser)
let reduceMotion = true
browser.matchMedia = (query) => {
  const result = matchMedia(query)
  if (query === "(prefers-reduced-motion: reduce)") Object.defineProperty(result, "matches", { value: reduceMotion })
  return result
}

const { createRoot } = await import("react-dom/client")
const { AiStatusPill } = await import("./AiStatusPill")
const { HistoryPanel } = await import("./HistoryPanel")
const { MicButton } = await import("./MicButton")
const { SavingSpinner } = await import("./SavingSpinner")
const { SPINNER_EXIT_MS, createSpinnerMotion } = await import("./spinnerMotion")
const { SyncStatusDot } = await import("./SyncStatusDot")
const { ThoughtInput } = await import("./ThoughtInput")
const { ThoughtTags } = await import("./ThoughtTags")
const { DeleteDialog } = await import("./DeleteDialog")
const { MobileFocusedTile } = await import("../layout/mobile/MobileFocusedTile")
const { CreationLimitNotice } = await import("./CreationLimitNotice")
const { MobileOverview } = await import("../layout/mobile/MobileOverview")
const { default: MobileWorkspace } = await import("../layout/mobile/MobileWorkspace")
const { Canvas } = await import("./Canvas")
const { useStore } = await import("../store")
const { upsertEntityRecord } = await import("../sync/entities")
const { serverClientId } = await import("../sync/ids")
const { adoptServerEntity, applyRemoteEntity } = await import("../sync/storeBridge")

let host: HTMLElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  reduceMotion = true
})

async function press(target: Element) {
  await act(async () => {
    target.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }))
    await Bun.sleep(10)
  })
}

test("bulk saves share one frame request until the last spinner leaves", async () => {
  reduceMotion = false
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  const request = (callback: FrameRequestCallback) => {
    frames.set(++id, callback)
    return id
  }
  const show = (count: number) => act(() => root.render(
    Array.from({ length: count }, (_, key) => <SavingSpinner key={key} active />),
  ))
  Object.defineProperty(globalThis, "requestAnimationFrame", { value: request })
  Object.defineProperty(globalThis, "cancelAnimationFrame", { value: (key: number) => frames.delete(key) })
  try {
    await show(20)
    expect(frames.size).toBe(1)
    const [key, paint] = [...frames][0]!
    frames.delete(key)
    paint(performance.now() + 700)
    expect(frames.size).toBe(1)
    expect(host.querySelectorAll('circle[stroke-opacity="1"]')).toHaveLength(20)
    await show(1)
    expect(frames.size).toBe(1)
    await show(0)
    expect(frames.size).toBe(0)
  } finally {
    await act(() => root.render(null))
    Object.defineProperty(globalThis, "requestAnimationFrame", { value: browser.requestAnimationFrame })
    Object.defineProperty(globalThis, "cancelAnimationFrame", { value: browser.cancelAnimationFrame })
  }
})

test("reduced motion starts the static arc at noon for standalone and microphone rings", async () => {
  await act(() => root.render(<><SavingSpinner active /><MicButton micState="transcribing" onMicClick={() => {}} /></>))
  const arcs = host.querySelectorAll(".saving-spinner circle:last-child")
  expect([...arcs].map((arc) => arc.getAttribute("transform"))).toEqual(["rotate(-90 6 6)", "rotate(-90 14 14)"])
})

test("the dark arc grows from the moving grey tip and crosses noon at spin speed", () => {
  for (const speed of [0.25, 1, 2]) {
    const advance = createSpinnerMotion(true)
    const overlap = advance(350, true, speed)
    expect(overlap.head).toBe(overlap.ring)
    expect(overlap.length).toBeGreaterThan(0)
    expect(overlap.opacity).toBeGreaterThan(0)
    expect(overlap.opacity).toBeLessThan(1)
    const before = advance(49.99, true, speed)
    const noon = advance(0.01, true, speed)
    const after = advance(0.01, true, speed)
    expect(noon.head).toBeCloseTo(1, 8)
    expect((noon.head - before.head) * 70000).toBeCloseTo(speed, 3)
    expect((after.head - noon.head) * 70000).toBeCloseTo(speed, 3)
    expect(advance(180, true, speed).length).toBe(0.25)
  }
})

test("the dark stroke grows only forwards at every spin speed, including when work resumes", () => {
  for (const speed of [0.25, 0.5, 1, 2]) {
    const advance = createSpinnerMotion(true)
    const marker = advance(325, true, speed)
    let frame = advance(75, true, speed)
    expect(frame.length).toBe(marker.length)
    for (const restarting of [false, true]) {
      if (restarting) {
        advance(520, false, speed)
        frame = advance(0, true, speed)
      }
      const tail = frame.head - frame.length
      for (let ms = 10; ms <= 180; ms += 10) {
        const next = advance(10, true, speed)
        expect(next.head - next.length).toBeCloseTo(tail + ms * speed / 700, 8)
        expect(next.head).toBeGreaterThan(frame.head)
        expect(next.length).toBeGreaterThanOrEqual(frame.length)
        frame = next
      }
      expect(frame.length).toBe(0.25)
    }
  }
})

test("the arc ends at noon before the ring unwinds; new work restores either stroke in place", () => {
  for (const elapsed of [225, 540]) {
    const advance = createSpinnerMotion(true)
    advance(700, true)
    const exiting = advance(elapsed, false)
    if (elapsed < 330) {
      expect(exiting.length).toBeGreaterThan(0)
      expect(exiting.length).toBeLessThan(0.25)
      expect(exiting.ring).toBe(1)
    } else {
      expect(exiting.length).toBe(0)
      expect(exiting.head % 1).toBeCloseTo(0)
      expect(exiting.ring).toBeLessThan(1)
    }
    expect(advance(0, true)).toEqual(exiting)
    expect(advance(180, true)).toMatchObject({ ring: 1, length: 0.25 })
    expect(advance(SPINNER_EXIT_MS, false)).toMatchObject({ ring: 0, length: 0 })
  }
})

test("save indicators interrupt an exit, clear without an acknowledgement and yield to attention markers", async () => {
  reduceMotion = false
  const show = (state?: "pending" | "synced" | "error" | "local_only") =>
    act(() => root.render(<SyncStatusDot entities={[]} fallbackState={state} fontSize={24} />))
  await show("pending")
  const spinner = host.querySelector(".saving-spinner")!
  await show("synced")
  expect(spinner.getAttribute("width")).toBe("22")
  expect(spinner.getAttribute("data-active")).toBe("false")
  await show("pending")
  await act(() => Bun.sleep(SPINNER_EXIT_MS + 80))
  expect(host.querySelector(".saving-spinner")).toBe(spinner)
  expect(spinner.getAttribute("data-active")).toBe("true")

  await show()
  expect(spinner.getAttribute("data-active")).toBe("false")
  expect(host.querySelector('[aria-label="Synced"]')).toBeNull()
  await act(() => Bun.sleep(SPINNER_EXIT_MS + 80))
  expect(host.querySelector("button")).toBeNull()

  for (const state of ["error", "local_only"] as const) {
    await show("pending")
    await show(state)
    expect(host.querySelector(".saving-spinner")).toBeNull()
    expect(host.querySelector("button")?.getAttribute("aria-label")).toBe(state === "error" ? "Failed to sync" : "Only on this device")
  }
})

test("an acknowledgement alone unwinds once; reduced motion releases the slot immediately", async () => {
  reduceMotion = false
  const show = (state: "pending" | "synced") => act(() => root.render(<SyncStatusDot entities={[]} fallbackState={state} />))
  await show("synced")
  expect(host.querySelector('.saving-spinner[data-active="false"]')).not.toBeNull()
  await act(() => Bun.sleep(SPINNER_EXIT_MS + 80))
  await show("synced")
  expect(host.querySelector("button")).toBeNull()
  reduceMotion = true
  await show("pending")
  await show("synced")
  expect(host.querySelector("button")).toBeNull()
})

test("AI and History update their status while the transcription ring unwinds around the mic", async () => {
  reduceMotion = false
  const previous = useStore.getState()
  const show = (aiStatus: "processing" | "queued" | "idle", micState: "transcribing" | "idle" | "loading") => act(() => {
    useStore.setState({ aiStatus, historyLoadingMore: aiStatus === "processing", refreshSyncStatuses: async () => {} })
    root.render(<><HistoryPanel /><AiStatusPill /><MicButton micState={micState} onMicClick={() => {}} /></>)
  })
  try {
    await show("processing", "transcribing")
    await act(() => Bun.sleep(275))
    const spinners = [...host.querySelectorAll('.saving-spinner[data-active="true"]')]
    expect(spinners).toHaveLength(3)
    expect(host.querySelector('[aria-label="Loading more history"]')).not.toBeNull()
    const mic = host.querySelector<HTMLButtonElement>('[aria-label="Voice input"]')!
    const icon = mic.querySelector('svg[width="14"]')!
    expect(icon).not.toBeNull()
    expect(mic.disabled).toBe(true)
    expect(mic.querySelector('.saving-spinner circle')?.getAttribute("r")).toBe("13")
    expect(mic.querySelector('.saving-spinner circle')?.getAttribute("stroke-width")).toBe("2")
    await show("queued", "idle")
    expect(host.textContent).toContain("In Queue...")
    expect(host.textContent).not.toContain("Processing...")
    expect(host.querySelector('[aria-label="Loading more history"]')).toBeNull()
    expect(mic.disabled).toBe(false)
    expect(mic.querySelector('svg[width="14"]')).toBe(icon)
    for (const spinner of spinners) expect(spinner.getAttribute("data-active")).toBe("false")
    await show("processing", "transcribing")
    for (const spinner of spinners) {
      expect(spinner.isConnected).toBe(true)
      expect(spinner.getAttribute("data-active")).toBe("true")
    }
    await show("idle", "idle")
    await show("idle", "loading")
    expect(mic.querySelector(".saving-spinner")).toBeNull()
    expect(mic.querySelector<SVGElement>("circle")?.style.animation).toContain("micFill")
    await act(() => Bun.sleep(580 + SPINNER_EXIT_MS + 80))
    expect(host.querySelector(".saving-spinner")).toBeNull()
  } finally {
    await act(() => { root.render(null); useStore.setState(previous) })
  }
})

test("thought tags keep the popover open for trigger and panel presses when DOM containment fails", async () => {
  await act(() => root.render(<ThoughtTags tags={["Work"]} />))
  const trigger = host.querySelector("[data-thought-tags-trigger]")!
  await act(() => trigger.dispatchEvent(new browser.PointerEvent("pointerup", { bubbles: true, pointerType: "touch" })))
  const panel = document.querySelector('[aria-label="Thought tags"]')!
  Object.defineProperty(trigger, "contains", { value: () => false })
  Object.defineProperty(panel, "contains", { value: () => false })

  await press(trigger.firstElementChild!)
  expect(panel.isConnected).toBe(true)
  await press(panel.querySelector("[data-tag-pill]")!)
  expect(panel.isConnected).toBe(true)
  await press(host)
  expect(panel.isConnected).toBe(false)
})

const canvas = { id: 1, name: "Sample", sort_order: 0, is_favourite: false, created_at: "" }
const tile = { id: 1, canvas_id: 1, title: "Sample", x: 0, y: 0, width: 200, height: 120, importance: 0, visible: true, created_at: "" }

test("switching mobile tiles doesn't carry a pending spinner to an unrelated header", async () => {
  reduceMotion = false
  const { syncEntityStatuses } = useStore.getState()
  const key = "tile:first"
  const show = (id: number, client_id: string) => act(() => root.render(
    <MobileFocusedTile tile={{ ...tile, id, client_id }} thoughts={[]} onFocusTarget={() => {}} />,
  ))
  try {
    useStore.setState({ syncEntityStatuses: new Map([[key, {
      key, entityType: "tile", clientId: "first", state: "pending", opId: null, action: null, error: null, updatedAt: 1,
    }]]) })
    await show(1, "first")
    expect(host.querySelector(".saving-spinner")).not.toBeNull()
    await show(2, "second")
    expect(host.querySelector(".saving-spinner")).toBeNull()
  } finally {
    await act(() => { root.render(null); useStore.setState({ syncEntityStatuses }) })
  }
})

test("the portaled delete dialog closes only on a backdrop press", async () => {
  const close = mock(() => {})
  await act(() => root.render(<DeleteDialog title="Delete sample?" message="Sample tile" deleteLabel="Delete" onClose={close} onDelete={() => {}} />))
  const backdrop = document.querySelector('[role="dialog"]')!.parentElement!
  await press(backdrop.querySelector("h2")!)
  expect(close).not.toHaveBeenCalled()
  await press(backdrop)
  expect(close).toHaveBeenCalledTimes(1)
})

test("a click in the mobile thought list still focuses its input when DOM containment fails", async () => {
  await act(() => root.render(<MobileFocusedTile tile={tile} thoughts={[]} onFocusTarget={() => {}} />))
  const list = host.querySelector("[data-mobile-thought-list]")!
  Object.defineProperty(list, "contains", { value: () => false })
  await act(() => list.dispatchEvent(new browser.MouseEvent("click", { bubbles: true })))
  expect(document.activeElement === list.querySelector("input")).toBe(true)
})

function controlNoticeTimers() {
  jest.useFakeTimers()
  // Happy DOM captures its timers before Bun installs the fake clock.
  const schedule = spyOn(browser, "setTimeout").mockImplementation(globalThis.setTimeout)
  const clear = spyOn(browser, "clearTimeout").mockImplementation(globalThis.clearTimeout)
  return () => {
    schedule.mockRestore()
    clear.mockRestore()
    jest.useRealTimers()
  }
}

function advanceNoticeTime(ms: number) {
  return act(() => { jest.advanceTimersByTime(ms) })
}

test("a replacement limit notice gets its full lifetime even during a fade with the same timestamp", async () => {
  const previous = useStore.getState()
  const restoreTimers = controlNoticeTimers()
  try {
    const shownAt = Date.now()
    useStore.setState({ billingCreationLimitNotice: { feature: "tiles", shownAt } })
    await act(() => root.render(<CreationLimitNotice tabsVisible />))
    const banner = () => host.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')
    expect(banner()?.style.top).toBe("72px")
    await advanceNoticeTime(6000)
    expect(banner()?.style.opacity).toBe("0")

    await act(() => useStore.setState({ billingCreationLimitNotice: { feature: "thoughts", shownAt } }))
    expect(banner()?.textContent).toContain("delete thoughts")
    expect(banner()?.style.opacity).toBe("1")
    await advanceNoticeTime(240)
    await act(() => root.render(<CreationLimitNotice tabsVisible={false} />))
    expect(banner()?.style.top).toBe("48px")
    await advanceNoticeTime(5759)
    expect(banner()?.style.opacity).toBe("1")
    await advanceNoticeTime(1)
    expect(banner()?.style.pointerEvents).toBe("none")
    await advanceNoticeTime(239)
    expect(banner()).not.toBeNull()
    await advanceNoticeTime(1)
    expect(banner()).toBeNull()
    expect(useStore.getState().billingCreationLimitNotice).toBeNull()
  } finally {
    restoreTimers()
    await act(() => useStore.setState(previous))
  }
})

test("unmounting a fading limit notice cancels the pending dismissal", async () => {
  const previous = useStore.getState()
  const restoreTimers = controlNoticeTimers()
  try {
    previous.showBillingCreationLimitNotice("tiles")
    const notice = useStore.getState().billingCreationLimitNotice
    await act(() => root.render(<CreationLimitNotice tabsVisible />))
    await advanceNoticeTime(6000)
    await act(() => root.render(null))
    await advanceNoticeTime(240)
    expect(useStore.getState().billingCreationLimitNotice).toBe(notice)
  } finally {
    restoreTimers()
    useStore.setState(previous)
  }
})

test("limit actions dismiss immediately and only View Plans sets the plans hash", async () => {
  const previous = useStore.getState()
  const hash = window.location.hash
  try {
    previous.showBillingCreationLimitNotice("tiles")
    await act(() => root.render(<CreationLimitNotice tabsVisible />))
    await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Dismiss creation limit notice"]')!.click())
    expect(host.firstElementChild).toBeNull()
    expect(window.location.hash).toBe(hash)
    await act(() => previous.showBillingCreationLimitNotice("ai_processing_requests", { resetAt: new Date(Date.now() + 3600000).toISOString() }))
    expect(host.textContent).toContain("Resets in 0d 1h")
    await act(() => host.querySelector("button")!.click())
    expect(host.firstElementChild).toBeNull()
    expect(window.location.hash).toBe("#plans")
  } finally {
    window.location.hash = hash
    await act(() => useStore.setState(previous))
  }
})

function pointer(type: string, pointerId: number, position: number) {
  return new browser.PointerEvent(type, {
    pointerId, clientX: position, clientY: position, pointerType: "touch", bubbles: true, cancelable: true,
  })
}

function resizeTile(tileElement: Element) {
  return act(() => {
    tileElement.dispatchEvent(pointer("pointerdown", 1, 10))
    host.dispatchEvent(pointer("pointerdown", 2, 20))
    tileElement.dispatchEvent(pointer("pointerdown", 3, 30))
    browser.dispatchEvent(pointer("pointermove", 3, 40))
    browser.dispatchEvent(pointer("pointerup", 3, 40))
  })
}

test("a swiped toast cannot dismiss the next tile's Undo", async () => {
  const previous = useStore.getState()
  const updateTile = mock(async () => {})
  const second = { ...tile, id: 2, x: 240 }
  useStore.setState({ canvases: [canvas], activeCanvasId: canvas.id, tiles: [tile, second], updateTile })
  const restoreTimers = controlNoticeTimers()
  try {
    await act(() => root.render(<MobileOverview focusedTileId={tile.id} onFocusTile={() => {}} />))
    const [firstTile, secondTile] = host.querySelectorAll("[data-mobile-tile-id]")
    const toast = () => host.querySelector<HTMLElement>("[data-mobile-tile-undo]")
    const swipe = () => act(() => {
      const content = toast()!.firstElementChild!
      content.dispatchEvent(pointer("pointerdown", 4, 10))
      content.dispatchEvent(pointer("pointerup", 4, 80))
    })

    await resizeTile(firstTile)
    expect(toast()?.getAttribute("role")).toBe("status")
    await swipe()
    expect(toast()).not.toBeNull()
    await resizeTile(secondTile)
    await advanceNoticeTime(150)
    expect(toast()?.firstElementChild?.getAttribute("style")).toContain("translate3d(0px,0px,0)")
    await act(() => toast()!.querySelector("button")!.click())
    expect(updateTile).toHaveBeenLastCalledWith(second.id, { x: second.x, y: second.y, width: second.width, height: second.height })
    expect(toast()).toBeNull()

    await resizeTile(firstTile)
    await swipe()
    await advanceNoticeTime(149)
    expect(toast()).not.toBeNull()
    await advanceNoticeTime(1)
    expect(toast()).toBeNull()

    await resizeTile(firstTile)
    await act(() => { host.dispatchEvent(pointer("pointerdown", 5, 0)) })
    expect(toast()).toBeNull()
    await resizeTile(firstTile)
    await advanceNoticeTime(4000)
    await act(() => root.render(<MobileOverview focusedTileId={second.id} onFocusTile={() => {}} />))
    await advanceNoticeTime(3999)
    expect(toast()).not.toBeNull()
    await advanceNoticeTime(1)
    expect(toast()).toBeNull()
  } finally {
    restoreTimers()
    await act(() => useStore.setState(previous))
  }
})

test("mobile resize and Undo keep presses within their own controls", async () => {
  const previous = useStore.getState()
  const updateTile = mock(async () => {})
  useStore.setState({ canvases: [canvas], activeCanvasId: canvas.id, tiles: [tile], updateTile })
  try {
    await act(() => root.render(<MobileOverview focusedTileId={tile.id} onFocusTile={() => {}} />))
    const overview = host.firstElementChild!
    const tileElement = overview.querySelector("[data-mobile-tile-id]")!
    Object.defineProperty(overview, "contains", { value: () => false })
    await resizeTile(tileElement)
    expect(updateTile).toHaveBeenCalledTimes(1)

    const undo = overview.querySelector("[data-mobile-tile-undo]")!
    const button = undo.querySelector("button")!
    Object.defineProperty(button, "closest", { value: () => null })
    await press(button)
    expect(undo.isConnected).toBe(true)
    await act(() => button.click())
    expect(updateTile).toHaveBeenLastCalledWith(tile.id, { x: tile.x, y: tile.y, width: tile.width, height: tile.height })
    await press(host)
    expect(undo.isConnected).toBe(false)
  } finally {
    await act(() => useStore.setState(previous))
  }
})

const layouts = ["desktop", "mobile"] as const
const editCases = [
  ["desktop", "create acknowledgement"], ["mobile", "create acknowledgement"],
  ["desktop", "legacy client ID assignment"], ["mobile", "legacy client ID assignment"],
] as const

function renderWorkspace(layout: (typeof layouts)[number]) {
  return act(() => root.render(layout === "mobile" ? <MobileWorkspace /> : <Canvas tabBarVisible />))
}

function typeTitle(input: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, "value")!.set!
  setValue.call(input, value)
  input.dispatchEvent(new browser.Event("input", { bubbles: true }))
}

function pressKey(target: HTMLElement, key: string) {
  target.dispatchEvent(new browser.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
}

test("a blocked thought keeps its draft and tag suggestion until an accepted retry", async () => {
  const previous = useStore.getState()
  useStore.setState({ tags: [{ id: 1, name: "work", color: "#123456" }], canCreateBillingFeature: () => false })
  try {
    await act(() => root.render(<ThoughtInput tileId={tile.id} fontSize={14} />))
    const input = host.querySelector("input")!
    const submit = () => act(() => { input.form!.dispatchEvent(new browser.Event("submit", { bubbles: true, cancelable: true })) })
    await act(() => typeTitle(input, "Book flights #wo"))
    await submit()
    expect(useStore.getState().billingCreationLimitNotice?.feature).toBe("thoughts")
    expect(input.value).toBe("Book flights #wo")
    expect(host.textContent).toContain("#work")
    await act(() => pressKey(input, "Tab"))
    expect(input.value).toBe("Book flights #work ")
    await act(() => typeTitle(input, "Book flights #work"))
    expect(host.textContent).toContain("#work")

    const entity = { id: -1, tile_id: tile.id, content: "Book flights", tags: ["work"], sort_order: 0, created_at: "" }
    const pending = Promise.withResolvers<Thought>()
    const addThoughtToTile = mock(() => ({ entity, persisted: pending.promise }))
    await act(() => useStore.setState({ addThoughtToTile }))
    await submit()
    expect(addThoughtToTile).toHaveBeenCalledWith(tile.id, entity.content, entity.tags)
    expect(input.value).toBe("")
    expect(host.textContent).not.toContain("#work")
    pending.resolve(entity)
  } finally {
    await act(() => useStore.setState(previous))
  }
})

test("mobile focuses only the returned tile even when another tile appears during creation", async () => {
  const previous = useStore.getState()
  const focus = mock(() => {})
  useStore.setState({ activeCanvasId: canvas.id, tiles: [], canCreateBillingFeature: () => false })
  try {
    await act(() => root.render(<MobileOverview focusedTileId={null} onFocusTile={focus} />))
    const add = host.querySelector<HTMLButtonElement>('[aria-label="Add tile"]')!
    await act(() => add.click())
    expect(focus).not.toHaveBeenCalled()

    const entity = { ...tile, id: -2 }
    const pending = Promise.withResolvers<typeof entity>()
    await act(() => useStore.setState({ addTile: () => {
      useStore.setState({ tiles: [tile, entity] })
      return { entity, persisted: pending.promise }
    } }))
    await act(() => add.click())
    expect(focus).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledWith(entity.id, canvas.id)
    pending.resolve(entity)
  } finally {
    await act(() => useStore.setState(previous))
  }
})

test("mobile restores the focused tile from older ID-based preferences", async () => {
  const previous = useStore.getState()
  const focused = { ...tile, id: 2, y: 144, title: "Previously focused" }
  useStore.setState({
    canvases: [canvas], activeCanvasId: canvas.id, tiles: [tile, focused], thoughts: [],
    focusedTileByCanvas: { [`canvas-${canvas.id}`]: `tile-${focused.id}` },
  })
  try {
    await renderWorkspace("mobile")
    expect(host.querySelector<HTMLInputElement>('[aria-label="Tile title"]')?.value).toBe(focused.title)
  } finally {
    await act(() => useStore.setState(previous))
  }
})

test.each(editCases)("%s tile title editing survives %s and only saves changed text", async (layout, change) => {
  const optimistic = change === "create acknowledgement"
  const previous = useStore.getState()
  const pending = { ...tile, id: optimistic ? -10 : 10, client_id: optimistic ? "pending-tile" : null, title: "New Tile" }
  const synced = { ...pending, id: 10, client_id: pending.client_id ?? serverClientId("tile", 10) }
  const updateTile = mock(async () => {})
  const { record } = await upsertEntityRecord("tile", pending, "dirty")
  useStore.setState({
    canvases: [canvas], activeCanvasId: canvas.id, tiles: [pending], thoughts: [], updateTile,
    tileCache: new Map([[canvas.id, [pending]]]), thoughtCache: new Map(),
  })
  try {
    await renderWorkspace(layout)
    const input = host.querySelector<HTMLInputElement>('[aria-label="Tile title"]')!
    await act(() => {
      input.focus()
      typeTitle(input, "Trip plans")
      input.setSelectionRange(5, 5)
    })
    if (optimistic) await act(() => adoptServerEntity("tile", record, synced))
    else await act(() => applyRemoteEntity("tile", synced))
    expect(document.activeElement === input).toBe(true)
    expect(input.value).toBe("Trip plans")
    expect(input.selectionStart).toBe(5)

    const remote = { ...synced, title: "Remote trip" }
    await act(() => applyRemoteEntity("tile", remote))
    expect(input.value).toBe("Trip plans")
    await act(() => pressKey(input, "Enter"))
    expect(updateTile).toHaveBeenCalledTimes(1)
    expect(updateTile).toHaveBeenLastCalledWith(synced.id, { title: "Trip plans" })

    await act(() => input.focus())
    await act(() => applyRemoteEntity("tile", { ...remote, title: "Updated remotely" }))
    await act(() => input.blur())
    expect(input.value).toBe("Updated remotely")
    expect(updateTile).toHaveBeenCalledTimes(1)

    await act(() => {
      input.focus()
      typeTitle(input, "Discarded")
    })
    await act(() => applyRemoteEntity("tile", { ...remote, title: "Latest remote title" }))
    await act(() => pressKey(input, "Escape"))
    expect(input.value).toBe("Latest remote title")
    expect(updateTile).toHaveBeenCalledTimes(1)
  } finally {
    await act(() => useStore.setState(previous))
  }
})

test.each(layouts)("%s thought tags update immediately and recover from rejected menu and popover edits", async (layout) => {
  const previous = useStore.getState()
  const thought: Thought = { id: 20, tile_id: tile.id, content: "A thought", tags: ["Work"], sort_order: 0, created_at: "" }
  const writes: ReturnType<typeof Promise.withResolvers<void>>[] = []
  const updateThoughtTags = mock(() => {
    const write = Promise.withResolvers<void>()
    writes.push(write)
    return write.promise
  })
  const error = new Error("Tag edit rejected")
  const report = spyOn(console, "error").mockImplementation(() => {})
  const dots = () => [...host.querySelectorAll("[data-tag-dot]")].map((dot) => dot.parentElement?.getAttribute("aria-label"))
  useStore.setState({
    canvases: [canvas], activeCanvasId: canvas.id, tiles: [tile], thoughts: [thought], updateThoughtTags,
    tags: ["Work", "Home"].map((name, id) => ({ id, name, color: "#123456" })),
    tileCache: new Map([[canvas.id, [tile]]]), thoughtCache: new Map([[canvas.id, [thought]]]),
  })
  try {
    await renderWorkspace(layout)
    if (layout === "desktop") {
      await act(() => host.querySelector('[draggable="true"] [data-thought-controls]')!
        .dispatchEvent(new browser.MouseEvent("contextmenu", { bubbles: true })))
    } else {
      await act(async () => {
        host.querySelector("[data-mobile-thought-id]")!.dispatchEvent(new browser.PointerEvent("pointerdown", {
          bubbles: true, pointerType: "touch", isPrimary: true, button: 0,
        }))
        await Bun.sleep(460)
      })
    }
    const home = document.querySelectorAll<HTMLButtonElement>("[data-tag-option]")[1]!
    await act(() => home.click())
    expect(updateThoughtTags).toHaveBeenLastCalledWith(thought.id, ["Work", "Home"])
    expect(dots()).toEqual(["Work", "Home"])
    expect(home.getAttribute("aria-pressed")).toBe("true")
    const work = document.querySelector<HTMLButtonElement>("[data-tag-option]")!
    await act(() => work.click())
    await act(() => writes[0]!.reject(error))
    expect(dots()).toEqual(["Home"])
    await act(() => writes[1]!.reject(error))
    expect(dots()).toEqual(["Work"])
    expect(home.getAttribute("aria-pressed")).toBe("false")

    await act(() => home.click())
    await act(() => writes[2]!.resolve())
    await act(() => home.click())
    await act(() => applyRemoteEntity("thought", { ...thought, tags: ["Home", "Work"] }))
    await act(() => writes[3]!.reject(error))
    expect(dots()).toEqual(["Home", "Work"])
    await act(() => pressKey(home, "Escape"))
    await act(() => host.querySelector("[data-thought-tags-trigger]")!
      .dispatchEvent(new browser.PointerEvent("pointerup", { bubbles: true, pointerType: "touch" })))
    await act(() => document.querySelector<HTMLButtonElement>('[aria-label="Remove Work tag"]')!.click())
    await act(() => Bun.sleep(10))
    expect(updateThoughtTags).toHaveBeenLastCalledWith(thought.id, ["Home"])
    expect(dots()).toEqual(["Home"])
    await act(() => writes[4]!.reject(error))
    expect(dots()).toEqual(["Home", "Work"])
    expect(report).toHaveBeenCalledWith(error)
    expect(updateThoughtTags).toHaveBeenCalledTimes(5)
  } finally {
    report.mockRestore()
    await act(() => { root.render(null); useStore.setState(previous) })
  }
})

async function startThoughtEdit(text: HTMLElement, layout: (typeof layouts)[number]) {
  await act(() => {
    if (layout === "desktop") {
      text.dispatchEvent(new browser.MouseEvent("mousedown", { bubbles: true }))
      return
    }
    const tap = { bubbles: true, pointerType: "touch", pointerId: 1, isPrimary: true }
    text.dispatchEvent(new browser.PointerEvent("pointerdown", tap))
    text.dispatchEvent(new browser.PointerEvent("pointerup", tap))
  })
  // The desktop editor schedules focus for the next frame.
  await act(() => text.focus())
  expect(document.activeElement === text).toBe(true)
}

test.each(["tile title", "thought text"] as const)("desktop saves an edited %s on blur during a canvas switch", async (field) => {
  const previous = useStore.getState()
  const destination = { ...canvas, id: -2, name: "Other canvas" }
  const thought: Thought = { id: 20, tile_id: tile.id, content: "A thought", tags: [], sort_order: 0, created_at: "" }
  const updateTile = mock(async () => {})
  const updateThoughtContent = mock(async () => {})
  useStore.setState({
    canvases: [canvas, destination], activeCanvasId: canvas.id,
    tiles: [tile], thoughts: [thought], updateTile, updateThoughtContent,
    tileCache: new Map([[canvas.id, [tile]]]), thoughtCache: new Map([[canvas.id, [thought]]]),
  })
  try {
    await renderWorkspace("desktop")
    const input = host.querySelector<HTMLInputElement>('[aria-label="Tile title"]')!
    const text = [...host.querySelectorAll("span")].find((span) => span.textContent === thought.content)!
    if (field === "tile title") {
      await act(() => {
        input.focus()
        typeTitle(input, "Edited title")
      })
    } else {
      await startThoughtEdit(text, "desktop")
      text.textContent = "Edited thought"
    }

    const editor = field === "tile title" ? input : text
    await act(() => {
      useStore.getState().setActiveCanvas(destination.id)
      // The old canvas stays on screen while fading out.
      editor.blur()
    })
    if (field === "tile title") {
      expect(updateTile).toHaveBeenCalledTimes(1)
      expect(updateTile).toHaveBeenCalledWith(tile.id, { title: "Edited title" })
    } else {
      expect(updateThoughtContent).toHaveBeenCalledTimes(1)
      expect(updateThoughtContent).toHaveBeenCalledWith(thought.id, "Edited thought")
    }
  } finally {
    await act(() => useStore.setState(previous))
  }
})

test.each(editCases)("%s thought editing survives %s and only saves changed text", async (layout, change) => {
  const optimistic = change === "create acknowledgement"
  const previous = useStore.getState()
  const pending: Thought = { id: optimistic ? -20 : 20, client_id: optimistic ? "pending-thought" : null, tile_id: tile.id, content: "New thought", tags: [], sort_order: 0, created_at: "" }
  const synced = { ...pending, id: 20, client_id: pending.client_id ?? serverClientId("thought", 20) }
  const updateThoughtContent = mock(async () => {})
  const { record } = await upsertEntityRecord("thought", pending, "dirty")
  useStore.setState({
    canvases: [canvas], activeCanvasId: canvas.id, tiles: [tile], thoughts: [pending], updateThoughtContent,
    tileCache: new Map([[canvas.id, [tile]]]), thoughtCache: new Map([[canvas.id, [pending]]]),
  })
  try {
    await renderWorkspace(layout)
    const text = [...host.querySelectorAll("span")].find((span) => span.textContent === pending.content)!
    await startThoughtEdit(text, layout)
    text.textContent = "Local draft"
    if (optimistic) await act(() => adoptServerEntity("thought", record, synced))
    else await act(() => applyRemoteEntity("thought", synced))
    expect(document.activeElement === text).toBe(true)
    expect(text.textContent).toBe("Local draft")

    const remote = { ...synced, content: "Remote thought" }
    await act(() => applyRemoteEntity("thought", remote))
    expect(text.textContent).toBe("Local draft")
    await act(() => pressKey(text, "Enter"))
    expect(updateThoughtContent).toHaveBeenCalledTimes(1)
    expect(updateThoughtContent).toHaveBeenLastCalledWith(synced.id, "Local draft")

    await startThoughtEdit(text, layout)
    await act(() => applyRemoteEntity("thought", { ...remote, content: "Updated remotely" }))
    await act(() => text.blur())
    expect(text.textContent).toBe("Updated remotely")
    expect(updateThoughtContent).toHaveBeenCalledTimes(1)

    await startThoughtEdit(text, layout)
    text.textContent = "Discarded"
    await act(() => applyRemoteEntity("thought", { ...remote, content: "Latest remote thought" }))
    await act(() => pressKey(text, "Escape"))
    expect(text.textContent).toBe("Latest remote thought")
    expect(updateThoughtContent).toHaveBeenCalledTimes(1)
  } finally {
    await act(() => useStore.setState(previous))
  }
})
