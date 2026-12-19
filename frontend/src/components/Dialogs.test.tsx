import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import "fake-indexeddb/auto"
import { Window } from "happy-dom"
import { act, StrictMode, type ReactNode } from "react"
import type { Root } from "react-dom/client"
import type { SyncEntityStatus } from "../sync/types"

const browser = new Window({ url: "http://localhost" })
for (const name of ["window", "document", "navigator", "localStorage", "Element", "Node", "HTMLElement", "MutationObserver", "ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === "window" ? browser : browser[name] })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const signOut = mock(async () => {})
mock.module("@clerk/clerk-react", () => ({
  useClerk: () => ({ signOut }),
  SignInButton: ({ children }: { children: ReactNode }) => children,
}))
mock.module("../startup/workspaceStartup", () => ({ startBillingWarmupOnPlans: async () => {} }))
const { createRoot } = await import("react-dom/client")
const { useStore } = await import("../store")
const { syncDb } = await import("../sync/localDb")
const { BillingOverageModal } = await import("./BillingOverageModal")
const { CanvasDeleteDialog } = await import("./CanvasDeleteDialog")
const { ModalShell } = await import("./ModalShell")
const { ReauthenticationOverlay } = await import("./ReauthenticationOverlay")
const { SignOutSection } = await import("./SignOutSection")
const { SyncStatusDot } = await import("./SyncStatusDot")

let host: HTMLElement
let root: Root
const original = useStore.getState()

beforeEach(() => {
  host = document.createElement("div")
  host.id = "root"
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  useStore.setState(original)
})

function dialogs() {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')]
}

function button(panel: HTMLElement, label: string, index = 0) {
  return [...panel.querySelectorAll("button")].filter((item) => item.textContent === label)[index]!
}

async function click(target: HTMLElement) {
  await act(async () => { target.focus(); target.click() })
}

async function key(key: string, shiftKey = false) {
  const event = new browser.KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true })
  await act(() => { document.activeElement!.dispatchEvent(event) })
  return event.defaultPrevented
}

async function backdrop(panel: HTMLElement) {
  await act(() => { panel.parentElement!.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true })) })
}

test("only the top dialog handles Tab, Escape and backdrop presses, even while locked", async () => {
  const close = mock(() => {})
  const cancel = mock(() => {})
  const show = (nested = false, locked = false) => act(() => root.render(
    <StrictMode>
      <ModalShell titleId="plans" title="Plans" onClose={close}>
        <button>First</button><button>Open</button><button disabled>Disabled</button>
      </ModalShell>
      {nested && <ModalShell titleId="confirm" title="Switch?" onClose={cancel} closeOnBackdrop={!locked}>
        <button disabled={locked}>Cancel</button>
      </ModalShell>}
    </StrictMode>,
  ))
  await show()
  const parent = dialogs()[0]!
  const open = button(parent, "Open")
  expect(document.activeElement).toBe(button(parent, "First"))
  expect(await key("Tab", true)).toBe(true)
  expect(document.activeElement).toBe(open)
  expect(await key("Tab")).toBe(true)
  expect(document.activeElement).toBe(button(parent, "First"))
  open.focus()
  await show(true, true)
  const child = dialogs()[1]!
  expect(document.activeElement).toBe(child)
  open.focus()
  expect(document.activeElement).toBe(child)
  await backdrop(parent)
  await backdrop(child)
  expect(await key("Escape")).toBe(true)
  expect(cancel).not.toHaveBeenCalled()
  await show(true)
  await key("Escape")
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()
  await show()
  expect(document.activeElement).toBe(open)
  await backdrop(parent)
  expect(close).toHaveBeenCalledTimes(1)
})

test("canvas deletion starts on the selected mode and Escape cancels without deleting", async () => {
  const cancel = mock(() => {})
  const confirm = mock(() => {})
  const canvas = { id: 1, name: "Source", is_favourite: false, sort_order: 0, created_at: "" }
  await act(() => root.render(
    <CanvasDeleteDialog canvas={canvas} canvases={[canvas, { ...canvas, id: 2, name: "Destination" }]} onCancel={cancel} onConfirm={confirm} />,
  ))
  const panel = dialogs()[0]!
  expect(document.activeElement).toBe(panel.querySelector('input[type="radio"]:checked'))
  await key("Tab", true)
  expect(document.activeElement).toBe(button(panel, "Move and delete"))
  await key("Escape")
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(confirm).not.toHaveBeenCalled()
})

test("billing waits for dismissal to unlock and reauthentication leaves Clerk's portal usable", async () => {
  const close = mock(() => {})
  const overage = { is_over_limit: true, editing_frozen: true, overages: [], suspended_creation: [] }
  const show = (ready: boolean, auth = false) => act(() => root.render(<>
    <BillingOverageModal overage={overage} dismissReady={ready} dismissSeconds={1} onClose={close} />
    {auth && <ReauthenticationOverlay hasLocalData />}
  </>))
  await show(false)
  await backdrop(dialogs()[0]!)
  await key("Escape")
  expect(close).not.toHaveBeenCalled()
  await show(true, true)
  const gate = dialogs()[1]!
  expect(document.activeElement).toBe(button(gate, "Sign in"))
  await key("Escape")
  button(dialogs()[0]!, "Resubscribe").focus()
  expect(document.activeElement).toBe(button(gate, "Sign in"))
  await backdrop(gate)
  expect(close).not.toHaveBeenCalled()
  const clerk = document.body.appendChild(document.createElement("input"))
  clerk.focus()
  expect(document.activeElement).toBe(clerk)
  expect(await key("Escape")).toBe(false)
  clerk.remove()
  await show(true)
  await key("Escape")
  expect(close).toHaveBeenCalledTimes(1)
})

function failed(clientId: string, updatedAt: number): SyncEntityStatus {
  return { key: `tile:${clientId}`, entityType: "tile", clientId, opId: `op-${clientId}`, action: "upsert", state: "error", error: "Offline", updatedAt }
}

test.each(["Keep locally", "Discard local change"])("%s requires consent for the selected operation across sync updates", async (label) => {
  const keep = mock(async () => {})
  const discard = mock(async () => {})
  const first = failed("a", 2)
  const second = failed("b", 1)
  const refresh = (other: SyncEntityStatus) => useStore.setState({
    syncEntityStatuses: new Map([[first.key, first], [other.key, other]]),
    keepSyncOperationLocal: keep, discardSyncOperation: discard,
  })
  refresh(second)
  await act(() => root.render(<SyncStatusDot entities={[{ entityType: "tile", id: 1, clientId: "a" }, { entityType: "tile", id: 2, clientId: "b" }]} />))
  const trigger = host.querySelector("button")!
  await click(trigger)
  const parent = dialogs()[0]!
  const action = button(parent, label, 1)
  await click(action)
  const confirmation = dialogs()[1]!
  expect(document.activeElement).toBe(button(confirmation, "Cancel"))
  expect(document.getElementById(confirmation.getAttribute("aria-labelledby")!)?.textContent).toContain("?")
  expect(document.getElementById(confirmation.getAttribute("aria-describedby")!)?.textContent).toContain(label === "Keep locally" ? "stop retrying" : "cannot be undone")
  await key("Escape")
  expect(dialogs()).toHaveLength(1)
  expect(document.activeElement).toBe(action)
  await click(action)
  await backdrop(dialogs()[1]!)
  expect(dialogs()).toHaveLength(1)
  await click(action)
  await act(() => refresh({ ...second, opId: "replacement" }))
  expect(parent.contains(document.activeElement)).toBe(true)
  expect(dialogs()).toHaveLength(1)
  expect(keep).not.toHaveBeenCalled()
  expect(discard).not.toHaveBeenCalled()

  await click(button(parent, label, 1))
  await act(() => refresh({ ...second, opId: "replacement", updatedAt: 3 }))
  await click(button(dialogs()[1]!, label))
  expect(keep.mock.calls).toEqual(label === "Keep locally" ? [["replacement"]] : [])
  expect(discard.mock.calls).toEqual(label === "Discard local change" ? [["replacement"]] : [])
  expect(dialogs()).toHaveLength(0)
  expect(document.activeElement).toBe(trigger)
})

test("unsynced sign-out ignores the backdrop and locks cancellation while syncing", async () => {
  await syncDb.outbox.put({
    opId: "pending", entityType: "tile", clientId: "tile", serverId: null, action: "upsert", payload: {},
    status: "pending", attemptCount: 0, nextAttemptAt: 0, createdAt: 1, updatedAt: 1,
  })
  const sync = Promise.withResolvers<void>()
  useStore.setState({ syncNow: () => sync.promise })
  await act(() => root.render(<SignOutSection />))
  const trigger = button(host, "Sign out")
  await click(trigger)
  for (let i = 0; i < 50 && !dialogs().length; i++) await act(() => Bun.sleep(5))
  const panel = dialogs()[0]!
  expect(panel.parentElement!.parentElement).toBe(document.body)
  await backdrop(panel)
  await click(button(panel, "Review changes"))
  expect(panel.textContent).toContain("Save tile")
  await click(button(panel, "Sync, then sign out"))
  await key("Escape")
  expect(dialogs()).toHaveLength(1)
  await act(async () => { sync.reject(new Error("Offline")) })
  await key("Escape")
  expect(dialogs()).toHaveLength(0)
  expect(document.activeElement).toBe(trigger)
  expect(signOut).not.toHaveBeenCalled()
  expect(await syncDb.outbox.count()).toBe(1)
})
