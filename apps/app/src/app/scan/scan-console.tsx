"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RunPane } from "../run/run-view";
import { ScanView } from "./scan-view";

/**
 * The scan console: five stages on one strip (wallet, target, consent, pay, live run), one on show
 * at a time across the full width. Paying puts the scan's id in the URL, which opens its live run.
 */
export function ScanConsole() {
  const id = useSearchParams().get("id")?.trim() ?? "";
  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          Get your agent scanned. <span className="ph__sub">Upfront, with your consent.</span>
        </h1>
        <p className="ph__p">
          Sinon attacks only an agent whose owner signed for it, and only after the payment settles.
          Recon and the quote are free. Once it is paid, the run plays out live in step 05. Checking
          an agent before paying it instead?{" "}
          <Link className="lnk" href="/verdict">
            Read its verdict
          </Link>
        </p>
      </header>
      <ScanView viewing={id} live={<RunPane id={id} />} />
    </div>
  );
}
