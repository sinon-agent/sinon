import { cacheLife } from "next/cache";
import { CHECKS, type CheckGroup, runAll } from "@/lib/checks";
import { readRuns, uptimeFor } from "@/lib/history";

/** Live checks plus 7 days of history, cached for about a minute so visitors never hammer the targets. */
async function getStatus() {
  "use cache";
  cacheLife("minutes");
  const now = new Date();
  const topic = process.env.STATUS_TOPIC_ID;
  const [live, runs] = await Promise.all([
    runAll(),
    topic
      ? readRuns(topic, new Date(now.getTime() - 7 * 86_400_000)).catch(() => [])
      : Promise.resolve([]),
  ]);
  return { checkedAt: now.toISOString(), topic: topic ?? null, live, runs };
}

const GROUPS: CheckGroup[] = ["Sinon", "Payments", "Inference", "Hedera", "ENS", "Test targets"];
const pct = (v: number | null) => (v === null ? "-" : `${(v * 100).toFixed(2)}%`);

export default async function StatusPage() {
  const { checkedAt, topic, live, runs } = await getStatus();
  const now = new Date(checkedAt);
  const byId = new Map(live.map((r) => [r.id, r]));
  const read = live.filter((r) => r.ok !== null);
  const down = read.filter((r) => r.ok === false);
  const banner =
    read.length === 0
      ? { text: "No checks configured", tone: "border-zinc-700 bg-zinc-900 text-zinc-300" }
      : down.length === 0
        ? {
            text: "All systems operational",
            tone: "border-emerald-800 bg-emerald-950/40 text-emerald-400",
          }
        : {
            text: `${down.length} of ${read.length} services down`,
            tone: "border-red-800 bg-red-950/40 text-red-400",
          };

  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-zinc-100">
      <h1 className="text-2xl font-semibold">
        Sinon <span className="text-zinc-500">Status</span>
      </h1>
      <section className={`mt-8 rounded-xl border p-6 ${banner.tone}`}>
        <p className="text-xl font-semibold">{banner.text}</p>
        <p className="mt-2 text-sm text-zinc-400">
          <span className="mr-2 rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Live</span>
          Checked at {checkedAt.slice(11, 16)} UTC, refreshed every minute
          {topic ? ", history recorded on Hedera every 5 minutes" : ""}
        </p>
      </section>

      {GROUPS.map((group) => {
        const checks = CHECKS.filter((c) => c.group === group);
        return (
          <section key={group} className="mt-10">
            <h2 className="mb-3 text-sm font-medium text-zinc-400">{group}</h2>
            <div className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
              {checks.map((c) => {
                const r = byId.get(c.id);
                const u = uptimeFor(c.id, runs, now);
                const state =
                  r?.ok === null || r === undefined
                    ? { label: "Not deployed", cls: "text-zinc-500" }
                    : r.ok
                      ? { label: "Operational", cls: "text-emerald-400" }
                      : { label: "Down", cls: "text-red-400" };
                return (
                  <div key={c.id} className="p-5">
                    <div className="flex items-baseline justify-between gap-4">
                      <p className="font-medium">{c.name}</p>
                      <p className="text-sm">
                        <span className="mr-3 text-zinc-500">
                          {r?.ms != null ? `${r.ms} ms` : "-"}
                        </span>
                        <span className={state.cls}>{state.label}</span>
                      </p>
                    </div>
                    <div
                      className="mt-3 flex gap-[3px]"
                      role="img"
                      aria-label={`${c.name}, last 24 hours`}
                    >
                      {u.bars.map((b, i) => (
                        <span
                          // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length time slots
                          key={i}
                          className={`h-8 flex-1 rounded-sm ${b === null ? "bg-zinc-800" : b ? "bg-emerald-500" : "bg-red-500"}`}
                        />
                      ))}
                    </div>
                    <p className="mt-2 flex justify-between text-xs text-zinc-500">
                      <span>24 h ago</span>
                      <span>{pct(u.uptime24h)} uptime</span>
                      <span>Now</span>
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">{pct(u.uptime7d)} over 7 days</p>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </main>
  );
}
