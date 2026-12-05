import { Suspense } from "react";
import { ToScan } from "./to-scan";

export default function RunPage() {
  return (
    <Suspense>
      <ToScan />
    </Suspense>
  );
}
