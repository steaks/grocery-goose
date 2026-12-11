import type { ReactNode } from "react";

/** A line drawing on a 24 by 24 grid. The button it's in needs a label. */
export function Icon({ size = 22, children }: { size?: number; children: ReactNode }) {
  return (
    <svg className="line-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {children}
    </svg>
  );
}
