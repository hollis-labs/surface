import { call, listPlaces } from "./runtime"
import type { Place } from "./types"

export { listPlaces }

/** Register a local folder or SSH remote folder as a shared Place. */
export const addPlace = (p: { id?: string; name?: string; path: string; host?: string }) =>
  call<Place>("POST", "/api/places", p)

/** Unregister a Place by id. Files on disk are left untouched. */
export const removePlace = (id: string) => call<void>("DELETE", `/api/places/${encodeURIComponent(id)}`)
