import type { Metadata } from "next";
import { Suspense } from "react";
import { TreasuryView } from "./treasury-view";

export const metadata: Metadata = {
  title: "Treasury · Sinon",
  description: "Sinon's books, summed live from its ledger on Hedera.",
};

export default function TreasuryPage() {
  return (
    <Suspense>
      <TreasuryView />
    </Suspense>
  );
}
