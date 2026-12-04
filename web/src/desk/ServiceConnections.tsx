import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Text } from "@/components/ui/text"

type Service = {
  name: string
  audience: string
  base_url: string
  scopes: { id: string; description: string; default: boolean }[]
}
type Target = { name: string; status: string }

export function ServiceConnections() {
  const [targets, setTargets] = useState<Target[] | null>(null)
  const [url, setURL] = useState("")
  const [service, setService] = useState<Service | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const response = await fetch("/api/connections", { signal: controller.signal })
      if ([401, 403, 404].includes(response.status)) return
      if (!response.ok) throw new Error("Could not load service connections.")
      if (!response.headers.get("content-type")?.includes("application/json")) return
      const list = await response.json()
      if (Array.isArray(list)) setTargets(list)
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError("Could not load service connections.")
    })
    return () => controller.abort()
  }, [])

  async function discover() {
    setService(null)
    setError("")
    setLoading(true)
    try {
      const response = await fetch("/api/connections/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({ url: url.trim() }),
      })
      if (!response.ok) throw new Error("Could not discover a service at that URL.")
      setService(await response.json())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Discovery failed.")
    } finally {
      setLoading(false)
    }
  }

  if (targets === null && !error) return null
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Service connections</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {targets?.map((target) => (
          <Text key={target.name}>
            {target.name} · {target.status}
          </Text>
        ))}
        {targets && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void discover()
            }}
          >
            <Input
              aria-label="Service URL"
              placeholder="Service URL"
              type="url"
              required
              value={url}
              className="min-w-0 flex-1"
              disabled={loading}
              onChange={(e) => {
                setURL(e.target.value)
                setService(null)
                setError("")
              }}
            />
            <Button type="submit" size="sm" disabled={!url.trim() || loading}>
              {loading ? "Discovering…" : "Discover service"}
            </Button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {service && (
          <section aria-label="Discovered service">
            <CardTitle>{service.name}</CardTitle>
            <CardDescription>{service.base_url}</CardDescription>
            <ul className="mt-2 space-y-2">
              {service.scopes.map((scope) => (
                <li key={scope.id}>
                  <Text>
                    {scope.id}
                    {scope.default ? " · Default" : ""}
                  </Text>
                  <CardDescription>{scope.description}</CardDescription>
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  )
}
