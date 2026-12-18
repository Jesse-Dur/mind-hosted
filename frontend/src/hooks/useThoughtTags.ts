import { useEffect, useState } from "react"
import { useStore } from "../store"
import type { Thought } from "../types"

export function useThoughtTags(thought: Thought) {
  const [tags, setTags] = useState(thought.tags)
  useEffect(() => setTags(thought.tags), [thought.tags])

  async function updateTags(next: string[]) {
    setTags(next)
    try {
      await useStore.getState().updateThoughtTags(thought.id, next)
    } catch (error) {
      // A newer edit or a sync update may already have replaced this one.
      setTags((current) => current === next ? thought.tags : current)
      console.error(error)
    }
  }

  function removeTag(tag: string) {
    void updateTags(tags.filter((item) => item !== tag))
  }

  return { tags, updateTags, removeTag }
}
