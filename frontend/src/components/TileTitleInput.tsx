import { useRef, useState, type ComponentProps } from "react"
import { useStore } from "../store"
import { findInWorkspace } from "../store/cacheHelpers"
import type { Tile } from "../types"
import { optimisticIdentityKey } from "../utils/optimisticIdentity"

type Props = Pick<ComponentProps<"input">, "style" | "onMouseDown" | "onScroll"> & {
  tile: Tile
  onEditingChange?: (editing: boolean) => void
  finishOnTab?: boolean
  trimTitle?: boolean
}

export function TileTitleInput({ tile, onEditingChange, finishOnTab, trimTitle, ...inputProps }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const originalTitle = useRef<string | null>(null)
  const tileKey = optimisticIdentityKey(tile, "tile")

  function finishEditing(value: string) {
    const original = originalTitle.current
    originalTitle.current = null
    setDraft(null)
    onEditingChange?.(false)
    if (original === null) return

    const title = trimTitle ? value.trim() : value
    if (title === (trimTitle ? original.trim() : original) || (trimTitle && !title)) return

    const { tiles, tileCache, updateTile } = useStore.getState()
    const current = findInWorkspace(tiles, tileCache, (item) => optimisticIdentityKey(item, "tile") === tileKey)
    if (current && current.title !== title) void updateTile(current.id, { title })
  }

  return (
    <input
      aria-label="Tile title"
      {...inputProps}
      value={draft ?? tile.title}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onFocus={() => {
        originalTitle.current = tile.title
        setDraft(tile.title)
        onEditingChange?.(true)
      }}
      onBlur={(event) => finishEditing(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === "Escape") {
          originalTitle.current = null
          event.currentTarget.blur()
        } else if (event.key === "Enter" || (event.key === "Tab" && finishOnTab)) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}
