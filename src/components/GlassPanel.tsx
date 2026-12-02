import type { ElementType, ReactNode } from "react";

interface GlassPanelProps {
  children: ReactNode;
  className?: string;
  as?: ElementType;
}

/**
 * Shared glassmorphic surface used by every floating HUD panel.
 * Keeps blur, border, shadow, and pointer-event behavior consistent.
 */
export function GlassPanel({
  children,
  className = "",
  as: Component = "section",
}: GlassPanelProps) {
  return (
    <Component
      className={`rounded-2xl border border-slate-800/90 bg-slate-950/75 shadow-xl shadow-black/30 backdrop-blur-md ${className}`}
    >
      {children}
    </Component>
  );
}