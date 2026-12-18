import type { ComponentType, ReactNode } from "react"

/** The module supplies a discriminated union of data-only block definitions.
 * Runtime state and permission-checked actions live in the separate context. */
export type BlockNode<Spec extends { kind: string }> = Spec & {
  readonly id: string
  readonly children?: readonly BlockNode<Spec>[]
}

type BlockProps<Spec extends { kind: string }, Context> = {
  block: BlockNode<Spec>
  context: Context
  children: ReactNode
}

/** Local to the host. A layout can select only the kinds its host registered. */
export type BlockRegistry<Spec extends { kind: string }, Context> = {
  [Kind in Spec["kind"]]: ComponentType<BlockProps<Extract<Spec, { kind: Kind }>, Context>>
}

/** Render without introducing DOM wrappers. A bounded, pre-render walk rejects
 * invalid layouts before any of their components mount. IDs identify instances,
 * so the same kind can be used more than once with different sources. */
export function BlockTree<Spec extends { kind: string }, Context>({
  nodes,
  registry,
  context,
}: {
  nodes: readonly BlockNode<Spec>[]
  registry: BlockRegistry<Spec, Context>
  context: Context
}) {
  const ids = new Set<string>()
  function render(nodes: readonly BlockNode<Spec>[], depth: number): ReactNode {
    if (depth > 16) throw new Error("Block tree exceeds 16 levels")
    return nodes.map((block) => {
      // A cyclic reference necessarily revisits its own instance ID.
      if (!block.id || ids.has(block.id)) throw new Error(`Missing or repeated block ID: ${block.id}`)
      ids.add(block.id)
      if (!Object.hasOwn(registry, block.kind)) throw new Error(`Unknown block kind: ${block.kind}`)
      // Indexing the registry by this node's own discriminant keeps the pair correlated.
      const Component = registry[block.kind as Spec["kind"]] as ComponentType<BlockProps<Spec, Context>>
      return (
        <Component key={block.id} block={block} context={context}>
          {block.children?.length ? render(block.children, depth + 1) : null}
        </Component>
      )
    })
  }
  return <>{render(nodes, 1)}</>
}

/** Bind both columns to one registry and one edition. The host supplies the
 * grid so it can preserve article landmarks, responsive placement and paint. */
export function BlockColumns<Spec extends { kind: string }, Context>({
  main,
  side,
  registry,
  context,
  children,
}: {
  main: readonly BlockNode<Spec>[]
  side: readonly BlockNode<Spec>[]
  registry: BlockRegistry<Spec, Context>
  context: Context
  children: (main: ReactNode, side: ReactNode) => ReactNode
}) {
  const column = (nodes: readonly BlockNode<Spec>[]) => (
    <BlockTree<Spec, Context> nodes={nodes} registry={registry} context={context} />
  )
  return <>{children(column(main), column(side))}</>
}
