/**
 * The sign-in gate: for an app with sign-in, nothing of the desk loads until someone has signed
 * in. It follows the identity contract @hollis-labs/kit-identity uses (setup, sign-in,
 * offline setup, expired session), drawn with the app's own registry components so it wears
 * the app's theme.
 *
 * First run: the owner opens the setup link `<app> identity setup-link` printed
 * (`/setup#t=setup_…`). Without a link (and without the development-only open setup) the gate
 * says how to make one; it never offers a form that the server would refuse.
 */

import { KeyRound } from "lucide-react"
import {
  createContext,
  type FormEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { addPasskey, cancelled, deviceName, passkeysUsable, signInWithPasskey } from "./passkeys"
import {
  type Account,
  AuthError,
  acceptInvite,
  checkInvite,
  checkRecovery,
  clearInviteURL,
  clearRecoverURL,
  clearSetupURL,
  type InviteInfo,
  installAuthFetch,
  inviteCodeFromURL,
  onSignedOut,
  type RecoveryInfo,
  recoverAccount,
  recoverTokenFromURL,
  type SetupStatus,
  setUp,
  setupStatus,
  setupTokenFromURL,
  signIn,
  signOut,
  whoami,
} from "./session"
import { CodeInput, TotpEnroll } from "./TwoStep"

interface AccountState {
  /** The signed-in account; null when the app has no sign-in. */
  account: Account | null
  /** The app's name (its scopes are "<app>.read", "<app>.use", "<app>.admin"). */
  app: string
  /** Re-reads the account (after a profile change). */
  refresh: () => void
  /** Back to the sign-in screen (after signing out). */
  signedOut: () => void
}

const AccountContext = createContext<AccountState>({ account: null, app: "", refresh: () => {}, signedOut: () => {} })

/** The signed-in account and the gate's controls; account is null when sign-in is off. */
export function useAccount(): AccountState {
  return useContext(AccountContext)
}

type GateState =
  | { k: "loading" }
  | { k: "error"; message: string }
  | { k: "off" }
  | { k: "in"; account: Account }
  | { k: "second-factor"; account: Account; passkeys: boolean }
  | { k: "setup"; token: string; passkeys: boolean }
  | { k: "offer-passkey" }
  | { k: "invite"; code: string; info: InviteInfo; passkeys: boolean }
  | { k: "invite-invalid"; message: string }
  | { k: "recover"; token: string; info: RecoveryInfo }
  | { k: "recover-invalid"; message: string }
  | { k: "setup-offline" }
  | { k: "sign-in"; expired: boolean; notice?: string; passkeys: boolean }

/** Wraps the page: with sign-in, children mount only for a signed-in person. */
export function AuthGate({ name, title, children }: { name: string; title: string; children: ReactNode }) {
  const [state, setState] = useState<GateState>({ k: "loading" })
  const signedIn = useRef(false)

  const check = useCallback(async (expired = false) => {
    try {
      const who = await whoami()
      if (who.auth === "off") {
        setState({ k: "off" })
        return
      }
      if (who.account) {
        signedIn.current = true
        clearSetupURL()
        clearInviteURL()
        clearRecoverURL()
        if (who.account.second_factor_required) {
          const st = await setupStatus().catch(() => ({ passkeys: false }) as Partial<SetupStatus>)
          setState({ k: "second-factor", account: who.account, passkeys: passkeysUsable(st.passkeys) })
          return
        }
        setState({ k: "in", account: who.account })
        return
      }
      const st: SetupStatus = await setupStatus()
      const recovery = recoverTokenFromURL()
      if (recovery) {
        try {
          setState({ k: "recover", token: recovery, info: await checkRecovery(recovery) })
        } catch (err) {
          clearRecoverURL()
          setState({ k: "recover-invalid", message: (err as Error).message })
        }
        return
      }
      const invite = inviteCodeFromURL()
      if (invite && !st.setup_required) {
        try {
          setState({
            k: "invite",
            code: invite,
            info: await checkInvite(invite),
            passkeys: passkeysUsable(st.passkeys),
          })
        } catch (err) {
          clearInviteURL()
          setState({ k: "invite-invalid", message: (err as Error).message })
        }
        return
      }
      const token = setupTokenFromURL()
      if (st.setup_required) {
        setState(
          token || st.setup_over_http
            ? { k: "setup", token, passkeys: passkeysUsable(st.passkeys) }
            : { k: "setup-offline" },
        )
        return
      }
      clearSetupURL()
      setState({ k: "sign-in", expired, passkeys: passkeysUsable(st.passkeys) })
    } catch (err) {
      setState({ k: "error", message: (err as Error).message })
    }
  }, [])

  useEffect(() => {
    installAuthFetch()
    void check()
    return onSignedOut(() => {
      if (signedIn.current) {
        signedIn.current = false
        void check(true)
      }
    })
  }, [check])

  const signedOut = useCallback(() => {
    signedIn.current = false
    void check()
  }, [check])
  const refresh = useCallback(() => void check(), [check])

  switch (state.k) {
    case "loading":
      return <div className="grid h-full place-items-center text-muted-foreground">…</div>
    case "error":
      return (
        <Screen title={title} heading="Unable to start">
          <p className="text-destructive type-body">The app's server did not answer: {state.message}</p>
          <Button variant="outline" onClick={() => void check()}>
            Try again
          </Button>
        </Screen>
      )
    case "off":
      return (
        <AccountContext.Provider value={{ account: null, app: name, refresh, signedOut }}>
          {children}
        </AccountContext.Provider>
      )
    case "in":
      return (
        <AccountContext.Provider
          key={state.account.id}
          value={{ account: state.account, app: name, refresh, signedOut }}
        >
          {children}
        </AccountContext.Provider>
      )
    case "second-factor":
      return (
        <SecondFactorScreen
          title={title}
          account={state.account}
          passkeys={state.passkeys}
          done={() => void check()}
          signedOut={signedOut}
        />
      )
    case "setup":
      return (
        <SetupScreen
          title={title}
          token={state.token}
          done={() => (state.passkeys ? setState({ k: "offer-passkey" }) : void check())}
          closed={() => void check()}
        />
      )
    case "invite":
      return (
        <InviteScreen
          title={title}
          code={state.code}
          info={state.info}
          done={() => (state.passkeys ? setState({ k: "offer-passkey" }) : void check())}
        />
      )
    case "invite-invalid":
      return (
        <Screen title={title} heading="This invite does not work">
          <p className="text-muted-foreground type-body">{state.message}</p>
          <Button variant="outline" onClick={() => void check()}>
            Go to sign in
          </Button>
        </Screen>
      )
    case "recover":
      return <RecoverScreen title={title} token={state.token} info={state.info} done={() => void check()} />
    case "recover-invalid":
      return (
        <Screen title={title} heading="This recovery link does not work">
          <p className="text-muted-foreground type-body">{state.message}</p>
          <Button variant="outline" onClick={() => void check()}>
            Go to sign in
          </Button>
        </Screen>
      )
    case "offer-passkey":
      return <OfferPasskeyScreen title={title} done={() => void check()} />
    case "setup-offline":
      return <SetupOfflineScreen name={name} title={title} />
    case "sign-in":
      return (
        <SignInScreen
          title={title}
          expired={state.expired}
          notice={state.notice}
          passkeys={state.passkeys}
          done={() => void check()}
        />
      )
  }
}

/**
 * One gate screen: the app's title over a card with the screen's heading. While it shows, the
 * browser tab says "<page title> · <app title>" (pageTitle defaults to the heading), so a person
 * and their password manager can tell which app, and which copy, is asking.
 */
function Screen({
  title,
  heading,
  pageTitle,
  children,
}: {
  title: string
  heading: string
  pageTitle?: string
  children: ReactNode
}) {
  const tab = gateDocumentTitle(pageTitle ?? heading, title)
  useEffect(() => {
    document.title = tab
  }, [tab])
  return (
    <div className="grid h-full place-items-center bg-background p-4">
      <div className="w-full max-w-sm">
        <div className="mb-4 text-center text-muted-foreground type-body">{title}</div>
        <div className="flex flex-col gap-4 rounded-lg border border-border-raised bg-card p-6 text-card-foreground shadow-surface-popover">
          <h1 className="type-title">{heading}</h1>
          {children}
        </div>
      </div>
    </div>
  )
}

/** The browser tab's title on a gate screen: "Sign in · My App". */
export function gateDocumentTitle(screen: string, title: string): string {
  return title ? `${screen} · ${title}` : screen
}

function message(err: unknown): string {
  if (err instanceof AuthError) {
    if (err.status === 429 && err.retryAfter) {
      const at = new Date(Date.now() + err.retryAfter * 1000)
      return `Too many attempts. Try again in ${Math.ceil(err.retryAfter / 60)} min (at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}).`
    }
    return err.message
  }
  return "Something went wrong. Try again."
}

function ErrorBox({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (text) ref.current?.focus()
  }, [text])
  if (!text) return null
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="rounded-md bg-destructive/10 px-3 py-2 text-destructive type-body"
    >
      {text}
    </div>
  )
}

function SignInScreen({
  title,
  expired,
  notice,
  passkeys,
  done,
}: {
  title: string
  expired: boolean
  notice?: string
  passkeys: boolean
  done: () => void
}) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  // The second step: the password was right and the account has two-step sign-in.
  const [needCode, setNeedCode] = useState(false)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const restart = () => {
    setNeedCode(false)
    setCode("")
    setPassword("")
    setError("")
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      await signIn(username.trim(), password, needCode ? code.trim() : undefined)
      done()
    } catch (err) {
      if (err instanceof AuthError && err.code === "totp_required") {
        setNeedCode(true)
      } else if (needCode && err instanceof AuthError && err.code === "invalid_code") {
        setError("That code did not work. Codes change every 30 seconds; each works once.")
        setCode("")
      } else {
        setError(
          err instanceof AuthError && err.code === "passkey_required"
            ? "This account signs in with a passkey. Use “Sign in with a passkey”."
            : message(err),
        )
        setPassword("")
        setNeedCode(false)
        setCode("")
      }
    } finally {
      setBusy(false)
    }
  }
  if (needCode) {
    return (
      <Screen title={title} heading="Two-step sign-in">
        <p className="text-muted-foreground type-body">
          Enter the 6-digit code from your authenticator app. Lost it? Use one of your recovery codes instead.
        </p>
        <form id="sign-in-code-form" method="post" action="/api/login" onSubmit={(e) => void submit(e)}>
          <FieldGroup>
            <Input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
            <Field>
              <FieldLabel htmlFor="auth-code">Code</FieldLabel>
              <CodeInput id="auth-code" value={code} onChange={setCode} recovery autoFocus />
            </Field>
            <ErrorBox text={error} />
            <Button type="submit" disabled={busy || code.trim().length < 6}>
              {busy ? "Checking…" : "Sign in"}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={restart}>
              Back
            </Button>
          </FieldGroup>
        </form>
      </Screen>
    )
  }
  const withPasskey = async () => {
    setBusy(true)
    setError("")
    try {
      await signInWithPasskey()
      done()
    } catch (err) {
      if (cancelled(err)) return
      if (err instanceof AuthError && err.code === "passkey_unknown") {
        setError(PASSKEY_UNKNOWN)
      } else if (err instanceof AuthError && err.code === "invalid_login") {
        setError("That passkey did not sign you in. Try again, or sign in with your password below.")
      } else {
        setError(message(err))
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen title={title} heading={title ? `Sign in to ${title}` : "Sign in"} pageTitle="Sign in">
      {expired && <p className="text-muted-foreground type-body">Your session ended. Sign in again.</p>}
      {notice && <p className="text-muted-foreground type-body">{notice}</p>}
      {passkeys && (
        <>
          <Button variant="outline" disabled={busy} onClick={() => void withPasskey()}>
            <KeyRound /> Sign in with a passkey
          </Button>
          <div className="flex items-center gap-2 text-muted-foreground type-meta">
            <span className="h-px flex-1 bg-border" /> or with a password <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form id="sign-in-form" method="post" action="/api/login" onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          <fieldset disabled={busy} className="contents">
            <Field>
              <FieldLabel htmlFor="auth-username">Username</FieldLabel>
              <Input
                id="auth-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="auth-password">Password</FieldLabel>
              <Input
                id="auth-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </fieldset>
          <ErrorBox text={error} />
          <Button type="submit" disabled={busy || !username.trim() || !password}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </FieldGroup>
      </form>
    </Screen>
  )
}

/**
 * The account's role needs a second factor and it has none: set one up before the app opens
 * (the server gives the session no scopes until then).
 */
function SecondFactorScreen({
  title,
  account,
  passkeys,
  done,
  signedOut,
}: {
  title: string
  account: Account
  passkeys: boolean
  done: () => void
  signedOut: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const withPasskey = async () => {
    setBusy(true)
    setError("")
    try {
      await addPasskey(deviceName())
      done()
    } catch (err) {
      if (!cancelled(err)) setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen title={title} heading="Set up two-step sign-in">
      <p className="text-muted-foreground type-body">
        As {ROLE_TEXT[account.role ?? ""] ?? account.role} of {title}, your account needs a second way to prove it is
        you{passkeys ? ": a passkey, or an authenticator app" : ": an authenticator app"}.
      </p>
      {passkeys && (
        <>
          <Button variant="outline" disabled={busy} onClick={() => void withPasskey()}>
            <KeyRound /> {busy ? "Waiting for your device…" : "Add a passkey"}
          </Button>
          <p className="text-muted-foreground type-meta">{PASSKEY_SAVE_HINT}</p>
          <ErrorBox text={error} />
          <div className="flex items-center gap-2 text-muted-foreground type-meta">
            <span className="h-px flex-1 bg-border" /> or an authenticator app{" "}
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <TotpEnroll onDone={done} />
      <Button variant="ghost" size="sm" onClick={() => void signOut().finally(signedOut)}>
        Sign out
      </Button>
    </Screen>
  )
}

const PASSKEY_UNKNOWN =
  "This passkey isn't registered here. Sign in with your password below, then add it again from the account menu's Passkeys."

/** The hint for saving a new passkey: one item per account in a password manager. */
export const PASSKEY_SAVE_HINT = "Using a password manager? Save the passkey to the same item as your password."

/**
 * A recovery link (`<app> identity recover`): signed in as that person, choose what to reset (a new
 * password; remove the passkeys; turn off two-step sign-in).
 */
function RecoverScreen({
  title,
  token,
  info,
  done,
}: {
  title: string
  token: string
  info: RecoveryInfo
  done: () => void
}) {
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  const [clearPasskeys, setClearPasskeys] = useState(info.passkeys > 0)
  const [clearTotp, setClearTotp] = useState(info.totp)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const mismatch = again !== "" && again !== password
  // Leaving with nothing that signs in again: a passkey-only account keeping its passkeys is
  // fine; otherwise a password is needed.
  const needsPassword = info.passkey_only ? clearPasskeys : false
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== again) return
    setBusy(true)
    setError("")
    try {
      await recoverAccount({
        token,
        new_password: password || undefined,
        clear_passkeys: clearPasskeys,
        clear_totp: clearTotp,
      })
      clearRecoverURL()
      done()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen title={title} heading={`Recover ${info.display_name || info.username}`}>
      <p className="text-muted-foreground type-body">
        This link signs you in as <span className="font-medium text-foreground">{info.username}</span> once. Reset what
        no longer works. Your other sessions are signed out.
      </p>
      <form id="recover-form" method="post" action="/api/recover" onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          <fieldset disabled={busy} className="contents">
            <Input type="text" name="username" autoComplete="username" value={info.username} readOnly hidden />
            <Field>
              <FieldLabel htmlFor="rec-password">New password</FieldLabel>
              <Input
                id="rec-password"
                name="new-password"
                type="password"
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <FieldDescription>At least 12 characters. Leave empty to keep your password.</FieldDescription>
            </Field>
            {password && (
              <Field>
                <FieldLabel htmlFor="rec-again">Repeat the new password</FieldLabel>
                <Input
                  id="rec-again"
                  name="new-password-again"
                  type="password"
                  autoComplete="new-password"
                  value={again}
                  onChange={(e) => setAgain(e.target.value)}
                  aria-invalid={mismatch}
                />
                {mismatch && (
                  <FieldDescription className="text-destructive">The passwords do not match.</FieldDescription>
                )}
              </Field>
            )}
            {info.passkeys > 0 && (
              <div className="flex items-start gap-2 type-body">
                <Checkbox
                  id="rec-passkeys"
                  className="mt-0.5"
                  checked={clearPasskeys}
                  onCheckedChange={(c: boolean) => setClearPasskeys(c)}
                />
                <label htmlFor="rec-passkeys">
                  Remove my {info.passkeys} passkey{info.passkeys === 1 ? "" : "s"}
                  <span className="block text-muted-foreground type-meta">
                    Add {info.passkeys === 1 ? "it" : "them"} again afterwards from the account menu.
                  </span>
                </label>
              </div>
            )}
            {info.totp && (
              <div className="flex items-start gap-2 type-body">
                <Checkbox
                  id="rec-totp"
                  className="mt-0.5"
                  checked={clearTotp}
                  onCheckedChange={(c: boolean) => setClearTotp(c)}
                />
                <label htmlFor="rec-totp">
                  Turn off two-step sign-in
                  <span className="block text-muted-foreground type-meta">
                    Your authenticator app and recovery codes stop working. Set it up again afterwards.
                  </span>
                </label>
              </div>
            )}
          </fieldset>
          <ErrorBox text={error} />
          <Button
            type="submit"
            disabled={
              busy ||
              (password !== "" && (password.length < 12 || password !== again)) ||
              (needsPassword && password === "")
            }
          >
            {busy ? "Saving…" : "Reset and sign in"}
          </Button>
          {needsPassword && password === "" && (
            <p className="text-muted-foreground type-meta">
              Your account is passkey-only: set a password to remove its passkeys.
            </p>
          )}
        </FieldGroup>
      </form>
    </Screen>
  )
}

/** Right after setup: offer a passkey, so the next sign-in needs no password. */
function OfferPasskeyScreen({ title, done }: { title: string; done: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const add = async () => {
    setBusy(true)
    setError("")
    try {
      await addPasskey(deviceName())
      done()
    } catch (err) {
      if (!cancelled(err)) setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen title={title} heading="Add a passkey">
      <p className="text-muted-foreground type-body">
        Sign in next time with this device's fingerprint, face or screen lock instead of your password. You can add more
        passkeys, or make your account passkey-only, from the account menu.
      </p>
      <p className="text-muted-foreground type-meta">{PASSKEY_SAVE_HINT}</p>
      <ErrorBox text={error} />
      <Button disabled={busy} onClick={() => void add()}>
        <KeyRound /> {busy ? "Waiting for your device…" : "Add a passkey"}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={done}>
        Not now
      </Button>
    </Screen>
  )
}

const ROLE_TEXT: Record<string, string> = {
  owner: "an owner",
  admin: "an admin",
  member: "a member",
  guest: "a guest (read only)",
}

/** An invite link: choose a username and password and join with the invite's role. */
function InviteScreen({
  title,
  code,
  info,
  done,
}: {
  title: string
  code: string
  info: InviteInfo
  done: () => void
}) {
  const [display, setDisplay] = useState(info.label ?? "")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const mismatch = again !== "" && again !== password
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== again) return
    setBusy(true)
    setError("")
    try {
      await acceptInvite({ code, username: username.trim(), display_name: display.trim(), password })
      clearInviteURL()
      done()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen title={title} heading={`Join ${title}`}>
      <p className="text-muted-foreground type-body">
        You were invited as {ROLE_TEXT[info.role] ?? info.role}. Choose how you will sign in. The invite works once.
      </p>
      <form id="invite-form" method="post" action="/api/invite/accept" onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          <fieldset disabled={busy} className="contents">
            <Field>
              <FieldLabel htmlFor="inv-display">Your name</FieldLabel>
              <Input
                id="inv-display"
                name="name"
                autoComplete="name"
                autoFocus
                value={display}
                onChange={(e) => setDisplay(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="inv-username">Username</FieldLabel>
              <Input
                id="inv-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <FieldDescription>Lowercase letters, digits, dot, dash or underscore.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="inv-password">Password</FieldLabel>
              <Input
                id="inv-password"
                name="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <FieldDescription>At least 12 characters. You can add a passkey once you are in.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="inv-again">Repeat the password</FieldLabel>
              <Input
                id="inv-again"
                name="new-password-again"
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                aria-invalid={mismatch}
              />
              {mismatch && (
                <FieldDescription className="text-destructive">The passwords do not match.</FieldDescription>
              )}
            </Field>
          </fieldset>
          <ErrorBox text={error} />
          <Button type="submit" disabled={busy || !username.trim() || password.length < 12 || password !== again}>
            {busy ? "Joining…" : "Join and sign in"}
          </Button>
        </FieldGroup>
      </form>
    </Screen>
  )
}

function SetupScreen({
  title,
  token,
  done,
  closed,
}: {
  title: string
  token: string
  done: () => void
  closed: () => void
}) {
  const [display, setDisplay] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const mismatch = again !== "" && again !== password
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== again) return
    setBusy(true)
    setError("")
    try {
      await setUp({
        display_name: display.trim(),
        username: username.trim(),
        password,
        setup_token: token || undefined,
      })
      clearSetupURL()
      done()
    } catch (err) {
      if (err instanceof AuthError && err.code === "setup_closed") {
        clearSetupURL()
        closed()
        return
      }
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      title={title}
      heading={title ? `Create the owner account for ${title}` : "Create the owner account"}
      pageTitle="Set up"
    >
      <p className="text-muted-foreground type-body">
        This is the first account, with full control of {title}. You can invite others once you are in.
      </p>
      <form id="setup-form" method="post" action="/api/setup" onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          <fieldset disabled={busy} className="contents">
            <Field>
              <FieldLabel htmlFor="setup-display">Your name</FieldLabel>
              <Input
                id="setup-display"
                name="name"
                autoComplete="name"
                autoFocus
                value={display}
                onChange={(e) => setDisplay(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-username">Username</FieldLabel>
              <Input
                id="setup-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <FieldDescription>Lowercase letters, digits, dot, dash or underscore.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-password">Password</FieldLabel>
              <Input
                id="setup-password"
                name="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <FieldDescription>At least 12 characters.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-again">Repeat the password</FieldLabel>
              <Input
                id="setup-again"
                name="new-password-again"
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                aria-invalid={mismatch}
              />
              {mismatch && (
                <FieldDescription className="text-destructive">The passwords do not match.</FieldDescription>
              )}
            </Field>
          </fieldset>
          <ErrorBox text={error} />
          <Button type="submit" disabled={busy || !username.trim() || password.length < 12 || password !== again}>
            {busy ? "Creating…" : "Create account and sign in"}
          </Button>
        </FieldGroup>
      </form>
    </Screen>
  )
}

function SetupOfflineScreen({ name, title }: { name: string; title: string }) {
  const cmd = `${name} identity setup-link --url ${window.location.origin}`
  return (
    <Screen title={title} heading="Set up the owner on the host">
      <p className="text-muted-foreground type-body">
        This app has no owner yet. For safety the first account cannot be created from an open page. On the machine that
        runs it, make a one-time setup link and open it here:
      </p>
      <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 font-mono type-meta">{cmd}</pre>
      <p className="text-muted-foreground type-meta">The link works once and expires after 30 minutes.</p>
    </Screen>
  )
}
