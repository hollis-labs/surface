/**
 * The bar's theme picker: one icon, beside the menu. Offers Surface Dark, Surface Light, or
 * Match system (plus the mono-everywhere type preference). The 13 legacy palettes stay available
 * in @hollis-labs/surface-theme and continue to render if explicitly set in settings.
 */
import { DEFAULT_PALETTE, paletteById, SURFACE_DARK, SURFACE_LIGHT, type TypeStyle } from "@hollis-labs/surface-theme"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { IconButton } from "@/components/ui/icon-button"
import { Icon, useSetting } from "../sdk"
import { setSetting } from "../sdk/runtime"
import { BarTip } from "./BarButton"

const THEME_OPTIONS = [
  { id: SURFACE_DARK.id, label: "Dark" },
  { id: SURFACE_LIGHT.id, label: "Light" },
  { id: "system", label: "Match system" },
] as const

export function ThemePicker() {
  const id = (useSetting<string>("surface.palette") ?? DEFAULT_PALETTE.id) as string
  const type = ((useSetting<string>("surface.type") ?? "mixed") === "mono" ? "mono" : "mixed") as TypeStyle
  const activeLabel =
    id === "system"
      ? "Match system"
      : id === SURFACE_DARK.id || id === "dark"
        ? "Dark"
        : id === SURFACE_LIGHT.id || id === "light"
          ? "Light"
          : (paletteById(id)?.name ?? DEFAULT_PALETTE.name)
  const radioValue =
    id === "dark" ? SURFACE_DARK.id : id === "light" ? SURFACE_LIGHT.id : id === "system" ? "system" : id
  const set = (key: string, value: string) => void setSetting(key, value).catch(() => {})
  return (
    <DropdownMenu>
      <BarTip label={`Theme: ${activeLabel}`}>
        <DropdownMenuTrigger
          render={
            <IconButton
              variant="chrome-icon"
              size="icon-xs"
              className="min-w-6"
              label={`Theme: ${activeLabel}. Change the theme or the type.`}
              icon={<Icon name="palette" size={14} />}
            />
          }
        />
      </BarTip>
      <DropdownMenuContent align="start" className="min-w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={radioValue} onValueChange={(v) => set("surface.palette", String(v))}>
            {THEME_OPTIONS.map((opt) => (
              <DropdownMenuRadioItem key={opt.id} value={opt.id}>
                <span>{opt.label}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Type</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={type} onValueChange={(v) => set("surface.type", String(v))}>
            <DropdownMenuRadioItem value="mixed">Default (sans chrome)</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="mono">Mono everywhere</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
