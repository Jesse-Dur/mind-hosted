import { serverClientId } from "./ids"
import { syncEntityKey } from "./status"
import { SYNC_STATE_LABEL } from "./statusPresentation"
import type { SyncActivityRecord, SyncActivityState, SyncEntityStatus, SyncEntityType, SyncVisualState } from "./types"

export type SyncStatusSource = {
  entities: readonly { entityType: SyncEntityType; id: number; clientId?: string | null }[]
  activity?: SyncActivityRecord
  fallbackState?: SyncActivityState
}

const STATE_PRIORITY: Record<SyncVisualState, number> = {
  synced: 0,
  pending: 1,
  local_only: 2,
  error: 3,
}

function activityStatuses(activity: SyncActivityRecord): SyncEntityStatus[] {
  if (activity.state === "discarded" || activity.state === "synced") return []
  return [{
    key: `operation:${activity.opId}`,
    entityType: activity.entityType,
    clientId: activity.clientId,
    state: activity.state,
    opId: activity.opId,
    action: activity.action,
    error: activity.error,
    updatedAt: activity.updatedAt,
  }]
}

export function selectEntitySyncStatus(
  statusMap: ReadonlyMap<string, SyncEntityStatus>,
  { entities, activity, fallbackState }: SyncStatusSource,
) {
  // History represents one operation, even if its entity has newer changes.
  const statuses = activity ? activityStatuses(activity) : entities
    .map(({ entityType, id, clientId }) => statusMap.get(syncEntityKey(entityType, clientId ?? serverClientId(entityType, id))))
    .filter((status): status is SyncEntityStatus => Boolean(status))
    .sort((left, right) => STATE_PRIORITY[right.state] - STATE_PRIORITY[left.state] || right.updatedAt - left.updatedAt)
  const status = statuses.length ? statuses[0] : undefined
  const visibleState = activity?.state ?? status?.state ?? fallbackState
  const acknowledgementKey = visibleState === "synced"
    ? `${status?.key ?? activity?.opId ?? "fallback"}:${status?.updatedAt ?? activity?.updatedAt ?? 0}`
    : null

  return {
    statuses,
    visibleState,
    acknowledgementKey,
    label: visibleState ? SYNC_STATE_LABEL[visibleState] : undefined,
    interactive: Boolean(status?.opId && (status.state === "error" || status.state === "local_only")),
  }
}
