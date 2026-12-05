import { redirect } from "next/navigation";

// The console opens on a new scan, where the landing's "scan your agent" leads.
export default function Home() {
  redirect("/scan");
}
