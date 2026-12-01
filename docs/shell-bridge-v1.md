# Surface shell bridge v1

A native helper injects `window.surfaceShellBridge` into the top frame at
its configured Surface origin before page scripts run. Each helper owns
its window and its browser storage. A Surface window uses its current host
only. To select another installed helper it requests a handoff through
that host, when supported, or asks the user to open the app in that helper.
A plain tab has no bridge.

```ts
interface SurfaceShellBridge {
  version: 1
  describe(): Promise<{
    kind: "os" | "chromium"
    platform: "macos" | "windows" | "linux"
    presentation: "overlay" | "window"
    operations: string[]
    handoff: ("os" | "chromium")[]
  }>
  request(input: {
    version: 1
    op: string
    id?: string
    args?: Record<string, unknown>
  }): Promise<
    | { ok: true; result: unknown }
    | { ok: false; error: { code: string; message: string } }
  >
}
```

The helper dispatches `surface:shell` on `window` as a `CustomEvent` whose
detail is `{version:1,type,id?,data?}`. Use structured data in both
directions. Reject an unknown version or operation and invalid arguments.
A tab `id` is a page-generated opaque string unique in its helper window.

| Operation | Arguments | Result |
| --- | --- | --- |
| `open` | `url`, optional `frame` | View state |
| `frame` | `x,y,w,h,visible` | null |
| `navigate` | `url` | null |
| `back`, `forward`, `reload`, `stop` | | null |
| `focus`, `blur` | | null |
| `zoom` | `zoom` (0.25–5) | null |
| `find` | `query,backwards?,caseSensitive?` | `{found}` |
| `find-clear` | | null |
| `external` | optional `url` | null |
| `state` | | View state |
| `snapshot` | | `{dataUrl}`, PNG or JPEG |
| `eval` | `js`, in the tab context, only under the applicable host policy | JSON value |
| `close` | | null |
| `list` | | View states |
| `chords` | `chords` (string array) | null |
| `handoff` | `kind,url` | null |
| `files.pick` | `multiple?,directory?` | `{files:[{id,name,size?}]}` |
| `notifications.show` | `title,body?` | null |
| `tray.set` | `items:[{id,label}]` | null |
| `hotkeys.set` | `bindings:[{id,chord}]` | null |

`list`, `chords`, `handoff`, and OS operations have no tab id.
Frames are CSS pixels relative to the Surface viewport. View state is
`{id,url,title,loading,progress,back,forward,visible}` with progress in
the range 0–1. Browser navigation and handoff accept HTTP(S).
`frame` is usable for overlay placement or visibility when supported.
An overlay host keeps a tab hidden until it receives a visible frame.

| Event | Data |
| --- | --- |
| `state` | View state |
| `error`, `crashed` | `{code,message}` |
| `open` | `{url,background?}` |
| `close`, `focus` | |
| `chord` | `{chord}` |
| `download` | `{name}` |
| `files.drop` | `{files:[{id,name,size?}]}` |
| `tray.action`, `hotkey` | `{id}` |
| `deep-link` | `{url}` |

Web content in native tabs never receives the bridge. Validate the
source frame and configured app origin at native ingress. Revalidate
after navigation. Site data, native file grants and the helper's other
capabilities stay within their respective storage and permission
boundaries.

An agent request for personal-tab access uses the native host's
trusted permission flow. Identity comes from the authenticated agent
channel, never a free-form field in a page message. Show the agent, tab,
origin, and requested capability before the owner chooses deny, once,
this session, or always. Enforce grants on the host before the command
runs. Default to deny. Consume once atomically, expire session grants
with the agent session, and allow revocation of persistent grants.
Scope grants by agent, capability and tab or explicitly approved
origin. An origin change never silently inherits an earlier grant.
Record every allowed or denied command in the local host audit log
with the agent, outcome, operation and tab identity. Omit credentials,
request bodies, page content and script text from the log.
