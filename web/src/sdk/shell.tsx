import { type ComponentProps, createContext, type ReactNode, type Ref, useContext } from "react"

/** The desktop supplies controls to the view so the header inherits its theme and layout. */
export const ShellContext = createContext<{
  toolbar: Ref<HTMLDivElement>
  indicators: ReactNode
  account: (onNavigate?: () => void) => ReactNode
} | null>(null)

/** A single-work-area view can own the app bar while mounted. Outside that shell this
 * remains an ordinary local header. The app supplies its identity and principal actions. */
export function ShellHeader({ children, ...props }: ComponentProps<"header">) {
  const shell = useContext(ShellContext)
  return (
    <header data-slot={shell ? "app-frame-bar" : undefined} {...props}>
      {children}
      {shell?.indicators}
      {shell && <div className="contents" ref={shell.toolbar} />}
    </header>
  )
}

/** Put the desktop's commands in a view's own account popover. Close its host when
 * the user leaves for a system view or the command palette. */
export function ShellAccount({ onNavigate }: { onNavigate?: () => void }) {
  const shell = useContext(ShellContext)
  return shell?.account(onNavigate) ?? null
}
