"use client";

import { useEffect } from "react";

let started = false;

// Starts the page's scripts once the markup is in the document. The modules
// touch `window` when they load, so they are imported here, in the browser.
export function Site() {
  useEffect(() => {
    if (started) return;
    started = true;
    void import("@/site/main.js").then(({ start }) => start());
  }, []);
  return null;
}
