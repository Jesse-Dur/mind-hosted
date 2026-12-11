import { serverClientId } from "../sync/ids"
import type { SyncEntityType } from "../sync/types"

type OptimisticEntity = {
  id: number
  stableKey?: string
  client_id?: string | null
}

export function isTemporaryId(id: number) {
  return id < 0
}

export function optimisticIdentityKey(entity: OptimisticEntity, prefix: SyncEntityType) {
  // Optimistic entities swap their temporary id for a server id; stable keys
  // keep React from remounting editable UI during that handoff.
  // Legacy entities also need the same key before and after receiving a client ID.
  return entity.stableKey ?? `${prefix}-${entity.client_id || serverClientId(prefix, entity.id)}`
}
