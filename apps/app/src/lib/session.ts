// The connected wallet account, shared between the scan page (which connects it) and the sidebar
// (which shows it). Kept in memory only; the wallet session itself lives in the wallet library.
import { useSyncExternalStore } from "react";

let account: string | null = null;
const subs = new Set<() => void>();

export function setAccount(next: string | null) {
  if (next === account) return;
  account = next;
  for (const s of subs) s();
}

export function useAccount(): string | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => account,
    () => null,
  );
}
