// Synthetic transport for the real Page/Desktop fixture; no app or data service.
export function desktopTransport() {
  const pads = new Map()
  const calls = []
  let serial = 0
  const state = { wins: [], focus: "", tree: { root: { type: "row" } }, layout: "tile", ratio: .56, rev: 0 }
  const transport = { calls, selected: ["align", "chat", "ops", "registry", "trackers", "a", "b"], emit: async () => {} }
  const event = (topic, data) => transport.emit({ topic, data })
  const views = [
    ["surface.align", "align", "align/main"], ["surface.droppad", "align", "align/droppad"],
    ["surface.trackers", "trackers", "trackers/main"], ["surface.requests", "surface", "surface/requests"]
  ].map(([id,module,entry]) => ({ id,module,title:id,render:{kind:"component",entry} }))
  transport.request = async (input, options = {}) => {
    const url = new URL(input, "http://fixture.test"), path = url.pathname, method = options.method || "GET"
    const body = options.body ? JSON.parse(options.body) : undefined
    calls.push({path,method,body})
    const send = value => Response.json(value)
    if (path === "/fixture-events") return send([{topic:"desk.changed",data:state}])
    if (path === "/api/app") return send({page_drafts:true,name:"fixture",title:"Fixture",modules:transport.selected.map(id=>({id,title:id})),views,commands:[{id:"droppad.toggle",title:"Toggle Drop Pad",keys:"Ctrl+Alt+D",module:"align",server:true}]})
    if (path === "/api/settings") return send([{full_key:"surface.top_bar",value:"show"}])
    if (method === "GET" && path === "/api/marks") return send([])
    if (path === "/api/cite") return send({kinds:[],config:{}})
    if (path === "/api/cite/resolve") return send({results:Object.fromEntries(url.searchParams.getAll("id").map(id=>[id,{title:id}]))})
    if (path === "/api/events") {if(body?.topic) await event(body.topic,body.data);return send({})}
    if (path === "/api/commands/droppad.toggle") {await event("align.droppad.toggle",{});return send({result:{}})}
    if (path === "/api/m/align/droppads") {
      if(method === "POST") {pads.set(body.id,body);await event("align.changed",{});return send(body)}
      return send([...pads.values()])
    }
    if (path.startsWith("/api/m/align/droppads/") && method === "PUT") {
      const id=decodeURIComponent(path.split('/').at(-1));const pad={...pads.get(id),...body};pads.set(id,pad)
      await event("align.changed",{});return send(pad)
    }
    if (path === "/api/m/chat/h/approvals") return send({approvals:[]})
    if (path === "/api/desk/actions") {
      let win
      if(body.type === "open") {
        const view=views.find(v=>v.id===body.view || v.module===body.view)
        if(!view) throw Error(`Unknown fixture view: ${body.view}`)
        win={id:`window-${++serial}`,view:view.id,module:view.module,title:body.title||view.title,args:body.args||{}}
        state.wins.push(win);state.focus=win.id
      } else if(body.type === "close") {state.wins=state.wins.filter(w=>w.id!==body.id);state.focus=state.wins.at(-1)?.id||""}
      else if(body.type === "focus") state.focus=body.id
      else if(body.type === "drafts") {
        if (transport.rejectNextEdit && body.drafts.dirty?.length) {
          transport.rejectNextEdit=false
          return Response.json({error:"try again"},{status:503})
        }
        for(const target of state.wins) target.dirty=!!body.drafts.dirty?.includes(target.id)
      }
      else if(body.type === "dirty") {
        const target=state.wins.find(w=>w.id===body.id)
        if(target) target.dirty=body.dirty
      }
      state.rev++
      state.tree={root:{type:"row",children:state.wins.length?[{type:"stack",id:"fixture-stack",wins:state.wins.map(w=>w.id),selected:Math.max(0,state.wins.findIndex(w=>w.id===state.focus))}]:[]}}
      await event("desk.changed",state)
      return send(win?{window:win}:{})
    }
    if (["/api/attend/settled","/api/cards","/api/cards/rules","/api/layouts","/api/m/align/proposals","/api/m/trackers/trackers"].includes(path)) return send([])
    if (path === "/api/ade") return send({attention:null,guide:null,report:null})
    if (path === "/api/attend") return send({items:[]})
    if (path === "/api/attend/seen") return send({})
    throw Error(`Unexpected desktop fixture transport: ${method} ${path}`)
  }
  return transport
}
