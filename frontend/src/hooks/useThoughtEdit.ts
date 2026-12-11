import { useState, useRef } from "react"
import { useStore } from "../store"
import { findInWorkspace } from "../store/cacheHelpers"
import type { Thought } from "../types"
import { optimisticIdentityKey } from "../utils/optimisticIdentity"

export function useThoughtEdit(thought: Thought) {
  const [contentAtStart, setContentAtStart] = useState<string | null>(null)
  const originalContent = useRef<string | null>(null)

  function startEditing() {
    if (originalContent.current !== null) return
    originalContent.current = thought.content
    setContentAtStart(thought.content)
  }

  function finishEditing(text?: string) {
    const original = originalContent.current
    if (original === null) return
    originalContent.current = null
    setContentAtStart(null)

    const key = optimisticIdentityKey(thought, "thought")
    const { thoughts, thoughtCache, updateThoughtContent } = useStore.getState()
    const current = findInWorkspace(thoughts, thoughtCache, (item) => optimisticIdentityKey(item, "thought") === key)
    const next = text?.trim()
    if (current && next && next !== original.trim() && next !== current.content) {
      void updateThoughtContent(current.id, next)
      return next
    }
    return current?.content ?? thought.content
  }

  return { editing: contentAtStart !== null, content: contentAtStart ?? thought.content, startEditing, finishEditing }
}
