import { app, meta, modules } from "@surface/app"
import { mountPage } from "../../../web/src/boot"
import { galleryViews } from "../../../web/src/gallery"
import { demoMenu } from "./demo-menu"
import "./index.css"

mountPage({
  modules,
  core: galleryViews,
  app,
  meta: { ...meta, menu: { ...demoMenu, showViewDirectory: app.name === "basalisk" } },
})
