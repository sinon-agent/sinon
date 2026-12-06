"use client";

import { useEffect } from "react";
import { Oops } from "@/components/oops";

// A page that broke while rendering. The frame stays, so the sidebar still works; the page can be
// tried again in place. Nothing the reader entered is sent anywhere.
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest =
    error instanceof Error && "digest" in error
      ? (error as Error & { digest?: string }).digest
      : "";
  return (
    <Oops
      cmd="render page"
      code="Error"
      title="This page broke"
      say="Something on this page failed while it loaded. Try it again, or go to another page. If you were paying for a scan, look for it on the dashboard before paying again."
    >
      <div className="oops__act">
        <button type="button" className="btn" onClick={() => retry()}>
          [ Try again ]
        </button>
        {digest && <span className="oops__ref">Ref {digest}</span>}
      </div>
    </Oops>
  );
}
