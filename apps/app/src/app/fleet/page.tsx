import type { Metadata } from "next";
import { FleetView } from "./fleet-view";

export const metadata: Metadata = {
  title: "About Sinon · Sinon",
  description: "Sinon's own ENS name, its agents and its registration, read live.",
};

export default function FleetPage() {
  return <FleetView />;
}
