import { useEffectEvent, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react"

type Layer = { panel: HTMLElement; zIndex: number; opener: Element | null }
const layers: Layer[] = []

function topLayer() {
  return layers[layers.length - 1]
}

function tabStops(panel: HTMLElement) {
  const controls = panel.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex], [contenteditable=true]")
  return [...controls].filter((control) =>
    control.tabIndex >= 0 && !control.matches(":disabled, input[type=hidden], input[type=radio]:not(:checked)") &&
    !control.closest('[hidden], [inert], [aria-hidden="true"]')
  )
}

function enter(panel: HTMLElement) {
  const target = tabStops(panel)[0] ?? panel
  target.focus({ preventScroll: true })
}

type FocusOptions = {
  zIndex: number
  onEscape?: () => void
  allowExternalPortal?: boolean
}

export function useDialogFocus({ zIndex, onEscape, allowExternalPortal = false }: FocusOptions) {
  const ref = useRef<HTMLElement>(null)
  const escape = useEffectEvent(() => onEscape?.())

  useLayoutEffect(() => {
    const panel = ref.current!
    const layer = { panel, zIndex, opener: document.activeElement }
    layers.push(layer)
    // A delayed billing notice can mount behind an already open plans dialog.
    layers.sort((a, b) => a.zIndex - b.zIndex ||
      (a.panel.compareDocumentPosition(b.panel) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))

    function inExternalPortal(event: Event) {
      return allowExternalPortal && event.target instanceof HTMLElement && event.target !== document.body &&
        !event.target.closest("#root") && !layers.some(({ panel }) => event.composedPath().includes(panel))
    }

    function keyDown(event: KeyboardEvent) {
      if (layer !== topLayer() || event.defaultPrevented || event.isComposing) return
      if (inExternalPortal(event)) return
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) escape()
      } else if (event.key === "Tab") {
        const stops = tabStops(panel)
        const first = stops[0] ?? panel
        const last = stops[stops.length - 1] ?? panel
        const active = document.activeElement
        if (active === (event.shiftKey ? first : last) || active === panel || !panel.contains(active)) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target.focus()
        }
      }
    }

    function focusIn(event: FocusEvent) {
      if (layer === topLayer() && !event.composedPath().includes(panel) && !inExternalPortal(event)) enter(panel)
    }

    window.addEventListener("keydown", keyDown, true)
    document.addEventListener("focusin", focusIn)
    if (layer === topLayer()) enter(panel)
    return () => {
      window.removeEventListener("keydown", keyDown, true)
      document.removeEventListener("focusin", focusIn)
      const wasTop = layer === topLayer()
      layers.splice(layers.indexOf(layer), 1)
      // If a parent disappears with its confirmation, keep the original opener.
      for (const other of layers) {
        if (panel.contains(other.opener)) other.opener = layer.opener
      }
      if (!wasTop) return
      const next = topLayer()
      if (layer.opener instanceof HTMLElement && layer.opener.isConnected && (!next || next.panel.contains(layer.opener))) {
        layer.opener.focus({ preventScroll: true })
      }
      // React may remove or disable the opener later in this same commit.
      if (next) queueMicrotask(() => {
        if (topLayer() === next && !next.panel.contains(document.activeElement)) enter(next.panel)
      })
    }
  }, [zIndex, allowExternalPortal])

  return ref
}

type DialogFrameProps = {
  children: ReactNode
  backdropStyle: CSSProperties & { zIndex: number }
  panelStyle: CSSProperties
  onClose?: () => void
  closeOnBackdrop?: boolean
  describedBy?: string
  suppressContextMenu?: boolean
} & ({ label: string; labelledBy?: never } | { label?: never; labelledBy: string })

export function DialogFrame({ children, backdropStyle, panelStyle, onClose, closeOnBackdrop = true, label, labelledBy, describedBy, suppressContextMenu }: DialogFrameProps) {
  const ref = useDialogFocus({ zIndex: backdropStyle.zIndex, onEscape: onClose })
  return (
    <div
      role="presentation"
      style={backdropStyle}
      onPointerDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.composedPath()[0] !== event.currentTarget) return
        event.preventDefault()
        if (closeOnBackdrop && topLayer()?.panel === ref.current) onClose?.()
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={suppressContextMenu ? (event) => { event.preventDefault(); event.stopPropagation() } : undefined}
    >
      <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy} style={panelStyle}>
        {children}
      </section>
    </div>
  )
}
