#!/usr/bin/env node
// The real Page/Desktop and Align contribution, bundled into an intercepted page.
// Exercises runtime mounting/removal without changing any generator or app composition.
import { browserFixtureAliases, collectionDirectory } from "../web/sources.mjs"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { sleep } from "../../scripts/rendered-browser.mjs"
import { injectedFixture } from "../../scripts/injected-fixture.mjs"
import { desktopTransport } from "../../scripts/desktop-fixture-transport.mjs"

const root = resolve(import.meta.dirname, "../..")
const out = process.env.DESKTOP_TEST_OUT || join(tmpdir(), "surface-desktop-contributions")
const fixture = mkdtempSync(join(root, "web", ".desktop-test-"))
mkdirSync(out, { recursive: true })
let page, injected
const transport = desktopTransport()
const mockFetch = transport.request
const checks = []
const errors = []
const check = (name, value) => { assert(value, name); checks.push(name) }
try {
  const entry = `
import { StrictMode, useLayoutEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { createPortal } from "react-dom"
import { Page } from "../src/boot"
import { DashboardLayout, MetricTile } from "../src/sdk/dashboard"
import { Button } from "@/components/ui/button"
import { InlineEdit } from "@/components/ui/inline-edit"
import { CardView } from "../src/cards/renderers"
import { ChatInlineCardPiece } from "../src/agent/SmallPieces"
import { getObjectActions, registerObjectAction, createObjectActionContext } from "../src/sdk/objectActions"
import { ObjectActionsMenu, showObjectActionToast } from "../src/desk/ObjectActionsMenu"
import { deskState } from "../src/desk/store"
import { detectCiteRefs } from "../src/cite/references"
import { getCiteTemplate } from "../src/cite/template-registry"
import ops from "@collection/ops/web/index"
import registry from "@collection/registry/web/index"
import trackers from "@collection/trackers/web/index"
import { seatApprovalRequests } from "@collection/chat/web/requests"
import align from "@collection/align/web/index"
import "../src/index.css"
function A({ reserveInsets, toolbar, api }) {
  window.reservationA = reserveInsets
  useLayoutEffect(() => reserveInsets({right: 312}), [reserveInsets])
  return createPortal(<span data-test-api={api.url("probe")}>A</span>, toolbar)
}
function B({ reserveInsets }) {
  window.lateReservation = reserveInsets
  useLayoutEffect(() => reserveInsets({right: 100, bottom: 202}), [reserveInsets])
  return null
}
function Replacement({ reserveInsets, toolbar }) {
  window.reservationReplacement = reserveInsets
  return createPortal(<span data-test-replacement="true">Replacement</span>, toolbar)
}
function Batch({api,desk,win}) {
  const [result, setResult] = useState("Save")
  const [inspected, inspect] = useState("Maps")
  useLayoutEffect(() => {
    window.batchActive = true
    return () => { window.batchActive = false }
  }, [])
  const save = () => {
    desk.setDirty(win.id, true)
    setResult("Saving")
    window.cleanupBatch = () => desk.setDirty(win.id, false)
    window.acceptSave = () => {
      setResult("Saved")
      desk.setDirty(win.id, false, { afterSave: true })
    }
    window.rejectSave = () => setResult("Retry")
  }
  return <div data-window-api={api.url("probe")} className="h-full overflow-auto py-4">
    <DashboardLayout header="Review" metrics={
      ["Maps", "Letters", "Negatives"].map(label=><MetricTile key={label} label={label} value={0} selected={inspected===label} onSelect={()=>inspect(label)} />)
    } inspector={<><Button disabled={result==="Saving"} focusableWhenDisabled onClick={save}>{result}</Button><InlineEdit label="Batch" value="Maps" onSave={save} /></>}>
      <div className="h-48" />
    </DashboardLayout>
  </div>
}
const combined = {align, ops, registry, trackers, chat: {views: {}, requestSources: [seatApprovalRequests]}}
const choices = { combined, combinedAgain: {...combined}, unselected: {unselected:{views:{},desktop:A}}, replacingA: {align: {views: {}, desktop: A}}, replacingB: {align: {views: {}, desktop: Replacement}}, binding: {align: {views: {"align/main": Batch}}}, empty: {}, align: {align}, shared: {a: {views: {}, desktop: A}, b: {views: {}, desktop: B}}, b: {b: {views: {}, desktop: B}} }
function Test() {
  const [mode, setMode] = useState("empty")
  const [card, setCard] = useState(false)
  const [obj, setObject] = useState({kind:"test",id:"fixture"})
  const [refs, setRefs] = useState(["https://example.test/reference"])
  window.desktopTest = { setMode, setCard, setObject, setRefs, refs: detectCiteRefs, template: getCiteTemplate, windows: () => deskState().wins, getObjectActions, registerObjectAction, createObjectActionContext, showObjectActionToast, legacyOwner: id => { deskState().wins.find(w => w.id===id).module="surface" }, actions: () => getObjectActions({kind: "test", id: "fixture"}).map(a=>a.id) }
  return <><Page modules={choices[mode]} /><div data-test-tray="true" className="fixed top-10 left-4"><ChatInlineCardPiece card={{id:"tray-fixture",kind:"info",status:"pending",payload:{refs}}}/></div><div data-test-object="true" className="fixed top-32 left-4 z-50"><ObjectActionsMenu obj={obj} showQuickRow /></div>{card && <div data-test-card="true" className="fixed top-12 left-12 z-50"><CardView card={{id: "test-card", kind: "align", status: "", title: "Proposal fixture", payload: {summary: "Owned renderer"}}} /></div>}</>
}
createRoot(document.getElementById("root")).render(<StrictMode><Test /></StrictMode>)
`
  const calls = []
  injected = await injectedFixture({ aliases: browserFixtureAliases(), sources: [collectionDirectory()],entry, resolveDir:fixture, request:transport.request, onEvent(method,p) {
    if (method === "Network.requestWillBeSent") calls.push(p.request.url)
    if (method === "Runtime.exceptionThrown") errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text)
  }})
  page=injected.page
  transport.emit=injected.emit
  const base=injected.base, url=base+"/desktop-fixture"
  const ev = s => page.evaluate(s)
  const until = async (s) => { for (let i=0;i<150;i++) { if(await ev(`!!(${s})`)) return; await sleep(100) } throw Error(`Timed out: ${s}\n${await ev("document.body.innerText")}\n${JSON.stringify(errors)}`) }
  const viewport = async width => { await page.send("Emulation.setDeviceMetricsOverride", {width, height: 900, deviceScaleFactor: 1, mobile: false}); await sleep(250) }
  const shot = async name => { const r=await page.send("Page.captureScreenshot",{format:"png"}); writeFileSync(join(out,`${name}.png`),Buffer.from(r.data,"base64")) }
  const canvas = `document.querySelector('[data-slot="desktop-canvas"]')`
  const pad = `document.querySelector('[data-slot="droppad-region"]')`
  const bar = `document.querySelector('[data-slot="droppad-bar-button"]')`
  // The canvas animates its padding (150ms): read it once no transition is running, so a slow
  // runner does not read it mid-way (39.7px for 40px).
  const insets = async () => {
    await sleep(200)
    for (let i = 0; i < 50 && (await ev(`${canvas}.getAnimations().some(a=>a.playState==='running')`)); i++) await sleep(100)
    return ev(`(()=>{const s=getComputedStyle(${canvas}); return [s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft]})()`)
  }
  const mode = async name => { await ev(`desktopTest.setMode(${JSON.stringify(name)})`); await sleep(350) }
  const key = async (key, code, modifiers=0) => {
    const windowsVirtualKeyCode = key==="Enter" ? 13 : key==="Escape" ? 27 : key==="Tab" ? 9 : 68
    await page.send("Input.dispatchKeyEvent", {type:"keyDown",key,code,modifiers,windowsVirtualKeyCode, ...(key==="Enter" ? { text:"\r" } : {})})
    await page.send("Input.dispatchKeyEvent", {type:"keyUp",key,code,modifiers,windowsVirtualKeyCode})
    await sleep(250)
  }
  await viewport(1280)
  await page.send("Page.navigate", {url})
  await until(canvas)
  // Reach both dropdowns by keyboard. An orphaned portal can cover the
  // workspace even though neither trigger owns focus any longer.
  const visibleTip = label => `Array.from(document.querySelectorAll('[data-slot="tooltip-content"]')).some(e=>e.getBoundingClientRect().width && e.textContent.startsWith('${label}'))`
  for (const label of ["Menu", "Theme:"]) {
    await key("Tab", "Tab")
    await until(`document.activeElement.getAttribute("aria-label")?.startsWith('${label}')`)
    await until(visibleTip(label))
  }
  await key("Tab", "Tab")
  await until(`!(${visibleTip("Menu")}) && !(${visibleTip("Theme:")})`)
  checks.push("bar hints close when keyboard focus leaves the dropdowns")
  check("empty shell has no DropPad", !(await ev(`!!${bar}`)))
  check("empty shell has no module DropPad requests", !calls.some(u=>u.includes("/api/m/align/droppads")))
  check("empty shell has no DropPad object action", !(await ev(`desktopTest.actions().includes('builtin.send-droppad')`)))
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  check("chat reference tray hides absent contribution action", !(await ev(`document.querySelector('[data-test-tray]').innerText.includes('Add all to Drop Pad')`)))
  await viewport(390)
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  check("narrow empty shell stays free of DropPad", !(await ev(`!!${bar}`)))
  await shot("empty-390")
  await viewport(1280)
  await ev("desktopTest.setCard(true)")
  await until(`document.querySelector('[data-test-card]').innerText.includes('align')`)
  check("unregistered module card uses generic fallback", !(await ev(`!!document.querySelector('[data-slot="card-align-proposal"]')`)))
  await ev("desktopTest.setCard(false)")
  await mode("shared")
  check("contribution gets its owning API", await ev(`!!document.querySelector('[data-test-api="/api/m/a/probe"]')`))
  assert.deepEqual(await insets(), ["0px","312px","202px","0px"])
  await mode("b")
  assert.deepEqual(await insets(), ["0px","100px","202px","0px"])
  await mode("empty")
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  await ev("window.lateReservation({right: 999})")
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  checks.push("shared reservations combine and clean up on unmount under StrictMode; late writes are ignored")
  // Same module ID, different component instance: no reservation may survive its owner.
  await mode("replacingA")
  assert.deepEqual(await insets(), ["0px","312px","0px","0px"])
  await ev("window.departedA = window.reservationA")
  await mode("replacingB")
  await until(`document.querySelector('[data-test-replacement]')`)
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  checks.push("same-module component replacement clears the departed reservation")
  await ev("window.departedA({right: 999})")
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  await ev("window.reservationReplacement({bottom: 40}); window.departedA({right: 999})")
  assert.deepEqual(await insets(), ["0px","0px","40px","0px"])
  checks.push("departed callback cannot reserve space or overwrite its replacement")
  await ev("window.departedReplacement = window.reservationReplacement")
  await mode("replacingA")
  await ev("window.departedA({right: 999}); window.departedReplacement({bottom: 999})")
  assert.deepEqual(await insets(), ["0px","312px","0px","0px"])
  check("returning to the same component type creates a fresh reservation callback", await ev("window.reservationA !== window.departedA"))
  await mode("empty")
  await ev("window.reservationA({right: 999})")
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  await mode("align")
  await until(bar)
  await until(`desktopTest.actions().includes('builtin.send-droppad')`)
  check("chat reference tray offers mounted contribution action", await ev(`document.querySelector('[data-test-tray]').innerText.includes('Add all to Drop Pad')`))
  await ev("desktopTest.setCard(true)")
  await until(`document.querySelector('[data-slot="card-align-proposal"]')`)
  checks.push("ModuleWeb.cards registers Align's owned renderer")
  await ev("desktopTest.setCard(false)")
  await key("d","KeyD",3) // Ctrl + Alt
  await until(pad)
  check("manifest keyboard command opens and focuses DropPad", await ev(`${pad}.contains(document.activeElement)`))
  await key("Escape","Escape")
  await until(`document.querySelector('[data-slot="droppad-puck"]')`)
  await key("d","KeyD",3)
  check("toggle hides minimised puck", !(await ev(`!!document.querySelector('[data-slot="droppad-puck"]')`)))
  await ev(`${bar}.click()`)
  await until(pad)
  // Real DataTransfer drop into the toolbar, persisted through the owning API.
  await ev(`(()=>{const dt=new DataTransfer();dt.setData('text/plain','https://example.test/drop-fixture');${bar}.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}))})()`)
  await until(`${pad}?.innerText.includes('example.test')`)
  check("drop persists to Align", (await (await mockFetch(`${base}/api/m/align/droppads`)).json()).some(p=>p.items.some(i=>i.ref_or_path==='https://example.test/drop-fixture')))
  // Drag the grip to the right edge using actual pointer input.
  const grip = await ev(`(()=>{const r=document.querySelector('[aria-label="Move the Drop Pad. Drag to an edge to dock."]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
  const edge = await ev(`(()=>{const r=${canvas}.getBoundingClientRect();return {x:r.right-15,y:r.y+120}})()`)
  await page.send("Input.dispatchMouseEvent", {type:"mousePressed",...grip,button:"left",clickCount:1})
  await page.send("Input.dispatchMouseEvent", {type:"mouseMoved",...edge,button:"left",buttons:1})
  await page.send("Input.dispatchMouseEvent", {type:"mouseReleased",...edge,button:"left",clickCount:1})
  await until(`${pad}?.dataset.dock==='right'`)
  assert.deepEqual(await insets(), ["0px","312px","0px","0px"])
  await shot("docked-1280")
  const saved = await ev(`localStorage.getItem('surface.droppad.place.v1')`)
  check("docking persists the existing storage key", JSON.parse(saved).dock==='right')
  await mode("empty")
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  check("unmount removes toolbar, pad and action", !(await ev(`!!(${bar} || ${pad}) || desktopTest.actions().includes('builtin.send-droppad')`)))
  check("chat action disappears on unmount", !(await ev(`document.querySelector('[data-test-tray]').innerText.includes('Add all to Drop Pad')`)))
  await key("d","KeyD",3)
  check("unmounted toggle listener does not change saved position", saved === await ev(`localStorage.getItem('surface.droppad.place.v1')`))
  await mode("align")
  await until(`${pad}?.dataset.dock==='right'`)
  assert.deepEqual(await insets(), ["0px","312px","0px","0px"])
  await viewport(390)
  assert.deepEqual(await insets(), ["0px","0px","0px","0px"])
  check("narrow pad fits canvas width", await ev(`(()=>{const p=${pad}.getBoundingClientRect(),c=${canvas}.getBoundingClientRect();return p.left>=c.left && p.right<=c.right+1})()`))
  await shot("narrow-390")
  await viewport(1280)
  assert.deepEqual(await insets(), ["0px","312px","0px","0px"])
  checks.push("narrow mode releases strip and wide mode restores persisted dock")
  for (const dock of ["left","bottom",null]) {
    await mode("empty")
    await ev(`localStorage.setItem('surface.droppad.place.v1',JSON.stringify({...JSON.parse(${JSON.stringify(saved)}),dock:${JSON.stringify(dock)},pos:{x:200,y:160}}))`)
    await mode("align")
    await until(pad)
    assert.deepEqual(await insets(), dock==='left'?["0px","0px","0px","312px"]:dock==='bottom'?["0px","0px","202px","0px"]:["0px","0px","0px","0px"])
    await shot(`${dock || 'floating'}-1280`)
  }
  checks.push("left/bottom/floating reservations preserve dimensions")
  // Float to a new position, reload, and verify that the stored anchor is drawn again.
  const floatGrip = await ev(`(()=>{const r=document.querySelector('[aria-label="Move the Drop Pad. Drag to an edge to dock."]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
  await page.send("Input.dispatchMouseEvent", {type:"mousePressed",...floatGrip,button:"left",clickCount:1})
  await page.send("Input.dispatchMouseEvent", {type:"mouseMoved",x:floatGrip.x-70,y:floatGrip.y+70,button:"left",buttons:1})
  await page.send("Input.dispatchMouseEvent", {type:"mouseReleased",x:floatGrip.x-70,y:floatGrip.y+70,button:"left",clickCount:1})
  await sleep(250)
  const placed = await ev(`JSON.parse(localStorage.getItem('surface.droppad.place.v1'))`)
  check("floating drag saves a changed anchor", placed.pos.x!==200 && placed.pos.y!==160 && placed.dock===null)
  await page.send("Page.navigate",{url})
  await until(canvas)
  await mode("align")
  await until(pad)
  check("floating anchor survives page reload", await ev(`${pad}.style.left===${JSON.stringify(placed.pos.x+'px')} && ${pad}.style.top===${JSON.stringify(placed.pos.y+'px')}`))
  // Remove the module while a drag is active. Pointer and command listeners must be gone.
  const movingGrip = await ev(`(()=>{const r=document.querySelector('[aria-label="Move the Drop Pad. Drag to an edge to dock."]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
  await page.send("Input.dispatchMouseEvent",{type:"mousePressed",...movingGrip,button:"left",clickCount:1})
  await page.send("Input.dispatchMouseEvent",{type:"mouseMoved",x:movingGrip.x+20,y:movingGrip.y+20,button:"left",buttons:1})
  const beforeUnmount = await ev(`localStorage.getItem('surface.droppad.place.v1')`)
  await mode("empty")
  await page.send("Input.dispatchMouseEvent",{type:"mouseMoved",x:1200,y:400,button:"left",buttons:1})
  await page.send("Input.dispatchMouseEvent",{type:"mouseReleased",x:1200,y:400,button:"left",clickCount:1})
  check("unmount cancels active drag listeners", beforeUnmount === await ev(`localStorage.getItem('surface.droppad.place.v1')`))

  // The real single-object and tray placements use the same existing registry.
  const quick = `document.querySelector('[data-test-object] [aria-label="Send to Drop Pad"]')`
  const trayButton = `Array.from(document.querySelectorAll('[data-test-tray] button')).find(b=>b.textContent.includes('Add all to Drop Pad'))`
  const toast = `document.querySelector('[data-slot="object-action-toast"]')?.textContent || ''`
  const storedItems = async () => (await (await mockFetch(`${base}/api/m/align/droppads`)).json()).flatMap(p=>p.items)
  await ev(`(()=>{
    const native = window.fetch.bind(window)
    window.actionProbe = {calls:[], held:[], hold:null, fail:false}
    window.fetch = (input, init={}) => {
      const p=window.actionProbe, method=init.method || 'GET'
      if(!String(input).includes('/api/m/align/droppads')) return native(input,init)
      p.calls.push({method,url:String(input),body:init.body})
      if(p.hold===method) return new Promise(resolve=>p.held.push(() => resolve(method==='GET' ? new Response('[]',{status:200}) : p.fail ? new Response(JSON.stringify({error:'Fixture save failed'}),{status:500}) : native(input,init))))
      if(p.fail && method==='PUT') return Promise.resolve(new Response(JSON.stringify({error:'Fixture save failed'}),{status:500}))
      return native(input,init)
    }
    window.releaseActions = () => {const p=actionProbe; p.hold=null; p.held.splice(0).forEach(fn=>fn())}
  })()`)
  await mode('align')
  await until(quick)
  const createdPad = await mockFetch(`${base}/api/m/align/droppads`,{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({id:'dp_selected',title:'Selected fixture',mode:'collection',operation:'reference',items:[]})})
  assert(createdPad.ok)
  await sleep(300)
  for (const width of [1280,390]) {
    await viewport(width)
    // Use the real pad chooser: the action must follow selection without re-registering.
    await ev(`document.querySelector('[aria-label$=". Switch pad"]').click()`)
    await until(`Array.from(document.querySelectorAll('[role="menuitem"]')).some(e=>e.textContent.includes('Selected fixture'))`)
    await ev(`Array.from(document.querySelectorAll('[role="menuitem"]')).find(e=>e.textContent.includes('Selected fixture')).click()`)
    await until(`document.querySelector('[aria-label="Pad: Selected fixture. Switch pad"]')`)
    for (const [kind,path,expected] of [['files.file','/fixture/file-'+width,'file'],['path','/fixture/path-'+width,'file'],['test',null,'ref'],['url',null,'link']]) {
      const obj={kind,id:kind==='url'?`https://example.test/object-${width}`:`object-${kind}-${width}`,title:`Object ${kind} ${width}`,...(path?{path}:{})}
      const ref=path || (kind==='url'?obj.id:`${kind}:${obj.id}`)
      await ev(`desktopTest.setObject(${JSON.stringify(obj)});desktopTest.showObjectActionToast('')`)
      await until(quick)
      const def = await ev(`(()=>{const a=desktopTest.getObjectActions(${JSON.stringify(obj)}).find(a=>a.id==='builtin.send-droppad');return [a.label,a.icon,a.group,a.order,a.quick]})()`)
      assert.deepEqual(def,['Send to Drop Pad','folder-input','share',15,true])
      await ev(`${quick}.click()`)
      await until(`(${toast}).includes(${JSON.stringify(`Added ${obj.title} to Drop Pad`)})`)
      const item=(await storedItems()).find(i=>i.ref_or_path===ref)
      assert(item && item.kind===expected && item.label===obj.title)
    }
    // Simulate returning to a control at the bottom edge while the real
    // confirmation is still mounted. Its position must follow focus changes.
    await ev(`(()=>{
      const host = document.querySelector('[data-test-object]')
      host.style.cssText = 'top:auto;left:auto;right:1rem;bottom:1rem'
      ${quick}.focus()
    })()`)
    check(`notice clears focused action at ${width}`, await ev(`(()=>{
      const a = document.activeElement.getBoundingClientRect()
      const b = document.querySelector('[data-slot="object-action-toast"]').getBoundingClientRect()
      return document.activeElement === ${quick} && b.bottom < a.top
    })()`))
    await ev(`document.querySelector('[data-test-object]').removeAttribute('style')`)
    const selectedPads=await (await mockFetch(`${base}/api/m/align/droppads`)).json()
    check(`object actions write the selected pad at ${width}`,selectedPads.find(p=>p.id==='dp_selected').items.some(i=>i.ref_or_path===`test:object-test-${width}`) && !selectedPads.find(p=>p.id==='dp_scratch').items.some(i=>i.ref_or_path===`test:object-test-${width}`))
    const refs=[`https://example.test/tray-${width}`,`test:tray-${width}`]
    await ev(`desktopTest.setRefs(${JSON.stringify(refs)});desktopTest.showObjectActionToast('')`)
    await until(trayButton)
    check(`tray ${width} exposes only its applicable contributed button`,await ev(`document.querySelectorAll('[data-slot="chat-piece-tray"] > div:last-child > button').length===1 && ${trayButton}.className.includes('gap-1') && !!${trayButton}.querySelector('svg')`))
    await ev(`${trayButton}.click()`)
    await until(`(${toast}).includes('Added 2 references to Drop Pad')`)
    const items=await storedItems()
    assert.equal(items.filter(i=>i.ref_or_path===refs[1]).length,1)
    assert.equal(items.find(i=>i.ref_or_path===refs[0]).kind,'link')
    assert.equal(items.find(i=>i.ref_or_path===refs[1]).kind,'ref')
    const before=await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`)
    await ev(`${trayButton}.click()`)
    await until(`(${toast}).includes('Already in')`)
    assert.equal(await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`),before)
    await ev(`(()=>{
      const obj={kind:'surface.reference-tray',id:'duplicate-fixture',meta:{refs:['test:batch-duplicate-${width}','test:batch-duplicate-${width}']}}
      window.batchDone=false
      desktopTest.getObjectActions(obj,{excludeBuiltins:true})[0].run(obj,{}).then(()=>window.batchDone=true)
    })()`)
    await until('window.batchDone')
    assert.equal((await storedItems()).filter(i=>i.ref_or_path===`test:batch-duplicate-${width}`).length,1)
    checks.push(`single-object quick actions and tray persist correct classifications with dedup at ${width}`)
    // Both rendered placements must await the failed write, never announce success.
    await ev(`actionProbe.fail=true; actionProbe.hold='PUT'; desktopTest.setObject({kind:'test',id:'failed-${width}',title:'Failed ${width}'});desktopTest.showObjectActionToast('')`)
    await sleep(100)
    await ev(`${quick}.click()`)
    await until(`actionProbe.held.length===1`)
    check(`single ${width} has no premature success on pending failure`,await ev(`(${toast})===''`))
    await ev('releaseActions()')
    await until(`(${toast}).includes('Fixture save failed')`)
    assert(!(await storedItems()).some(i=>i.ref_or_path===`test:failed-${width}`))
    await ev(`actionProbe.hold='PUT';desktopTest.setRefs(['test:failed-tray-${width}']);desktopTest.showObjectActionToast('')`)
    await sleep(100)
    await ev(`${trayButton}.click()`)
    await until(`actionProbe.held.length===1`)
    check(`tray ${width} has no premature success on pending failure`,await ev(`(${toast})===''`))
    await ev('releaseActions()')
    await until(`(${toast}).includes('Fixture save failed')`)
    assert(!(await storedItems()).some(i=>i.ref_or_path===`test:failed-tray-${width}`))
    await shot(`actions-${width}`)
    await ev(`actionProbe.fail=false`)
    checks.push(`single-object and tray failed writes show failure without optimistic success at ${width}`)
  }
  await viewport(1280)
  await ev(`(()=>{
    const a=desktopTest.getObjectActions({kind:'test',id:'concurrent'}).find(a=>a.id==='builtin.send-droppad')
    window.concurrentDone=false
    Promise.all([a.run({kind:'test',id:'concurrent-a'},{}),a.run({kind:'test',id:'concurrent-a'},{}),a.run({kind:'test',id:'concurrent-b'},{})]).then(()=>window.concurrentDone=true)
  })()`)
  await until('window.concurrentDone')
  const concurrentItems=await storedItems()
  assert.equal(concurrentItems.filter(i=>i.ref_or_path==='test:concurrent-a').length,1)
  assert.equal(concurrentItems.filter(i=>i.ref_or_path==='test:concurrent-b').length,1)
  checks.push('concurrent additions serialize without lost items or duplicate persistence')
  // Hold a real in-flight write and enqueue another. Replacement invalidates both
  // retained callbacks and queued work, but an already-issued request can complete.
  await ev(`(()=>{
    const obj={kind:'test',id:'inflight',title:'In flight'}
    window.oldSingle=desktopTest.getObjectActions(obj).find(a=>a.id==='builtin.send-droppad')
    window.oldTray=desktopTest.getObjectActions({kind:'surface.reference-tray',id:'tray',meta:{refs:['test:late-tray']}},{excludeBuiltins:true})[0]
    actionProbe.calls=[];actionProbe.hold='PUT';desktopTest.showObjectActionToast('')
    window.jobs=Promise.all([oldSingle.run(obj,{}),oldSingle.run({kind:'test',id:'queued',title:'Queued'},{})])
  })()`)
  await until(`actionProbe.held.length===1`)
  check('no success before the actual write resolves',await ev(`(${toast})===''`))
  await mode('replacingB')
  await ev(`oldSingle.run({kind:'test',id:'departed'},{});oldTray.run({kind:'surface.reference-tray',id:'late',meta:{refs:['test:departed-tray']}},{})`)
  await ev(`releaseActions();window.jobs.then(()=>window.jobsDone=true)`)
  await until('window.jobsDone')
  assert.equal(await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`),1)
  check('replacement suppresses late feedback and queued writes',await ev(`(${toast})===''`))
  assert(!(await storedItems()).some(i=>['test:queued','test:departed','test:departed-tray'].includes(i.ref_or_path)))
  check('same-module replacement removes both rendered actions',await ev(`!${quick} && !(${trayButton})`))
  await mode('align')
  await until(quick)
  check('A to B to A gets a fresh object action callback',await ev(`desktopTest.getObjectActions({kind:'test',id:'x'}).find(a=>a.id==='builtin.send-droppad').run!==oldSingle.run`))
  const writes=await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`)
  await ev(`oldSingle.run({kind:'test',id:'old-again'},{});oldTray.run({kind:'surface.reference-tray',id:'old-again',meta:{refs:['test:old-again']}},{})`)
  await sleep(150)
  assert.equal(await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`),writes)
  await ev(`desktopTest.setObject({kind:'test',id:'returned',title:'Returned'})`)
  await sleep(100)
  await ev(`${quick}.click()`)
  await until(`(${toast}).includes('Added Returned to Drop Pad')`)
  check('new incarnation writes successfully while departed callbacks stay inert',(await storedItems()).some(i=>i.ref_or_path==='test:returned'))
  await ev(`window.removedAction=desktopTest.getObjectActions({kind:'test',id:'removed'}).find(a=>a.id==='builtin.send-droppad')`)
  await mode('empty')
  const after=await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`)
  await ev(`removedAction.run({kind:'test',id:'removed'},{})`)
  await sleep(100)
  assert.equal(await ev(`actionProbe.calls.filter(c=>c.method==='PUT').length`),after)
  checks.push('removed contribution retained action cannot initiate a write')
  // A delayed initial read must not create the default pad after its owner leaves.
  await ev(`actionProbe.calls=[];actionProbe.hold='GET'`)
  await mode('align')
  await until('actionProbe.held.length>0')
  await mode('empty')
  await ev('releaseActions()')
  await sleep(150)
  check('departed refresh never creates a pad after its delayed read',await ev(`!actionProbe.calls.some(c=>c.method==='POST')`))
  // Exercise the existing registry's disposer/child callback identity, independently
  // of the module's own unmount guard, including reuse of the exact same definition.
  check('old registry disposer and retained callbacks cannot delete or run a replacement',await ev(`(()=>{
    let runs=0;const obj={kind:'fixture.registry',id:'x'}
    const def={id:'fixture.identity',label:'Fixture',when:o=>o.kind===obj.kind,run:()=>{runs++},children:[{id:'child',label:'Child',run:()=>{runs++}}]}
    const first=desktopTest.registerObjectAction(def)
    const a=desktopTest.getObjectActions(obj,{excludeBuiltins:true})[0]
    const second=desktopTest.registerObjectAction(def)
    first(); a.run(obj,{});a.children[0].run(obj,{})
    const b=desktopTest.getObjectActions(obj,{excludeBuiltins:true})[0]
    b.run(obj,{});second();b.run(obj,{})
    return runs===1 && !desktopTest.getObjectActions(obj,{excludeBuiltins:true}).length
  })()`))

  // A saved window may retain its former module owner. The current manifest binds API routes.
  const api = async (path, body) => {
    const r = await mockFetch(base+path,{method: body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",Origin:base},body:body===undefined?undefined:JSON.stringify(body)})
    assert(r.ok,`${path}: ${r.status}`)
    return r.json()
  }
  await mode("binding")
  const opened = (await api("/api/desk/actions",{type:"open",view:"surface.align"})).window
  await until(`document.querySelector('[data-window-api]')`)
  // Inject only the legacy field into the test's cached snapshot, then remount the view.
  // Production still exclusively receives desk state from its server stream.
  await ev(`desktopTest.legacyOwner(${JSON.stringify(opened.id)})`)
  await mode("empty")
  await mode("binding")
  await until(`document.querySelector('[data-window-api="/api/m/align/probe"]')`)
  checks.push("saved compatibility view binds API to current manifest owner")
  const resizeDesk = async (width,height) => {
    await page.send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false})
    await sleep(300)
  }
  const controls = "document.querySelector('[data-slot=window-controls]')"
  await until(controls)
  await ev(`${controls}.querySelector('button').focus()`)
  await key("Tab","Tab")
  await until(`(()=>{
    const bar=${controls}, frame=bar.closest('[data-slot=window-manager]').getBoundingClientRect()
    if (!bar.contains(document.activeElement)) return false
    return [...bar.querySelectorAll("button")].every(el=>{
      const r=el.getBoundingClientRect()
      return r.top>=frame.top && r.right<=frame.right && r.bottom<=frame.bottom
    })
  })()`)
  checks.push("keyboard window controls fit inside the clipped desk")
  await until(visibleTip("Close"))
  await sleep(300)
  check("the side hint clears the focused Close button", await ev(`(()=>{
    const tip=[...document.querySelectorAll('[data-slot="tooltip-content"]')].find(el=>el.textContent.startsWith("Close") && el.getBoundingClientRect().width)
    const arrow=tip?.lastElementChild?.getBoundingClientRect()
    return arrow && arrow.right<=document.activeElement.getBoundingClientRect().left
  })()`))
  await resizeDesk(390,320)
  const scroller = "document.querySelector('[data-window-api]')"
  await ev(`${scroller}.scrollTop=75`)
  await until(`${scroller}.scrollTop>0`)
  await sleep(150)
  const decision = "document.querySelector('[data-window-api] aside button')"
  transport.rejectNextEdit = true
  await ev(`${decision}.click()`)
  const canLeave = 'window.dispatchEvent(new Event("beforeunload", {cancelable:true}))'
  const dirty = `desktopTest.windows().find(w=>w.id===${JSON.stringify(opened.id)})?.dirty`
  check("reload is guarded during a transient failure to report an edit", !(await ev(canLeave)))
  await until(dirty)
  check("the dirty report recovers without a stream reconnect", !transport.rejectNextEdit)
  const other = (await api("/api/desk/actions",{type:"open",view:"surface.requests"})).window
  await until(`!window.batchActive && !${decision}`)
  const requestsReady = "document.body.innerText.includes('Nothing is waiting on you')"
  await until(requestsReady)
  await ev("window.cleanupBatch(); window.rejectSave()")
  await sleep(150)
  check("suspending a draft and a rejected write leave close protection intact", await ev(dirty))
  await api("/api/desk/actions",{type:"focus",id:opened.id})
  await until(`window.batchActive && ${decision}?.textContent==='Retry'`)
  await until(`${scroller}.scrollTop>0`)
  checks.push("a scrolled pane retains its reading position when its module returns")
  checks.push("background effects pause and an outstanding rejection survives a module switch")
  await api("/api/desk/actions",{type:"close",id:other.id})

  await resizeDesk(1280,420)
  await ev("document.querySelector('[data-window-api] [data-surface-metric]:last-child').focus()")
  await key("Tab","Tab")
  const visibleDecision = `(()=>{
    const button=${decision}
    if (!button || document.activeElement!==button || !button.matches(":focus-visible")) return false
    const r=button.getBoundingClientRect(), pane=button.closest("[data-window-api]").getBoundingClientRect()
    return r.top>pane.top && r.bottom<pane.bottom && r.bottom<=innerHeight
  })()`
  await until(visibleDecision)
  await resizeDesk(390,420)
  await until(visibleDecision)
  await resizeDesk(390,320)
  await until(visibleDecision)
  await viewport(1280)
  await until(visibleDecision)
  checks.push("the focused inspector decision stays visible through reflow and height changes")
  for (const width of [1280,390]) {
    await resizeDesk(width,420)
    await ev(`${decision}.focus()`)
    await key("Enter","Enter")
    await until(dirty)
    await until(`${decision}.matches(':focus-visible[aria-disabled=true]') && Number(getComputedStyle(${decision}).opacity)<1`)
    checks.push(`pending inspector action retains keyboard focus and looks disabled at ${width}`)
    const away = (await api("/api/desk/actions",{type:"open",view:"surface.requests"})).window
    await until(`!window.batchActive && !${decision}`)
    await until(requestsReady)
    await ev("window.cleanupBatch()")
    await sleep(150)
    check(`ordinary cleanup keeps the hidden draft at ${width}`, await ev(dirty))
    check(`a dirty background window guards reload at ${width}`, !(await ev(canLeave)))
    await ev("window.acceptSave()")
    await until(`(${dirty})===false && !window.batchActive`)
    await until(canLeave)
    checks.push(`a settled background save releases reload protection at ${width}`)
    await api("/api/desk/actions",{type:"close",id:away.id})
    await until(`window.batchActive && ${decision}?.textContent==='Saved'`)
    checks.push(`confirmed background save clears only its window's warning at ${width}`)
  }
  await viewport(1280)
  const inline = "document.querySelector('[data-window-api] [data-slot=inline-edit]')"
  await ev(`${inline}.querySelector('button').click()`)
  await until(`document.activeElement===${inline}.querySelector('input')`)
  check("opening the prefilled editor alone does not guard reload", await ev(canLeave))
  await page.send("Input.insertText", {text:"Draft batch"})
  await until(dirty)
  await ev(`${inline}.querySelector('input').setSelectionRange(5,5)`)
  const hideEdit = (await api("/api/desk/actions",{type:"open",view:"surface.requests"})).window
  await until("!window.batchActive")
  check("unstaged inline text guards a suspended window", !(await ev(canLeave)))
  await api("/api/desk/actions",{type:"close",id:hideEdit.id})
  await until(`${inline}?.querySelector('input')?.value==='Draft batch'`)
  await ev("window.acceptSave()")
  check("an earlier save cannot clear a newer inline draft", !(await ev(canLeave)))
  await ev(`${inline}.querySelector('input').focus()`)
  await page.send("Input.insertText", {text:"ing"})
  check("resuming the draft preserves the insertion point", await ev(`${inline}.querySelector('input').value==='Drafting batch'`))
  await key("Escape","Escape")
  await until(`${inline}?.querySelector('button') && !(${dirty}) && ${canLeave}`)
  checks.push("cancelling the only inline draft releases reload and close protection")
  await api("/api/desk/actions",{type:"close",id:opened.id})
  await until(`!${decision}`)
  const reopened = (await api("/api/desk/actions",{type:"open",view:"surface.align"})).window
  await until(`${decision}?.textContent==='Save'`)
  checks.push("closing a window discards its previous decision state")
  const currentMetric = "document.querySelector('[data-surface-metric][aria-current=true]')"
  await until(`${currentMetric}?.textContent.includes("Maps")`)
  await ev("document.querySelector('[data-surface-metric]:last-child').click()")
  await until(`${currentMetric}?.textContent.includes("Negatives")`)
  await ev(`${decision}.focus()`)
  check("the inspected metric stays current after focus moves", await ev(`${currentMetric}.textContent.includes("Negatives")`))
  // The corner controls and the tab strip both expose Close. A second
  // Enter must never close the next window in the same screen position.
  for (const from of [controls, "document.querySelector('[data-slot=window-tabs]')"]) {
    const top = (await api("/api/desk/actions",{type:"open",view:"surface.requests"})).window
    const close = `${from}?.querySelector('button[aria-label="Close surface.requests"]')`
    await until(close)
    await ev(`${close}.focus()`)
    await key("Enter","Enter")
    await until(`!desktopTest.windows().some(w=>w.id===${JSON.stringify(top.id)})`)
    await until(`document.activeElement===${controls} || document.activeElement.matches('[data-task-active=true] button[aria-current=true]')`)
    await key("Enter","Enter")
    check("repeat Enter leaves the replacement window open from "+from, await ev(`desktopTest.windows().some(w=>w.id===${JSON.stringify(reopened.id)})`))
  }
  await api("/api/desk/actions",{type:"close",id:reopened.id})
  // Exercise the merged Page composition itself, with actual module definitions and
  // real card/Requests controls, not just isolated renderer registrations.
  // The proposal fixture uses the wire's empty open status; "pending" is an
  // unrecognized stored status and correctly renders a receipt without actions.
  await mode("unselected")
  check("compiled but server-unselected desktop does not mount", !(await ev(`document.querySelector('[data-test-api]')`)))
  for (const width of [1280,390]) {
    await viewport(width)
    await mode("combined")
    await until(bar)
    check(`selected scanner and template installed by Page at ${width}`, await ev(`desktopTest.refs('ops:example-flow').some(r=>r.kind==='ops.workstream') && !!desktopTest.template('ops.workstream')`))
    await ev("desktopTest.setCard(true)")
    await until(`document.querySelector('[data-slot="card-align-proposal"]')`)
    const before=transport.calls.length
    await ev(`Array.from(document.querySelectorAll('[data-test-card] button')).find(b=>b.textContent.includes('Open Visual Workbench')).click()`)
    await until(`desktopTest.windows().some(w=>w.view==='surface.align')`)
    check(`real proposal card receives actual host desk at ${width}`,transport.calls.slice(before).some(c=>c.path==='/api/desk/actions'&&c.body?.type==='open'&&c.body.view==='align'))
    await shot(`combined-card-${width}`)
    for(const win of await ev('desktopTest.windows()')) await api('/api/desk/actions',{type:'close',id:win.id})
    await ev("desktopTest.setCard(false)")
    const requestsBefore=transport.calls.length
    const requestWin=(await api('/api/desk/actions',{type:'open',view:'surface.requests'})).window
    await until(`document.querySelector('[data-window="${requestWin.id}"]')`)
    await until(`document.body.innerText.includes('Requests')`)
    for(let retry=0;retry<50&&!transport.calls.slice(requestsBefore).some(c=>c.path==='/api/m/chat/h/approvals');retry++) await sleep(50)
    check(`Page Requests binds selected owners at ${width}`,['/api/m/align/proposals','/api/m/chat/h/approvals'].every(path=>transport.calls.slice(requestsBefore).some(c=>c.path===path)))
    // Wait for the running view to settle before closing it. Merely seeing
    // a request start can tear down its response while Chrome intercepts it.
    await until(requestsReady)
    await shot(`combined-requests-${width}`)
    await api('/api/desk/actions',{type:'close',id:requestWin.id})
    // Retain compiled definitions, change server selection, and trigger Page's
    // composition effect. This must remove metadata, desktop and Requests together.
    transport.selected=['ops','registry','trackers']
    await mode('combinedAgain')
    check(`server deselection removes Align desktop/actions at ${width}`,!(await ev(`!!${bar} || desktopTest.actions().includes('builtin.send-droppad')`)))
    await ev('desktopTest.setCard(true)')
    await until(`document.querySelector('[data-test-card]').innerText.includes('no way to draw')`)
    await ev('desktopTest.setCard(false)')
    const noneBefore=transport.calls.length
    const noneWin=(await api('/api/desk/actions',{type:'open',view:'surface.requests'})).window
    await until(requestsReady)
    await sleep(350)
    check(`deselected Requests do not call departed owners at ${width}`,!transport.calls.slice(noneBefore).some(c=>c.path.startsWith('/api/m/align/')||c.path.startsWith('/api/m/chat/')))
    await api('/api/desk/actions',{type:'close',id:noneWin.id})
    await mode('empty')
    check(`Page cleanup removes scanners/templates at ${width}`,await ev(`!desktopTest.refs('ops:example-flow').some(r=>r.kind==='ops.workstream') && !desktopTest.template('ops.workstream')`))
    transport.selected=['align','chat','ops','registry','trackers','a','b']
  }
  check("no uncaught browser exceptions", errors.length===0)
  assert.deepEqual(injected.errors, [], "no unexpected transport")
  writeFileSync(join(out,"report.json"),JSON.stringify({checks,errors,requests:transport.calls,transportErrors:injected.errors},null,2))
  console.log(`desktop contributions: ${checks.length} checks pass`)
} catch (error) {
  writeFileSync(join(out,"report.json"),JSON.stringify({checks,errors,error:String(error?.stack||error),requests:transport.calls,transportErrors:injected?.errors},null,2))
  throw error
} finally {
  await injected?.close()
  rmSync(fixture,{recursive:true,force:true})
}
