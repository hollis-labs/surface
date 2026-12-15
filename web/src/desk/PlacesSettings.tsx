import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { IconButton } from "@/components/ui/icon-button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Text } from "@/components/ui/text"
import { addPlace, Icon, removePlace, usePlaces } from "../sdk"

export function PlacesSettings() {
  const places = usePlaces()
  const [kind, setKind] = useState<"local" | "remote">("local")
  const [name, setName] = useState("")
  const [host, setHost] = useState("")
  const [path, setPath] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit() {
    const trimmedPath = path.trim()
    const trimmedHost = kind === "remote" ? host.trim() : ""
    if (!trimmedPath || (kind === "remote" && !trimmedHost)) return
    setBusy(true)
    setError("")
    try {
      await addPlace({
        name: name.trim() || undefined,
        host: trimmedHost || undefined,
        path: trimmedPath,
      })
      setName("")
      setHost("")
      setPath("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add place.")
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    setBusy(true)
    setError("")
    try {
      await removePlace(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove place.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Add a place</CardTitle>
          <CardDescription>
            Register a local folder or SSH remote folder. Modules that use Places share this list and its safety guard.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Tabs value={kind} onValueChange={(v) => setKind(v === "remote" ? "remote" : "local")}>
            <TabsList aria-label="Place kind">
              <TabsTrigger value="local">Local folder</TabsTrigger>
              <TabsTrigger value="remote">SSH remote</TabsTrigger>
            </TabsList>
            <TabsContent value="local" className="pt-2">
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit()
                }}
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    aria-label="Place name"
                    placeholder="Name (optional, e.g. Notes)"
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Input
                    aria-label="Local folder path"
                    placeholder="/srv/projects or ~/Documents"
                    required
                    value={path}
                    disabled={busy}
                    onChange={(e) => setPath(e.target.value)}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={busy || !path.trim()}>
                    <Icon name="folder-plus" size={14} /> Add local place
                  </Button>
                </div>
              </form>
            </TabsContent>
            <TabsContent value="remote" className="pt-2">
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit()
                }}
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Input
                    aria-label="Remote place name"
                    placeholder="Name (optional)"
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <Input
                    aria-label="SSH host"
                    placeholder="SSH host (e.g. devbox)"
                    required
                    value={host}
                    disabled={busy}
                    onChange={(e) => setHost(e.target.value)}
                  />
                  <Input
                    aria-label="Remote folder path"
                    placeholder="/srv/notes or ~/docs"
                    required
                    value={path}
                    disabled={busy}
                    onChange={(e) => setPath(e.target.value)}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={busy || !host.trim() || !path.trim()}>
                    <Icon name="server" size={14} /> Add SSH place
                  </Button>
                </div>
              </form>
            </TabsContent>
          </Tabs>
          {error && (
            <p role="alert" className="type-label text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Registered places</CardTitle>
          <CardDescription>
            Removing a place unregisters it from the app without touching files on disk.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {places.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No places yet</EmptyTitle>
                <EmptyDescription>Add a local folder or SSH host above so modules can share it.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            places.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Icon name={p.remote ? "server" : "folder"} size={14} className="shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Text variant="chrome">{p.name}</Text>
                      <Badge variant="outline">{p.id}</Badge>
                      {p.remote && p.host && <Badge variant="secondary">{p.host}</Badge>}
                    </div>
                    <Text variant="meta" tone="muted" className="block truncate">
                      {p.remote && p.host ? `${p.host}:${p.path}` : p.path}
                    </Text>
                  </div>
                </div>
                <IconButton
                  variant="chrome-icon"
                  size="icon-xs"
                  label={`Remove ${p.name}`}
                  disabled={busy}
                  icon={<Icon name="trash" size={13} />}
                  onClick={() => void remove(p.id)}
                />
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
