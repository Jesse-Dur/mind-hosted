import { afterEach, beforeEach, expect, jest, mock, spyOn, test } from "bun:test"
import "fake-indexeddb/auto"
import { Window } from "happy-dom"
import { act } from "react"
import type { Root } from "react-dom/client"
import type { Thought, Tile } from "../types"

const browser = new Window({ url: "http://localhost" })
for (const name of ["window", "document", "navigator", "localStorage", "Element", "Node", "HTMLElement", "MutationObserver", "ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === "window" ? browser : browser[name] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import("react-dom/client")
const { TabBar } = await import("./TabBar")
const { default: DesktopWorkspace } = await import("../layout/desktop/DesktopWorkspace")
const { setGetToken, useStore } = await import("../store")
const { syncDb } = await import("../sync/localDb")
const { cancelScheduledFlush, waitForSyncIdle } = await import("../sync/flush")
const { clearReauthRequired } = await import("../auth/reauthSignal")
const { upsertEntityRecord } = await import("../sync/entities")
const { serverClientId } = await import("../sync/ids")
const { adoptServerEntity, applyRemoteEntity } = await import("../sync/storeBridge")
const canvas = { id: -1, client_id: "source", name: "Source", is_favourite: false, sort_order: 0, created_at: "", stableKey: "source" }
const target = { ...canvas, id: -2, client_id: "destination", name: "Destination", sort_order: 1, stableKey: "destination" }
const syncedCanvas = { ...canvas, id: 10 }
const syncedTarget = { ...target, id: 11 }
const removeCanvas = mock(useStore.getState().removeCanvas)
const removeCanvasIfEmpty = mock(useStore.getState().removeCanvasIfEmpty)
const originalFetch = globalThis.fetch
let root: Root
let host: HTMLElement

beforeEach(async () => {
  await Promise.all([syncDb.entities.clear(), syncDb.outbox.clear(), syncDb.metadata.clear(), syncDb.syncActivity.clear()])
  clearReauthRequired()
  removeCanvas.mockClear()
  removeCanvasIfEmpty.mockClear()
  useStore.setState({
    tabsVisible: true,
    canvases: [canvas, target],
    activeCanvasId: canvas.id,
    tiles: [],
    thoughts: [],
    tileCache: new Map(),
    thoughtCache: new Map(),
    loadedCanvasIds: new Set(),
    removeCanvas,
    removeCanvasIfEmpty,
  })
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
  await act(() => root.render(<TabBar />))
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  browser.happyDOM.settings.device.prefersReducedMotion = "no-preference"
  mock.restore()
  jest.useRealTimers()
  cancelScheduledFlush()
  setGetToken(async () => null)
  globalThis.fetch = originalFetch
})

async function openTabMenu(tabState: "active" | "inactive", label = "Delete") {
  const tab = host.querySelector(`[data-tabbar-jut="${tabState}"]`)!
  await act(() => tab.dispatchEvent(new browser.MouseEvent("contextmenu", { bubbles: true, button: 2 })))
  return Array.from(host.querySelectorAll("div")).find((item) => item.textContent === label && !item.firstElementChild)!
}

async function clickDelete(action: HTMLDivElement) {
  await act(() => action.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true })))
  await act(async () => {
    action.click()
    await removeCanvasIfEmpty.mock.results.at(-1)?.value
  })
}

async function chooseDelete(tabState: "active" | "inactive") {
  await clickDelete(await openTabMenu(tabState))
}

function findButton(label: string) {
  return Array.from(document.querySelectorAll("button")).find((item) => item.textContent === label)!
}

async function showCachedEmptyCanvas(activeCanvasId = syncedCanvas.id) {
  await act(() => useStore.setState({
    canvases: [syncedCanvas, syncedTarget],
    activeCanvasId,
    tileCache: new Map([[syncedCanvas.id, []]]),
    thoughtCache: new Map([[syncedCanvas.id, []]]),
  }))
}

function snapshotResponse(tiles: Tile[] = [], thoughts: Thought[] = []) {
  return Response.json({
    revision: 0,
    canvases: [syncedCanvas, syncedTarget],
    active_canvas_id: syncedCanvas.id,
    tags: [],
    thoughts,
    tiles,
  })
}

test("Rename opens when DOM containment disagrees with the event path", async () => {
  const action = await openTabMenu("active", "Rename")
  // Match the live trace where the press reaches Rename and the containment check returns false.
  Object.defineProperty(action.parentElement!, "contains", { value: () => false })
  await act(() => action.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, button: 0 })))
  expect(action.isConnected).toBe(true)

  await act(() => action.dispatchEvent(new browser.PointerEvent("pointerup", { bubbles: true, button: 0 })))
  await act(() => action.click())
  expect(host.querySelector<HTMLInputElement>('[data-tabbar-jut="active"] input')?.value).toBe(canvas.name)
  expect(action.isConnected).toBe(false)
})

test.each(["create acknowledgement", "legacy client ID assignment"] as const)("canvas renaming survives %s and only saves changed text", async (change) => {
  const optimistic = change === "create acknowledgement"
  const initial = optimistic ? canvas : { ...syncedCanvas, client_id: null, stableKey: undefined }
  const synced = optimistic ? syncedCanvas : { ...initial, client_id: serverClientId("canvas", initial.id) }
  const previous = useStore.getState().updateCanvas
  const updateCanvas = mock(async () => {})
  const { record } = await upsertEntityRecord("canvas", initial, "dirty")
  await act(() => useStore.setState({ canvases: [initial, target], activeCanvasId: initial.id, updateCanvas }))
  async function openRename() {
    const rename = await openTabMenu("active", "Rename")
    await act(() => rename.click())
    return host.querySelector<HTMLInputElement>('[data-tabbar-jut="active"] input')!
  }
  try {
    const input = await openRename()
    const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, "value")!.set!
    await act(() => {
      setValue.call(input, "Local name")
      input.dispatchEvent(new browser.Event("input", { bubbles: true }))
    })
    if (optimistic) await act(() => adoptServerEntity("canvas", record, synced))
    else await act(() => applyRemoteEntity("canvas", synced))
    expect(document.activeElement === input).toBe(true)
    expect(input.value).toBe("Local name")
    await act(() => input.blur())
    expect(updateCanvas).toHaveBeenCalledTimes(1)
    expect(updateCanvas).toHaveBeenLastCalledWith(synced.id, { name: "Local name" })

    const untouched = await openRename()
    const remote = { ...synced, name: "Remote name" }
    await act(() => applyRemoteEntity("canvas", remote))
    await act(() => untouched.blur())
    expect(updateCanvas).toHaveBeenCalledTimes(1)
    expect(host.textContent).toContain(remote.name)
  } finally {
    await act(() => useStore.setState({ updateCanvas: previous }))
  }
})

test("a press outside the menu dismisses it before the click", async () => {
  const action = await openTabMenu("active", "Rename")
  await act(() => host.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, button: 0 })))
  expect(action.isConnected).toBe(false)
  expect(host.querySelector('[data-tabbar-jut="active"] input')).toBeNull()
})

test.each(["active", "inactive"] as const)("Delete asks while an empty cache is loading for an %s canvas and skips confirmation after an empty snapshot", async (tabState) => {
  await showCachedEmptyCanvas(tabState === "active" ? syncedCanvas.id : syncedTarget.id)
  setGetToken(async () => "test-token")
  const requested = Promise.withResolvers<void>()
  const response = Promise.withResolvers<Response>()
  globalThis.fetch = async () => {
    requested.resolve()
    return response.promise
  }
  let loading!: Promise<void>
  await act(async () => {
    const store = useStore.getState()
    loading = tabState === "active" ? store.loadTiles(syncedCanvas.id) : store.hydrateRemainingCanvases(true)
    await requested.promise
  })
  await chooseDelete(tabState)
  expect(document.querySelector('[role="dialog"]')?.textContent ?? "").toContain('Delete "Source"?')
  expect(removeCanvas).not.toHaveBeenCalled()
  await act(() => findButton("Cancel").click())
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(removeCanvas).not.toHaveBeenCalled()

  await act(async () => {
    response.resolve(snapshotResponse())
    await loading
  })
  setGetToken(async () => null)
  await chooseDelete(tabState)
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(removeCanvas).toHaveBeenCalledWith(syncedCanvas.id, { mode: "deleteContents" })
  expect(useStore.getState().canvases).toEqual([syncedTarget])
})

test("Delete on a loaded canvas opens confirmation when DOM containment disagrees with the event path", async () => {
  const tile: Tile = {
    id: 20, canvas_id: syncedCanvas.id, title: "Tile", x: 0, y: 0, width: 100, height: 100,
    importance: 0, visible: true, created_at: "",
  }
  const thought: Thought = { id: 21, tile_id: tile.id, content: "Canvas item", tags: [], sort_order: 0, created_at: "" }
  await showCachedEmptyCanvas()
  setGetToken(async () => "test-token")
  globalThis.fetch = async () => snapshotResponse([tile], [thought])
  await act(() => useStore.getState().loadTiles(syncedCanvas.id))
  expect(useStore.getState().tiles.map((item) => item.id)).toEqual([tile.id])
  expect(useStore.getState().thoughts.map((item) => item.id)).toEqual([thought.id])

  const action = await openTabMenu("active")
  Object.defineProperty(action.parentElement!, "contains", { value: () => false })
  await clickDelete(action)
  const dialog = document.querySelector('[role="dialog"]')
  expect(dialog?.querySelector("h2")?.textContent).toBe('Delete "Source"?')
  expect(removeCanvas).not.toHaveBeenCalled()
})

test("Delete asks while the last tile's removal is waiting to sync", async () => {
  const tile: Tile = {
    id: 20, canvas_id: syncedCanvas.id, title: "Tile", x: 0, y: 0, width: 100, height: 100,
    importance: 0, visible: true, created_at: "",
  }
  await showCachedEmptyCanvas()
  setGetToken(async () => "test-token")
  globalThis.fetch = async () => snapshotResponse([tile])
  await act(() => useStore.getState().loadTiles(syncedCanvas.id))
  setGetToken(async () => null)
  await act(async () => {
    await useStore.getState().removeTile(tile.id)
    cancelScheduledFlush()
    await waitForSyncIdle()
    clearReauthRequired()
  })
  expect(useStore.getState().tiles).toEqual([])
  await chooseDelete("active")
  expect(document.querySelector('[role="dialog"]')?.textContent ?? "").toContain('Delete "Source"?')
  expect(removeCanvas).not.toHaveBeenCalled()
})

test("confirming Move and delete queues the canvas deletion with its destination", async () => {
  await showCachedEmptyCanvas(syncedTarget.id)
  await chooseDelete("inactive")
  await act(async () => {
    findButton("Move and delete").click()
    await removeCanvas.mock.results[0]?.value
  })
  expect(useStore.getState().canvases).toEqual([syncedTarget])
  expect(await syncDb.outbox.where("entityType").equals("canvas").first()).toMatchObject({
    action: "delete",
    serverId: syncedCanvas.id,
    payload: { mode: "moveContents", targetCanvasId: syncedTarget.id },
  })
})

function controlWindowTimers() {
  jest.useFakeTimers()
  const schedule = spyOn(browser, "setTimeout").mockImplementation(globalThis.setTimeout)
  const clear = spyOn(browser, "clearTimeout").mockImplementation(globalThis.clearTimeout)
  const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms) })
  return { advance, schedule, clear }
}

test("the sidebar tooltip delays hover, reopens on focus during a fade and clears timers on unmount", async () => {
  const { advance, schedule, clear } = controlWindowTimers()
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="Sidebar"]')!
  const tooltip = () => document.querySelector<HTMLElement>('[role="tooltip"]')
  await act(() => button.dispatchEvent(new browser.PointerEvent("pointerover", { bubbles: true })))
  await advance(499)
  expect(tooltip()).toBeNull()
  await advance(1)
  const tip = tooltip()!
  expect(tip.style.opacity).toBe("1")
  expect(button.parentElement?.getAttribute("aria-describedby")).toBe(tip.id)

  await act(() => button.dispatchEvent(new browser.PointerEvent("pointerout", { bubbles: true })))
  expect(tip.style.opacity).toBe("0")
  const interruptedTimer = schedule.mock.results.at(-1)!.value
  await advance(159)
  await act(() => button.focus())
  await advance(1)
  expect(clear).toHaveBeenCalledWith(interruptedTimer)
  expect(tooltip() === tip).toBe(true)
  expect(tip.style.opacity).toBe("1")
  await act(() => button.blur())
  await advance(160)
  expect(tooltip()).toBeNull()
  expect(button.parentElement?.hasAttribute("aria-describedby")).toBe(false)

  await act(() => button.focus())
  await act(() => button.blur())
  const exitTimer = schedule.mock.results.at(-1)!.value
  expect(schedule.mock.calls.at(-1)![1]).toBe(160)
  await act(() => root.render(null))
  expect(clear).toHaveBeenCalledWith(exitTimer)
})

test("opening a tab menu cancels a pending tooltip even if the menu closes before the hover delay", async () => {
  const { advance } = controlWindowTimers()
  const tab = host.querySelector('[data-tabbar-jut="active"]')!
  await act(() => tab.dispatchEvent(new browser.PointerEvent("pointermove", { bubbles: true })))
  await openTabMenu("active")
  await act(() => host.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, button: 0 })))
  await advance(500)
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
})

test("desktop tabs stay mounted through the slide and cancel an interrupted exit", async () => {
  await act(() => root.render(<DesktopWorkspace />))
  const { advance } = controlWindowTimers()
  const tabs = host.querySelector<HTMLElement>('[style*="tabBarSlideDown"]')!
  const toggle = (tabsVisible: boolean) => act(() => useStore.setState({ tabsVisible }))
  await toggle(false)
  expect(tabs.style.animation).toContain("tabBarSlideUp")
  await advance(179)
  await toggle(true)
  await advance(1)
  expect(tabs.isConnected).toBe(true)
  expect(tabs.style.animation).toContain("tabBarSlideDown")
  await toggle(false)
  await advance(180)
  expect(tabs.isConnected).toBe(false)
})

test("enabling reduced motion finishes a pending slide and skips tab and tooltip animations", async () => {
  await act(() => root.render(<DesktopWorkspace />))
  await act(() => useStore.setState({ tabsVisible: false }))
  expect(host.querySelector(".tabbar-scroll")).not.toBeNull()
  await act(() => {
    browser.happyDOM.settings.device.prefersReducedMotion = "reduce"
    browser.dispatchEvent(new browser.Event("resize"))
  })
  expect(host.querySelector(".tabbar-scroll")).toBeNull()
  await act(() => useStore.setState({ tabsVisible: true }))
  expect(host.querySelector<HTMLElement>(".tabbar-scroll")?.parentElement?.style.animation).toBe("none")
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="Sidebar"]')!
  await act(() => button.focus())
  expect(document.querySelector<HTMLElement>('[role="tooltip"]')?.style.transition).toBe("none")
  await act(() => button.blur())
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
})
