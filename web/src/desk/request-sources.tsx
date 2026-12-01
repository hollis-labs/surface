import { createContext, useContext } from "react"
import type { BoundRequestSource } from "../sdk/requests"

/** Page-scoped registration: unmounting/replacing a page cannot leak contributions to another. */
export const RequestSourcesContext = createContext<readonly BoundRequestSource[]>([])
export const useRequestSources = () => useContext(RequestSourcesContext)
