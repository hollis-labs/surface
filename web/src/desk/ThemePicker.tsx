/**
 * The bar's theme picker: one icon, beside the menu. The palette and the type style are the app's live settings
 * (surface.palette, surface.type): choosing one here redraws the whole app at once, and it is
 * remembered for the app.
 */
import { DEFAULT_PALETTE, PALETTES, paletteById, type TypeStyle } from "@hollis-labs/surface-theme"
import { Button } from "@/components/ui/button"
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
import { Icon, useSetting } from "../sdk"
import { setSetting } from "../sdk/runtime"
import { BarTip } from "./BarButton"

/** A few of a palette's colours, as dots, by role. */
function Dots({ colors }: { colors: Record<string, string> }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
      {Object.entries(colors).map(([role, c]) => (
        <span key={role} className="size-2 rounded-full" style={{ background: c }} />
      ))}
    </span>
  )
}

export function ThemePicker() {
  const id = (useSetting<string>("surface.palette") ?? DEFAULT_PALETTE.id) as string
  const type = ((useSetting<string>("surface.type") ?? "mixed") === "mono" ? "mono" : "mixed") as TypeStyle
  const palette = paletteById(id) ?? DEFAULT_PALETTE
  const set = (key: string, value: string) => void setSetting(key, value).catch(() => {})
  return (
    <DropdownMenu>
      <BarTip label={`Theme: ${palette.name}`}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              className="h-6 min-w-6 rounded-sm px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground"
              aria-label={`Theme: ${palette.name}. Change the palette or the type.`}
            >
              <Icon name="palette" size={14} />
            </Button>
          }
        />
      </BarTip>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Palette</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={palette.id} onValueChange={(v) => set("surface.palette", String(v))}>
            {PALETTES.map((p) => (
              <DropdownMenuRadioItem key={p.id} value={p.id}>
                <Dots
                  colors={{ background: p.background, accent: p.accent, accent2: p.accent2 ?? p.cyan, red: p.red }}
                />
                <span>{p.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Type</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={type} onValueChange={(v) => set("surface.type", String(v))}>
            <DropdownMenuRadioItem value="mixed">Mixed (mono chrome)</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="mono">Mono everywhere</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
