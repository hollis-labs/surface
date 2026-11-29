import * as React from "react"
import { cn } from "cn"

export type TypeRole = "meta" | "label" | "chrome" | "body" | "title" | "heading" | "reading"
const roles: Record<TypeRole, string> = {
  meta: "type-meta",
  label: "type-label",
  chrome: "type-chrome",
  body: "type-body",
  title: "type-title",
  heading: "type-heading",
  reading: "type-reading",
}

/** Semantic HTML and native ARIA role remain independent of visual typography. */
function Text<T extends React.ElementType = "span">({
  as,
  variant = "body",
  tone = "default",
  className,
  ...props
}: {
  as?: T
  variant?: TypeRole
  tone?: "default" | "muted"
  className?: string
} & Omit<React.ComponentPropsWithoutRef<T>, "as" | "variant" | "tone" | "className">) {
  const Tag = as ?? "span"
  return (
    <Tag
      data-slot="text"
      data-type-role={variant}
      className={cn(roles[variant], tone === "muted" && "text-muted-foreground", className)}
      {...props}
    />
  )
}

export { Text }
