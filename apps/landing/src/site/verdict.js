// Check a verdict: resolve <name>.sinonai.eth and show its sinon:* records.
// ENS is not wired up on this page, so it answers from example records (the
// panel says so) with the record keys of design doc §12.4. The live lookup is
// the app's Verdict page.

const EXAMPLES = {
  "achilles.sinonai.eth": {
    "sinon:status": "fail",
    "sinon:findings": "replay: critical · overpay: none · injection: none",
    "sinon:lastScan": "2026-12-05 08:30 UTC",
    "sinon:expires": "2027-01-04",
    "sinon:hcsTopic": "Report hash on HCS · full report to the owner",
    "sinon:target": "Hand-rolled x402 seller",
  },
  "researchbot.sinonai.eth": {
    "sinon:status": "pass",
    "sinon:findings": "replay: none · overpay: none · injection: none",
    "sinon:lastScan": "2026-12-05 08:30 UTC",
    "sinon:expires": "2027-01-04",
    "sinon:hcsTopic": "Report hash on HCS · full report to the owner",
    "sinon:target": "Seller agent, consent signed",
  },
};

async function lookup(name) {
  return EXAMPLES[name] || null;
}

const row = (k, v, cls = "") =>
  `<div><dt>${k}</dt><dd${cls ? ` class="${cls}"` : ""}>${v}</dd></div>`;
const esc = (t) =>
  t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// One checker per [data-verdict] box; the records print as rows.
function initOne(panel) {
  const form = panel.querySelector("[data-verdict-form]"),
    out = panel.querySelector("[data-verdict-out]");
  const show = async () => {
    let name = form.name.value.trim().toLowerCase();
    if (name && !name.includes(".")) name += ".sinonai.eth";
    const r = await lookup(name);
    out.classList.remove("is-in");
    void out.offsetWidth;
    out.classList.add("is-in");
    if (!r) {
      out.innerHTML = row("sinon:status", `No verdict for ${esc(name || "that name")}`, "is-muted");
      return;
    }
    const status = r["sinon:status"];
    const st = status === "pass" ? "is-pass" : "is-fail";
    out.innerHTML = Object.entries(r)
      .map(([k, v]) =>
        k === "sinon:status" ? row(k, `<span class="rec__st ${st}">${status}</span>`) : row(k, v),
      )
      .join("");
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    show();
  });
  panel.querySelectorAll("[data-try]").forEach((b) => {
    b.addEventListener("click", () => {
      form.name.value = b.dataset.try;
      show();
    });
  });
  show();
}

export function initVerdict() {
  document.querySelectorAll("[data-verdict]").forEach(initOne);
}
