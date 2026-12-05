import type { ReactNode } from "react";

/** What an unread figure shows: never a zero. */
export const DASH = "—";

export const short = (s: string, n = 6) =>
  s.length > n * 2 + 3 ? `${s.slice(0, n + 2)}…${s.slice(-n)}` : s;

/** A link out to an explorer, marked with an arrow. */
export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="lnk" href={href} target="_blank" rel="noreferrer">
      {children}
      <span aria-hidden="true"> ↗</span>
    </a>
  );
}
