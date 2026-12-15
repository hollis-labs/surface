/**
 * Sign-in, for an app whose surface.yaml says `auth: identity` (Substrate's identity module).
 *
 * The session is an HttpOnly cookie the page never sees. What the page does:
 * - every same-origin /api and /mcp request carries `X-Requested-With` (the server refuses a
 *   cookie-authenticated write without it: a cross-site form cannot set it), and a 401 on one
 *   means the session ended, which sends the page back to sign-in (`onSignedOut`). That is a
 *   fetch wrapper installed once, so the agent panel, the palette, cards and every module's
 *   own fetch behave the same without each knowing;
 * - `whoami` tells sign-in on (and who) from sign-in off: the identity routes do not exist
 *   on an app without it.
 */

export interface Account {
  id: string
  username: string
  display_name: string
  email?: string
  role?: string
  scopes: string[]
  /** Two-step sign-in (TOTP) is on. */
  totp?: boolean
  /** The role needs a second factor the account lacks: until it has one, it can only enroll. */
  second_factor_required?: boolean
}

export interface SetupStatus {
  setup_required: boolean
  setup_over_http: boolean
  setup_link?: boolean
  /** Passkeys are on (a secure public_url); the page also needs a secure context. */
  passkeys?: boolean
}

/** The page's answer to "who is here". */
export type Whoami = { auth: "off" } | { auth: "identity"; account: Account | null }

const SIGNED_OUT = "surface:signed-out"

/** Routes that answer 401 for a wrong password rather than an ended session. */
const ANSWERS_401 = [
  "/api/login",
  "/api/setup",
  "/api/password",
  "/api/identity/totp",
  "/api/identity/totp/confirm",
  "/api/identity/totp/recovery-codes",
]

let installed = false
let activeAccount = ""
export const deskAccount = () => activeAccount

/** Installs the fetch wrapper (idempotent). */
export function installAuthFetch(): void {
  if (installed || typeof window === "undefined") return
  installed = true
  const base = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
    const ours =
      url.origin === window.location.origin && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/mcp"))
    if (!ours) return base(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (!headers.has("X-Requested-With")) headers.set("X-Requested-With", "XMLHttpRequest")
    if (activeAccount && !url.pathname.startsWith("/api/identity/")) headers.set("X-Surface-Account", activeAccount)
    const res = await base(input, { ...init, headers, credentials: "same-origin" })
    if (res.status === 401 && !ANSWERS_401.includes(url.pathname)) {
      window.dispatchEvent(new Event(SIGNED_OUT))
    }
    return res
  }
}

/** Calls fn when a request finds the session ended. Returns the function that stops it. */
export function onSignedOut(fn: () => void): () => void {
  window.addEventListener(SIGNED_OUT, fn)
  return () => window.removeEventListener(SIGNED_OUT, fn)
}

/** Who is here: sign-in off (no identity routes), signed out, or the account. */
export async function whoami(): Promise<Whoami> {
  const res = await fetch("/api/identity/profile")
  if (res.status === 404) return { auth: "off" }
  if (res.ok) {
    const account = (await res.json()) as Account
    if (activeAccount && activeAccount !== account.id) {
      // Clear the old desk, event subscribers and in-memory conversation state.
      window.location.reload()
      return { auth: "identity", account: null }
    }
    activeAccount = account.id
    return { auth: "identity", account }
  }
  if (res.status === 401 || res.status === 403) return { auth: "identity", account: null }
  throw new Error(`${res.status} ${res.statusText}`)
}

export class AuthError extends Error {
  readonly code: string
  readonly status: number
  readonly retryAfter: number | undefined
  constructor(message: string, code: string, status: number, retryAfter?: number) {
    super(message)
    this.code = code
    this.status = status
    this.retryAfter = retryAfter
  }
}

async function post<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const text = await res.text()
  let data: Record<string, unknown> = {}
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    /* plain text */
  }
  if (!res.ok) {
    const msg = String(data.message ?? data.error ?? `${res.status} ${res.statusText}`)
    const after = Number(res.headers.get("Retry-After") ?? "") || undefined
    throw new AuthError(msg, String(data.code ?? ""), res.status, after)
  }
  return data as T
}

export async function setupStatus(): Promise<SetupStatus> {
  const res = await fetch("/api/setup")
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as SetupStatus
}

/** Signs in. An account with two-step sign-in answers AuthError "totp_required" until code is sent. */
export const signIn = (username: string, password: string, code?: string) =>
  post<Account>("/api/login", code ? { username, password, code } : { username, password })

export const setUp = (input: { username: string; display_name: string; password: string; setup_token?: string }) =>
  post<Account>("/api/setup", input)

export const signOut = () => post<unknown>("/api/logout", {})

export const changePassword = (current: string, next: string) =>
  post<unknown>("/api/password", { current_password: current, new_password: next }, "PUT")

/** The setup token a setup link carries in its fragment (`/setup#t=setup_…`), or "". */
export function setupTokenFromURL(): string {
  const m = /(?:^#|&)t=(setup_[A-Za-z0-9_-]+)/.exec(window.location.hash)
  return m ? m[1] : ""
}

/** Drops the setup link from the address bar (and history) once it is spent or not wanted. */
export function clearSetupURL(): void {
  if (window.location.pathname === "/setup" || window.location.hash.includes("t=setup_")) {
    window.history.replaceState(null, "", "/")
  }
}

// ---- recovery links (<app> identity recover) ----

/** The token a recovery link carries in its fragment (`/recover#r=recover_…`), or "". */
export function recoverTokenFromURL(): string {
  const m = /(?:^#|&)r=(recover_[A-Za-z0-9_-]+)/.exec(window.location.hash)
  return m ? m[1] : ""
}

/** Drops the recovery link from the address bar. */
export function clearRecoverURL(): void {
  if (window.location.pathname === "/recover" || window.location.hash.includes("r=recover_")) {
    window.history.replaceState(null, "", "/")
  }
}

export interface RecoveryInfo {
  username: string
  display_name: string
  totp: boolean
  passkeys: number
  passkey_only: boolean
}

export const checkRecovery = (token: string) => post<RecoveryInfo>("/api/recover/check", { token })

export const recoverAccount = (input: {
  token: string
  new_password?: string
  clear_passkeys: boolean
  clear_totp: boolean
}) => post<Account>("/api/recover", input)

// ---- invites and users (administrators) ----

/** The invite code an invite link carries in its fragment (`/invite#c=invite_…`), or "". */
export function inviteCodeFromURL(): string {
  const m = /(?:^#|&)c=(invite_[A-Za-z0-9_-]+)/.exec(window.location.hash)
  return m ? m[1] : ""
}

/** Drops the invite link from the address bar. */
export function clearInviteURL(): void {
  if (window.location.pathname === "/invite" || window.location.hash.includes("c=invite_")) {
    window.history.replaceState(null, "", "/")
  }
}

export interface InviteInfo {
  role: string
  label?: string
  app: string
  expires_at: string
}

export const checkInvite = (code: string) => post<InviteInfo>("/api/invite/check", { code })

export const acceptInvite = (input: { code: string; username: string; display_name: string; password: string }) =>
  post<Account>("/api/invite/accept", input)

export interface UserRow {
  id: string
  username: string
  display_name: string
  role?: string
  disabled: boolean
  /** Two-step sign-in is on. */
  totp?: boolean
}

export interface PendingInvite {
  id: string
  role: string
  label?: string
  expires_at: string
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new AuthError(`${res.status} ${res.statusText}`, "", res.status)
  return (await res.json()) as T
}

export const listUsers = () => get<{ users: UserRow[] | null }>("/api/identity/users").then((r) => r.users ?? [])

export const updateUser = (id: string, patch: { role?: string; disabled?: boolean; reset_totp?: boolean }) =>
  post<UserRow>(`/api/identity/users/${encodeURIComponent(id)}`, patch, "PUT")

export const listInvites = () =>
  get<{ invites: PendingInvite[] | null }>("/api/identity/invites").then((r) => r.invites ?? [])

export const createInvite = (role: string, label: string) =>
  post<{ id: string; code: string; role: string; expires_at: string }>("/api/identity/invites", { role, label })

export const revokeInvite = (id: string) =>
  post<unknown>(`/api/identity/invites/${encodeURIComponent(id)}`, {}, "DELETE")

/** The invite link for a code, on this page's origin. */
export const inviteLink = (code: string) => `${window.location.origin}/invite#c=${code}`

/** Whether the account administers this app (manages users and invites). */
export const isAdmin = (a: Account | null) => Boolean(a?.scopes?.some((s) => s === "*" || s.endsWith(".admin")))
