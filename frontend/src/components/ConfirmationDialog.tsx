import { useId } from "react"
import { createPortal } from "react-dom"
import { DialogFrame } from "./DialogFrame"

type ConfirmationDialogProps = {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  zIndex: number
  onClose: () => void
  onConfirm: () => void
}

export function ConfirmationDialog({ title, message, confirmLabel, danger, zIndex, onClose, onConfirm }: ConfirmationDialogProps) {
  const titleId = useId()
  const messageId = useId()
  return createPortal(
    <DialogFrame
      labelledBy={titleId}
      describedBy={messageId}
      onClose={onClose}
      suppressContextMenu
      backdropStyle={{ position: "fixed", inset: 0, zIndex, display: "grid", placeItems: "center", background: "rgba(0,0,0,.38)", padding: 18 }}
      panelStyle={{ width: "min(410px,100%)", borderRadius: 14, background: "#fff", boxShadow: "0 20px 60px rgba(0,0,0,.2)", padding: 18, display: "flex", flexDirection: "column", gap: 14 }}
    >
      <h2 id={titleId} style={{ fontSize: 17, margin: 0 }}>{title}</h2>
      <p id={messageId} style={{ fontSize: 13, lineHeight: 1.45, color: "#666", margin: 0 }}>{message}</p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" onClick={onClose} style={{ border: "1px solid #ddd", borderRadius: 8, background: "#fff", color: "#444", padding: "8px 12px", fontWeight: 600 }}>Cancel</button>
        <button type="button" onClick={onConfirm} style={{ border: 0, borderRadius: 8, background: danger ? "#dc2626" : "#1a1a1a", color: "#fff", padding: "8px 12px", fontWeight: 650 }}>{confirmLabel}</button>
      </div>
    </DialogFrame>,
    document.body,
  )
}
