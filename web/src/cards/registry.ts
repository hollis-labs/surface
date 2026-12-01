import { createCardRegistry } from "@hollis-labs/surface-cards"
import type { CardRenderer } from "./renderers"

export const cardRegistry = createCardRegistry<CardRenderer>()
export const registerCard = (kind: string, version: string, component: CardRenderer) =>
  cardRegistry.register(kind, version, component)
