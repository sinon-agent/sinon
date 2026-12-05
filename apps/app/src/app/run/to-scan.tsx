"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

/** Old `/run?id=` links: the live run now sits beside the scan steps on `/scan`. */
export function ToScan() {
  const id = useSearchParams().get("id")?.trim();
  const router = useRouter();
  useEffect(() => {
    router.replace(id ? `/scan?id=${encodeURIComponent(id)}` : "/scan");
  }, [id, router]);
  return null;
}
