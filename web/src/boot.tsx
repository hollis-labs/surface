/**
 * Booting a Surface page: load the app's manifest and settings from its server, open the event
 * stream, then draw the desktop and the cards over it. Every app's page starts here, whether it is
 * built in this repository (main.tsx) or installs @hollis-labs/surface-page.
 */
import { type ReactNode, StrictMode, useEffect, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MarkdownExtensions } from "@/components/ui/markdown"
import { AuthGate } from "./auth/gate"
import { registerCard } from "./cards/renderers"
import { CardHost } from "./cards/views"
import { CiteDrawer } from "./cite/record.tsx"
import { citeKindOptions, citeKindsChanged, initCite, registry, watchCiteConfig } from "./cite/store.ts"
import { CiteFloat } from "./cite/terminal.tsx"
import { useCiteMarkdownExtensions } from "./cite/ui.tsx"
import { coreWeb } from "./desk/coreViews"
import { Desktop, type DesktopProps } from "./desk/Desktop"
import { moduleApi } from "./desk/moduleApi"
import { setAppMeta } from "./desk/navGroups"
import { followLinkHistory, openFromLocation } from "./desk/openLink"
import { RequestSourcesContext } from "./desk/request-sources"
import { useSettlement } from "./desk/settlement"
import { app, desk, loadManifest } from "./desk/store"
import { UpdateNotice } from "./desk/UpdateNotice"
import { installMetadata, selectedModules } from "./metadata.ts"
import { installSaveTargets } from "./sdk/objectActions"
import { type BoundRequestSource, bindRequestSources } from "./sdk/requests"
import { call, connect, loadSettings } from "./sdk/runtime"
import type { AppMeta, ModuleWeb } from "./sdk/types"

let appMetaSeen: AppMeta | undefined

export interface PageProps {
  /** Use one focused work area with a view-supplied header, or the default tabbed desktop. */
  shell?: DesktopProps["shell"]
  /** The views compiled into this app's page, by module id. */
  modules: Record<string, ModuleWeb>
  /** Views of the core's own (`surface/*`) to add, such as the Components window from ./gallery. */
  core?: ModuleWeb["views"]
  /**
   * The app's name and title (the generated module list exports them as `app`), for the
   * sign-in screens of an app with sign-in, which draw before the server says who it is.
   * Default: the document's title.
   */
  app?: { name: string; title: string }
  /**
   * The app's metadata (the generated module list exports it as `meta`): the view opened on an
   * empty desk, the app's menu, and its developer-only views. Without it the page keeps its default
   * menu and opens no home.
   */
  meta?: AppMeta
}

/** The whole page: a loading state until the server answers, then the desktop and the cards. */
export function Page({ modules, core, meta, shell }: PageProps) {
  // Before the first draw, so the desk's first menu is already the app's.
  if (appMetaSeen !== meta) {
    appMetaSeen = meta
    setAppMeta(meta)
  }
  const [composition, setComposition] = useState<Record<string, ModuleWeb>>({})
  const settlement = useSettlement()
  const [ready, setReady] = useState(false)
  const [requestSources, setRequestSources] = useState<BoundRequestSource[]>([])
  const [error, setError] = useState("")
  const citeExtensions = useCiteMarkdownExtensions()
  useEffect(() => {
    let live = true
    let removeTargets = () => {}
    let removeMetadata = () => {}
    const stopCite = watchCiteConfig()
    setReady(false)
    setError("")
    Promise.all([loadManifest(), loadSettings(), initCite()])
      .then(() => {
        if (!live) return
        const selected = selectedModules(modules, app().modules)
        // Bind before installation so an invalid Requests contribution cannot leave metadata installed.
        const sources = bindRequestSources(selected, Object.keys(selected), moduleApi)
        removeMetadata = installMetadata(selected, registry, citeKindOptions, {
          register: (kind, version, render) => registerCard(kind, version, (props) => render(props) as ReactNode),
          api: moduleApi,
          desk,
          draw: (Component, props) => <Component {...props} />,
        })
        removeTargets = installSaveTargets(selected, moduleApi)
        setComposition(selected)
        setRequestSources(sources)
        citeKindsChanged()
        connect()
        setReady(true)
        // A link to one item (/o/<kind>/<id>, or a legacy ?cite=) opens it in front.
        followLinkHistory()
        void openFromLocation().catch(() => {})
        void call("POST", "/api/events", { topic: "page.ready", data: {} }).catch(() => {})
      })
      .catch((err: Error) => live && setError(err.message))
    return () => {
      live = false
      removeTargets()
      removeMetadata()
      citeKindsChanged()
      stopCite()
    }
  }, [modules])
  if (error)
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        The app's server did not answer: {error}
      </div>
    )
  if (!ready) return <div className="grid h-full place-items-center text-muted-foreground">…</div>
  // References in every Markdown on the page are chips (web/src/cite). The value changes only
  // when the Cite config file does, so the blocks are not redrawn otherwise.
  return (
    <RequestSourcesContext.Provider value={requestSources}>
      <MarkdownExtensions value={citeExtensions}>
        <Desktop
          shell={shell}
          modules={{ ...composition, surface: { ...coreWeb, views: { ...coreWeb.views, ...core } } }}
        />
        <CardHost />
        <UpdateNotice />
        {Object.entries(composition).map(([id, m]) => {
          const Overlay = m.overlay
          return Overlay ? <Overlay key={id} api={moduleApi(id)} settlement={settlement} /> : null
        })}
        <CiteDrawer />
        <CiteFloat />
      </MarkdownExtensions>
    </RequestSourcesContext.Provider>
  )
}

/** Draw the page into an element (by default `#root`). */
export function mountPage(props: PageProps, element: Element | null = document.getElementById("root")): Root {
  if (!element) throw new Error("mountPage: no element to draw into (#root not found)")
  const root = createRoot(element)
  const title = props.app?.title ?? document.title
  const name = props.app?.name ?? title.toLowerCase().split(/\s+/)[0]
  // With sign-in (surface.yaml auth: identity) nothing of the desk loads until someone has
  // signed in; without it the gate renders the page at once.
  root.render(
    <StrictMode>
      <AuthGate name={name} title={title}>
        <Page {...props} />
      </AuthGate>
    </StrictMode>,
  )
  return root
}
