import * as React from "react"
import { cn } from "cn"
import "./agent-orb.css"

/**
 * An agent's identity: a small orb of woven rings in the agent's colour. `agent` picks the identity colour
 * (1 or 2: --sd-agent-1, --sd-agent-2), so two agents in one view are told apart by colour and never by
 * colour alone; always draw the agent's name beside it. Decorative: hidden from assistive technology
 * unless `label` gives it a name.
 */
function AgentOrb({
  agent = 1,
  size = 56,
  glow = false,
  label,
  className,
  ...props
}: Omit<React.ComponentProps<"svg">, "children"> & {
  agent?: 1 | 2
  /** Width and height in pixels. */
  size?: number
  /** A halo in the agent's colour around the orb, for a hero use. */
  glow?: boolean
  label?: string
}) {
  const slot = agent === 1 ? 0 : 1
  return (
    <svg
      data-slot="agent-orb"
      data-agent={agent}
      data-glow={glow ? "true" : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      width={size}
      height={size}
      viewBox="-18 -18 36 36"
      className={cn("shrink-0 rounded-full bg-desk", className)}
      {...props}
    >
      <circle className="orb-halo" r="16" />
      <circle className="orb-body" r="13.6" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((j) => (
        <ellipse
          key={j}
          className="orb-ring"
          data-bright={j % 3 === 0 ? "true" : undefined}
          rx="13.4"
          ry={4 + 2 * Math.sin(j + 2 * slot)}
          transform={`rotate(${j * 22.5 + slot * 17})`}
        />
      ))}
      <circle className="orb-spark" cx="-5" cy="-5" r="2" opacity=".75" />
    </svg>
  )
}

export { AgentOrb }
