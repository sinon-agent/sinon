import type { Metadata } from "next";
import { DashboardView } from "./dashboard-view";

export const metadata: Metadata = {
  title: "Dashboard · Sinon",
  description: "Your agents and the scans you paid for.",
};

export default function DashboardPage() {
  return <DashboardView />;
}
