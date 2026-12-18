import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"

// The sign-in, owner setup, invite, recovery and password-change forms must be ones a standard
// password manager saves and fills: real <form>s with a submit button, named inputs and the
// autocomplete tokens the HTML spec defines. These are read from the source because the page's
// tests run without a DOM.
const source = (file: string) => readFileSync(new URL(`./auth/${file}`, import.meta.url), "utf8")
const gate = source("gate.tsx")
const account = source("AccountMenu.tsx")

/** Every <Input ... /> element in src, as its attribute text. */
const inputs = (src: string) => [...src.matchAll(/<Input\b([\s\S]*?)\/>/g)].map((m) => m[1])
const attr = (el: string, name: string) => el.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]

describe("sign-in forms", () => {
  for (const [file, src] of [
    ["gate.tsx", gate],
    ["AccountMenu.tsx", account],
  ] as const) {
    it(`${file}: every password input has a name and a password autocomplete token`, () => {
      const pw = inputs(src).filter((el) => attr(el, "type") === "password")
      assert.ok(pw.length > 0, "no password inputs found")
      for (const el of pw) {
        assert.ok(attr(el, "name"), `password input without a name: ${el}`)
        assert.match(attr(el, "autoComplete") ?? "", /^(current-password|new-password)$/, el)
      }
    })
  }

  const expected: Record<string, Record<string, string>> = {
    "auth-username": { name: "username", autoComplete: "username" },
    "auth-password": { name: "password", autoComplete: "current-password" },
    "setup-username": { name: "username", autoComplete: "username" },
    "setup-password": { name: "new-password", autoComplete: "new-password" },
    "setup-again": { autoComplete: "new-password" },
    "inv-username": { name: "username", autoComplete: "username" },
    "inv-password": { name: "new-password", autoComplete: "new-password" },
    "rec-password": { name: "new-password", autoComplete: "new-password" },
    "pw-current": { name: "current-password", autoComplete: "current-password" },
    "pw-new": { name: "new-password", autoComplete: "new-password" },
    "pw-again": { autoComplete: "new-password" },
  }
  it("each field has its id, name and autocomplete", () => {
    const all = [...inputs(gate), ...inputs(account)]
    for (const [id, want] of Object.entries(expected)) {
      const el = all.find((e) => attr(e, "id") === id)
      assert.ok(el, `no input #${id}`)
      for (const [k, v] of Object.entries(want)) assert.equal(attr(el, k), v, `#${id} ${k}`)
    }
  })

  it("forms post (never GET a password into the URL) and have a submit button", () => {
    for (const id of ["sign-in-form", "setup-form", "invite-form", "recover-form"]) {
      const at = gate.indexOf(`<form id="${id}"`)
      assert.ok(at >= 0, `no <form id="${id}">`)
      const form = gate.slice(at, gate.indexOf("</form>", at))
      assert.match(form, /method="post"/, id)
      assert.match(form, /<Button[^>]*type="submit"/, `${id} has no submit button`)
    }
    assert.match(account, /<form id="password-form" method="post"/)
    assert.match(account, /<Button[\s\S]{0,40}type="submit"[\s\S]{0,40}form="password-form"/)
  })

  it("forms that ask only for a password carry the username for the password manager", () => {
    for (const [src, form] of [
      [gate, "recover-form"],
      [gate, "sign-in-code-form"],
      [account, "password-form"],
    ] as const) {
      const at = src.indexOf(`<form id="${form}"`)
      const body = src.slice(at, src.indexOf("</form>", at))
      const hidden = inputs(body).find((el) => attr(el, "name") === "username")
      assert.ok(hidden, `${form}: no username field`)
      assert.equal(attr(hidden, "autoComplete"), "username")
      assert.match(hidden, /\bhidden\b/)
    }
  })

  it("the gate names the app in its heading and the browser tab", () => {
    assert.match(gate, /`Sign in to \$\{title\}`/)
    assert.match(gate, /pageTitle="Sign in"/)
    assert.match(gate, /return title \? `\$\{screen\} · \$\{title\}` : screen/)
    assert.match(gate, /document\.title = tab/)
  })
})
