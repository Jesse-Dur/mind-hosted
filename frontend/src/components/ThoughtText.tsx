import type { ComponentPropsWithRef } from "react"
import type { useThoughtEdit } from "../hooks/useThoughtEdit"

type Props = Pick<ComponentPropsWithRef<"span">, "ref" | "style" | "onMouseDown" | "onPointerDown" | "onPointerUp" | "onPointerCancel" | "onClick"> & {
  editor: ReturnType<typeof useThoughtEdit>
}

export function ThoughtText({ editor, ...spanProps }: Props) {
  function finish(node: HTMLSpanElement, text?: string) {
    const content = editor.finishEditing(text)
    if (content !== undefined && content !== node.textContent) node.textContent = content
  }

  return (
    <span
      {...spanProps}
      contentEditable={editor.editing || undefined}
      suppressContentEditableWarning
      onBlur={(event) => finish(event.currentTarget, event.currentTarget.textContent ?? "")}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === "Enter") {
          event.preventDefault()
          event.currentTarget.blur()
        } else if (event.key === "Escape") {
          finish(event.currentTarget)
          event.currentTarget.blur()
        }
      }}
    >{editor.content}</span>
  )
}
