import { describe, expect, test } from "bun:test"
import { selectEntitySyncStatus } from "./entitySyncStatus"
import { syncIndicatorKind, syncStateColor } from "./statusPresentation"
import type { SyncActivityRecord, SyncEntityStatus, SyncVisualState } from "./types"

describe("sync status presentation", () => {
  test("uses a spinner while local work is waiting and unwinds the same neutral spinner after acknowledgement", () => {
    expect(syncIndicatorKind("pending")).toBe("spinner")
    expect(syncIndicatorKind("synced")).toBe("synced_exit")
  })

  test("uses a soft error treatment and retains local-only as a distinct state", () => {
    expect(syncIndicatorKind("error")).toBe("error")
    expect(syncIndicatorKind("local_only")).toBe("local_only")
    expect(syncStateColor("error")).toBe("#c47f7f")
  })
})

describe("entity sync status selection", () => {
  function thought(clientId: string, state: SyncVisualState, updatedAt: number): SyncEntityStatus {
    return {
      key: `thought:${clientId}`, entityType: "thought", clientId, state, updatedAt,
      opId: state === "synced" ? null : `op-${clientId}`, action: "upsert", error: null,
    }
  }

  test("orders a tile and its thoughts by priority, newest first within each state", () => {
    const tile: SyncEntityStatus = {
      key: "tile:tile:server:1", entityType: "tile", clientId: "tile:server:1",
      state: "local_only", updatedAt: 30, opId: "tile-op", action: "upsert", error: null,
    }
    const pending = thought("pending", "pending", 40)
    const synced = thought("thought:server:3", "synced", 50)
    const older = thought("older", "error", 10)
    const newer = thought("newer", "error", 20)
    const map = new Map([pending, tile, older, synced, newer].map(status => [status.key, status]))
    const result = selectEntitySyncStatus(map, {
      entities: [
        { entityType: "tile", id: 1, clientId: null },
        { entityType: "thought", id: 2, clientId: "pending" },
        { entityType: "thought", id: 3 },
        { entityType: "thought", id: 4, clientId: "older" },
        { entityType: "thought", id: 5, clientId: "newer" },
        { entityType: "thought", id: 6 },
      ],
      fallbackState: "synced",
    })
    expect(result.statuses).toEqual([newer, older, tile, pending, synced])
    expect(result).toMatchObject({ visibleState: "error", label: "Failed to sync", interactive: true, acknowledgementKey: null })
  })

  test("ties keep the supplied order and only the leading status can enable actions", () => {
    const first = { ...thought("first", "error", 10), opId: null }
    const second = thought("second", "error", 10)
    const result = selectEntitySyncStatus(new Map([[second.key, second], [first.key, first]]), {
      entities: [
        { entityType: "thought", id: 1, clientId: "first" },
        { entityType: "thought", id: 2, clientId: "second" },
      ],
    })
    expect(result.statuses).toEqual([first, second])
    expect(result.interactive).toBe(false)
  })

  test("History uses only its own operation, even when the same entity has a newer error", () => {
    const current = thought("draft", "error", 10)
    const map = new Map([[current.key, current]])
    const entities = [{ entityType: "thought", id: 1, clientId: "draft" }] as const
    const activity: SyncActivityRecord = {
      opId: "previous", entityType: "thought", clientId: "draft", action: "delete",
      state: "local_only", summary: "Deleted", error: null, createdAt: 1, updatedAt: 2,
    }
    const select = (state: SyncActivityRecord["state"]) =>
      selectEntitySyncStatus(map, { entities, activity: { ...activity, state }, fallbackState: "error" })
    expect(select("local_only")).toMatchObject({
      label: "Only on this device", interactive: true,
      statuses: [{ key: "operation:previous", opId: "previous", action: "delete", state: "local_only" }],
    })
    expect(select("pending")).toMatchObject({ label: "Syncing", interactive: false })
    expect(select("synced")).toMatchObject({ label: "Synced", statuses: [], interactive: false, acknowledgementKey: "previous:2" })
    expect(select("discarded")).toMatchObject({ label: "Discarded", statuses: [], interactive: false, acknowledgementKey: null })
  })

  test("fallback labels never offer actions for a missing operation", () => {
    const entities = [{ entityType: "thought", id: 1 }] as const
    expect(selectEntitySyncStatus(new Map(), { entities })).toMatchObject({
      visibleState: undefined, label: undefined, statuses: [], interactive: false,
    })
    expect(selectEntitySyncStatus(new Map(), { entities, fallbackState: "error" })).toMatchObject({
      label: "Failed to sync", statuses: [], interactive: false,
    })
    expect(selectEntitySyncStatus(new Map(), { entities: [], fallbackState: "synced" })).toMatchObject({
      label: "Synced", acknowledgementKey: "fallback:0", interactive: false,
    })
  })

  test("a new acknowledgement for the same entity changes the spinner key", () => {
    const key = (updatedAt: number) => {
      const status = thought("draft", "synced", updatedAt)
      return selectEntitySyncStatus(new Map([[status.key, status]]), {
        entities: [{ entityType: "thought", id: 1, clientId: "draft" }],
      }).acknowledgementKey
    }
    expect(key(10)).toBe("thought:draft:10")
    expect(key(20)).toBe("thought:draft:20")
  })
})
