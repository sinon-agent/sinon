"use client";

import { usePathname } from "next/navigation";
import { Oops } from "@/components/oops";

// Any address the console does not have, inside the usual frame.
export default function NotFound() {
  const path = usePathname();
  return (
    <Oops
      cmd={`open ${path}`}
      code="404"
      title="No page here"
      say="This address is not part of the console. It may have been mistyped, or the page has moved."
    />
  );
}
