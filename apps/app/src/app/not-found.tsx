"use client";

import { useEffect, useState } from "react";
import { Oops } from "@/components/oops";

// Any address the console does not have, inside the usual frame. The page is prerendered once for
// every missing address, so the address itself is filled in after it opens in the browser.
export default function NotFound() {
  const [path, setPath] = useState("");
  useEffect(() => setPath(location.pathname), []);
  return (
    <Oops
      cmd={`open ${path}`}
      code="404"
      title="No page here"
      say="This address is not part of the console. It may have been mistyped, or the page has moved."
    />
  );
}
