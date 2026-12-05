import type { Metadata } from "next";
import { ScanView } from "./scan-view";

export const metadata: Metadata = {
  title: "New scan · Sinon",
  description: "Connect your wallet, point Sinon at your agent, sign consent and pay for a scan.",
};

export default function ScanPage() {
  return <ScanView />;
}
