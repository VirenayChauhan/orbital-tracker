import type { ElementType, ReactNode } from "react";

interface GlassPanelProps {
  children: ReactNode;
  className?: string;
  as?: ElementType;
  /** Hide the four aerospace-style corner reticle ticks. */
  hideCorners?: boolean;
}

/**
 * Shared glassmorphic surface used by every floating HUD panel.
 * Keeps blur, border, shadow, and corner-reticle styling consistent.
 */
export function GlassPanel({
  children,
  className = "",
  as: Component = "section",
  hideCorners = false,
}: GlassPanelProps) {
  return (
    <Component
      className={`hud-corners relative rounded-xl border border-cyan-500/20 bg-slate-950/70 shadow-[0_0_30px_rgba(0,0,0,0.8)] backdrop-blur-xl ${className}`}
    >
      {!hideCorners && (
        <>
          <span className="hud-corner hud-corner--tl" aria-hidden="true" />
          <span className="hud-corner hud-corner--tr" aria-hidden="true" />
          <span className="hud-corner hud-corner--bl" aria-hidden="true" />
          <span className="hud-corner hud-corner--br" aria-hidden="true" />
        </>
      )}
      {children}
    </Component>
  );
}