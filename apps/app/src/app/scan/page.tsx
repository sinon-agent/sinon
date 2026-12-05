import type { Metadata } from "next";
import { Suspense } from "react";
import { ScanConsole } from "./scan-console";

export const metadata: Metadata = {
  title: "Scan · Sinon",
  description:
    "Connect your wallet, point Sinon at your agent, sign consent and pay, then follow the run live.",
};

export default function ScanPage() {
  return (
    <Suspense>
      <ScanConsole />
    </Suspense>
  );
}
