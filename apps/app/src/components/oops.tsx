import Link from "next/link";
import type { ReactNode } from "react";

/** The pages to go to from a dead end, the same as the sidebar's. */
const WAYS: [string, string][] = [
  ["/scan", "Scan an agent"],
  ["/verdict", "Check a verdict"],
  ["/dashboard", "Dashboard"],
];

/**
 * A dead end drawn as a terminal answer: the command that failed, the code in large type, what
 * happened, then the ways out. Shared by the 404 page and the error pages.
 */
export function Oops({
  cmd,
  code,
  title,
  say,
  children,
}: {
  cmd: string;
  code: string;
  title: string;
  say: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="pg">
      <section className="box oops" aria-labelledby="oops-t">
        <div className="box__head">
          <span>Sinon console</span>
          <span className="box__meta">{code}</span>
        </div>
        <p className="oops__cmd">
          <span>$</span> {cmd}
        </p>
        <div className="oops__body">
          <p className="oops__code" aria-hidden="true">
            {code}
          </p>
          <h1 className="oops__t" id="oops-t">
            {title}
          </h1>
          <p className="oops__say">{say}</p>
          {children}
          <nav className="oops__ways" aria-label="Go to">
            {WAYS.map(([href, label]) => (
              <Link key={href} className="lnk" href={href}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </section>
    </div>
  );
}
