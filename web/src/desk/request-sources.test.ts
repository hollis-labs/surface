import assert from "node:assert/strict"
import test from "node:test"
import { bindRequestSources, type RequestSourceContext, type RequestSourceDefinition } from "../sdk/requests.ts"
import type { ModuleWeb } from "../sdk/types.ts"
import { moduleApi } from "./moduleApi.ts"

const signal = () => new AbortController().signal
const fixture = (id: string, create: RequestSourceDefinition["create"]): RequestSourceDefinition => ({
  id,
  name: id,
  categories: ["approval"],
  changeTopics: ["fixture.changed"],
  create,
})
const context = (module: string): RequestSourceContext => ({
  api: moduleApi(module),
  desk: {} as RequestSourceContext["desk"],
  getSetting: () => undefined,
  notify: () => {},
})

test("core-only and unselected compiled contributions never acquire an optional module API", () => {
  const source = fixture("requests", () => {
    throw Error("must not instantiate")
  })
  const modules: Record<string, ModuleWeb> = { optional: { views: {}, requestSources: [source] } }
  const forbidden = () => {
    throw Error("must not bind")
  }
  assert.deepEqual(bindRequestSources({}, ["optional"], forbidden), [])
  assert.deepEqual(bindRequestSources(modules, [], forbidden), [])
  assert.deepEqual(bindRequestSources(modules, ["surface"], forbidden), [])
})

test("registered source load and action use owning API and forward abort; source keys are module qualified", async (t) => {
  const calls: { path: string; method: string; signal?: AbortSignal | null }[] = []
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    calls.push({ path, method: options.method ?? "", signal: options.signal })
    return Response.json([])
  })
  const source = fixture("requests", ({ api }) => ({
    Renderer: () => null,
    load: async (signal) => {
      await api.get("pending", { signal })
      return [
        {
          id: "fixture:1",
          category: "approval",
          title: "Fixture",
          agent: "Agent",
          ageText: "",
          done: false,
          actions: [
            {
              id: "answer",
              label: "Answer",
              run: async () => {
                await api.post("answer", { id: 1 })
              },
            },
          ],
        },
      ]
    },
  }))
  const [bound] = bindRequestSources({ fixture: { views: {}, requestSources: [source] } }, ["fixture"], moduleApi)
  assert.equal(bound.key, "fixture:requests")
  const session = bound.create({ ...context("surface"), api: bound.api })
  const abort = signal()
  const [item] = await session.load(abort)
  await item.actions[0].run()
  assert.deepEqual(
    calls.map(({ path, method }) => ({ path, method })),
    [
      { path: "/api/m/fixture/pending", method: "GET" },
      { path: "/api/m/fixture/answer", method: "POST" },
    ],
  )
  assert.equal(calls[0].signal, abort)
})
