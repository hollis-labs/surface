# Live Browser

The `browserlive` module gives the signed-in Surface owner a live view of an existing
agent-browser session. Add `browserlive` to the app's `modules` list, set
`auth: identity`, then regenerate and build the app. The demo includes the module
for development builds. The viewer routes require [Surface sign-in](sign-in.md)
and an owner account.

Set these variables in the **Surface server** environment:

| Variable | Value |
|---|---|
| `SURFACE_BROWSERLIVE_SERVICE_URL` | The agent-browser service origin. Use HTTPS or an HTTP loopback origin. |
| `SURFACE_BROWSERLIVE_OPERATOR_TOKEN_FILE` | Path to a readable private regular file, typically mode `0600`, containing the service's operator credential. |
| `SURFACE_BROWSERLIVE_ALLOW_UNAUTHENTICATED_OWNER` | Optional. `1` lets the implicit owner of an app with **auth off** use Live Browser. Unset (the default), an auth-off app answers 403. |

### An app with auth off

An app without sign-in has one implicit owner: every request it lets through is the owner's.
By default Live Browser still refuses it ("loopback is not trusted": agents run on the same
machines). Set `SURFACE_BROWSERLIVE_ALLOW_UNAUTHENTICATED_OWNER=1` to serve that owner. Do it
only when the app's front door admits nobody but the owner: whoever reaches an auth-off app
already has its terminal and Files, and so the operator credential on disk, which drives the
service directly, so the opt-in adds no capability for them. Same-origin Fetch Metadata,
`X-Requested-With` and the viewer lease still apply. In an app with sign-in the variable
changes nothing: the signed-in owner is required.

The browser connects to the Surface origin using the owner's existing session. Open
Surface over HTTPS or on loopback so the browser sends its same-origin Fetch Metadata
header. Surface reads the operator credential from disk for each upstream request
and sends it only to the configured service. Configure the agent-browser service
independently, including its task scopes and egress proxy.

Open **Live Browser** from the desk menu. Enter the agent ID, task ID, and session UUID
returned when the agent opened the browser. **Connect to live browser** starts
in view-only mode while the agent continues working. **Take control** pauses
agent operations on that browser and enables clicks, pointer movement, scrolling,
and keyboard input. Use **Send text** for pasted or composed text. From the
viewport, **Shift+Escape** moves keyboard focus back to the control button.

**Release control** returns the session to the agent while keeping the view open.
**Disconnect**, closing the window, or leaving the page closes the stream and
lets the browser service clear takeover. If the stream or a control request fails,
reconnect in view-only mode and take control again when needed.

Surface proxies the service's `GET /v1/browser/{agent}/{task}/{session}/stream`
and its `POST` requests to `takeover` and `input` under the same session path.
The stream carries `viewport` and JPEG `frame` events. The service validates the
typed input and enforces its browser scope.

Run `go test -race ./modules/browserlive` to verify access checks, streaming,
takeover, cancellation, and the credential boundary. For a browser check, use
a disposable app data directory and a local browser session. Connect as the
owner, check that a frame renders, take control, enter text, release, then
take control again and close the viewer. The agent should regain control.
