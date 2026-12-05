import { redirect } from "next/navigation";

// The new-scan console comes next; until then the console opens on the verdict check.
export default function Home() {
  redirect("/verdict");
}
