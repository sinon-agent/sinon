import type { Metadata } from "next";
import { Suspense } from "react";
import { VerdictView } from "./verdict-view";

export const metadata: Metadata = {
  title: "Verdict · Sinon",
  description: "Read an agent's Sinon verdict live from ENS before you pay it.",
};

export default function VerdictPage() {
  return (
    <Suspense>
      <VerdictView />
    </Suspense>
  );
}
