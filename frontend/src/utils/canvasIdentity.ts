import type { Canvas } from "../types"
import { optimisticIdentityKey } from "./optimisticIdentity"

export function canvasIdentityKey(canvas: Pick<Canvas, "id" | "client_id" | "stableKey">) {
  return optimisticIdentityKey(canvas, "canvas")
}

export function isTemporaryCanvasId(id: number) {
  return id < 0
}
