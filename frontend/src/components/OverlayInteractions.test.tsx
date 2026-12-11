import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import "fake-indexeddb/auto"
import { Window } from "happy-dom"
import { act } from "react"
import type { Root } from "react-dom/client"
import type { Thought } from "../types"

const browser = new Window({ url: "http://localhost" })
for (const name of ["window", "document", "navigator", "localStorage", "Element", "Node", "HTMLElement", "MutationObserver", "ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === "window" ? browser : browser[name] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const matchMedia = browser.matchMedia.bind(browser)
browser.matchMedia = (query) => {
  const result = matchMedia(query)
  if (query === "(prefers-reduced-motion: reduce)") Object.defineProperty(result, "matches", { value: true })
  return result
}

const { createRoot } = await import("react-dom/client")
const { ThoughtTags } = await import("./ThoughtTags")
const { DeleteDialog } = await import("./DeleteDialog")
const { MobileFocusedTile } = await import("../layout/mobile/MobileFocusedTile")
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
})

async function press(target: Element) {
  await act(async () => {
    target.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }))
    await Bun.sleep(10)
  })
}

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

test("the portaled delete dialog closes only on a backdrop press", async () => {
  const close = mock(() => {})
  await act(() => root.render(<DeleteDialog title="Delete sample?" message="Sample tile" deleteLabel="Delete" onClose={close} onDelete={() => {}} />))
  const backdrop = document.querySelector('[role="dialog"]')!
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

test("mobile resize and Undo keep presses within their own controls", async () => {
  const previous = useStore.getState()
  const updateTile = mock(async () => {})
  useStore.setState({ canvases: [canvas], activeCanvasId: canvas.id, tiles: [tile], updateTile })
  try {
    await act(() => root.render(<MobileOverview focusedTileId={tile.id} onFocusTile={() => {}} />))
    const overview = host.firstElementChild!
    const tileElement = overview.querySelector("[data-mobile-tile-id]")!
    Object.defineProperty(overview, "contains", { value: () => false })
    const pointer = (type: string, pointerId: number, position: number) => new browser.PointerEvent(type, {
      pointerId, clientX: position, clientY: position, pointerType: "touch", bubbles: true, cancelable: true,
    })
    await act(() => {
      tileElement.dispatchEvent(pointer("pointerdown", 1, 10))
      host.dispatchEvent(pointer("pointerdown", 2, 20))
      tileElement.dispatchEvent(pointer("pointerdown", 3, 30))
      browser.dispatchEvent(pointer("pointermove", 3, 40))
      browser.dispatchEvent(pointer("pointerup", 3, 40))
    })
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
