import { ArrowLeft, X } from "lucide-react"
import * as React from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"

/**
 * RadialMenu: the drawing of a wheel of four or eight fixed places around a hub. It draws what it is
 * given and reports which place was pressed; it knows nothing of actions, the registry or the pointer.
 * Choosing, cancelling, keys and focus are the caller's (the page SDK's `RadialActions` does them for
 * Object Actions). Places run clockwise from the top and are addressed by number, so a place never
 * moves when its neighbour is disabled or empty.
 */

export type RadialMenuSlot = {
  /** 0 is the top; the rest follow clockwise. */
  slot: number
  label: string
  icon?: React.ReactNode
  /** A shortcut to show, usually the place's number. */
  keyHint?: string
  /** Choosing it opens more places. */
  submenu?: boolean
  /** Shown but not choosable; this is the reason. */
  disabled?: string
  /** Nothing is placed here: no control is drawn. */
  empty?: boolean
}

const TONES = [
  { fill: "fill-info", stroke: "stroke-info" },
  { fill: "fill-primary", stroke: "stroke-primary" },
  { fill: "fill-warning", stroke: "stroke-warning" },
  { fill: "fill-attention", stroke: "stroke-attention" },
] as const

const toneAt = (slot: number, count: number) => TONES[Math.floor((slot * TONES.length) / count)]

/** Where a place sits, as percentages of the wheel's box. Same geometry as the model's `radialPlace`. */
function placeAt(slot: number, count: number) {
  const angle = (slot * 2 * Math.PI) / count
  const radius = count > 4 ? 34 : 32
  return { left: `${50 + radius * Math.sin(angle)}%`, top: `${50 - radius * Math.cos(angle)}%` }
}

function Face({ count, active }: { count: number; active: number | null }) {
  const edge = Math.PI / count - 0.027
  const inner = count > 4 ? 86 : 81
  const at = (radius: number, side: number) => `${200 + side * radius * Math.sin(edge)} ${200 - radius * Math.cos(edge)}`
  const wedge = `M${at(180, -1)} A180 180 0 0 1 ${at(180, 1)} L${at(inner, 1)} A${inner} ${inner} 0 0 0 ${at(inner, -1)} Z`
  return (
    <svg viewBox="0 0 400 400" aria-hidden className="pointer-events-none absolute inset-0 size-full">
      <circle
        cx="200"
        cy="200"
        r="190"
        className="fill-none stroke-muted-foreground"
        strokeOpacity=".5"
        strokeDasharray="1 6.46"
        strokeWidth="3"
      />
      {Array.from({ length: count }, (_, i) => {
        const tone = toneAt(i, count)
        return (
          <g key={i} transform={`rotate(${(i * 360) / count} 200 200)`}>
            <path
              d={wedge}
              className={cn(tone.fill, tone.stroke, "motion-safe:transition-[fill-opacity,stroke-opacity] duration-150")}
              fillOpacity={active === i ? 0.22 : 0.055}
              strokeOpacity={active === i ? 0.9 : 0.23}
            />
            <circle cx="200" cy={200 - inner + 13} r={active === i ? 5 : 2.5} className={tone.fill} />
          </g>
        )
      })}
      <circle cx="200" cy="200" r="71" className="fill-background stroke-border" />
    </svg>
  )
}

type RadialMenuProps = Omit<React.ComponentProps<"div">, "children" | "title"> & {
  slots: readonly RadialMenuSlot[]
  /** Four or eight; the places are laid out for that many. */
  count: 4 | 8
  /** The current place: highlighted, and where the keyboard is. */
  active?: number | null
  /** Names the wheel for assistive technology. */
  title: string
  /** Inside a submenu the hub is Back; at the top it closes. */
  nested?: boolean
  /** One line under the hub: the current place, or why a choice was refused. */
  status?: React.ReactNode
  /** A choice is running: places do not respond. */
  busy?: boolean
  onSlotClick?: (slot: number, event: React.MouseEvent<HTMLButtonElement>) => void
  onHubClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  /** The wheel's own box, for turning a pointer position into a place. */
  faceRef?: React.Ref<HTMLDivElement>
}

function RadialMenu({
  slots,
  count,
  active = null,
  title,
  nested = false,
  status,
  busy = false,
  onSlotClick,
  onHubClick,
  faceRef,
  className,
  ...props
}: RadialMenuProps) {
  return (
    <div data-slot="radial-menu" data-count={count} className={cn("@container relative aspect-square w-full touch-none select-none rounded-full bg-popover shadow-surface-overlay", className)} {...props}>
      <div ref={faceRef} role="menu" aria-label={title} aria-orientation="horizontal" className="absolute inset-0">
        <Face count={count} active={active} />
        {slots.map((s) =>
          s.empty ? null : (
            <div
              key={s.slot}
              data-slot="radial-menu-place"
              data-state={s.disabled ? "disabled" : active === s.slot ? "active" : "idle"}
              className={cn("absolute flex -translate-1/2 flex-col items-center gap-0.5", s.disabled && "opacity-50")}
              style={placeAt(s.slot, count)}
            >
              {s.icon && (
                <span aria-hidden className="hidden text-muted-foreground @xs:block [&_svg:not([class*='size-'])]:size-4">
                  {s.icon}
                </span>
              )}
              <Button
                type="button"
                role="menuitem"
                size="xs"
                variant={active === s.slot ? "secondary" : "ghost"}
                data-radial-slot={s.slot}
                aria-label={s.submenu ? `${s.label} (submenu)` : s.label}
                aria-haspopup={s.submenu ? "menu" : undefined}
                aria-disabled={s.disabled || busy ? true : undefined}
                aria-description={s.disabled}
                aria-keyshortcuts={s.keyHint}
                aria-current={active === s.slot ? "true" : undefined}
                tabIndex={active === s.slot ? 0 : -1}
                title={s.disabled ?? s.label}
                onClick={(event) => onSlotClick?.(s.slot, event)}
              >
                {s.icon && (
                  <span aria-hidden className="@xs:hidden">
                    {s.icon}
                  </span>
                )}
                <span className="hidden max-w-24 truncate @xs:inline">{s.label}</span>
                {s.keyHint && <Kbd size="xs" className="hidden @xs:inline-flex">{s.keyHint}</Kbd>}
              </Button>
            </div>
          ),
        )}
        <div className="absolute top-1/2 left-1/2 -translate-1/2">
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="icon-lg"
            data-radial-hub=""
            aria-label={nested ? "Back" : "Close"}
            tabIndex={-1}
            onClick={onHubClick}
          >
            {nested ? <ArrowLeft /> : <X />}
          </Button>
        </div>
      </div>
      <p
        role="status"
        data-slot="radial-menu-status"
        className="pointer-events-none absolute top-1/2 left-1/2 mt-9 line-clamp-2 w-28 -translate-x-1/2 text-center type-label wrap-anywhere"
      >
        {status}
      </p>
    </div>
  )
}

export { RadialMenu, type RadialMenuProps }
