import type { Metadata } from "next";
import { Suspense } from "react";
import { RunView } from "./run-view";

export const metadata: Metadata = {
  title: "Live run · Sinon",
  description: "Follow a Sinon scan live, then read its report and rescan.",
};

export default function RunPage() {
  return (
    <Suspense>
      <RunView />
    </Suspense>
  );
}
