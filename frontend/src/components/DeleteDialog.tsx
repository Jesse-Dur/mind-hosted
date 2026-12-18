import { ConfirmationDialog } from "./ConfirmationDialog"

export function DeleteDialog({ title, message, deleteLabel, onClose, onDelete }: { title: string; message: string; deleteLabel: string; onClose: () => void; onDelete: () => void }) {
  return <ConfirmationDialog title={title} message={message} confirmLabel={deleteLabel} onClose={onClose} onConfirm={onDelete} danger zIndex={240} />
}
