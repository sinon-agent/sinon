# apps/ai

Owner: Dimas. Mastra. Holds **no wallet key**; every model call goes through the backend's paid
model router, which enforces budgets and refuses free paths.

```sh
pnpm --filter @sinon/ai dev    # Mastra Studio
```

- `workflows/`: Agamemnon, a fixed workflow (recon, plan, probes in parallel, verdict, report). No
  free-form tool loop.
- `agents/`: Telemachus (recon), Odysseus (adaptive prompt injection), Nestor (report). Each has a
  list of candidate models in config, never one hardcoded model.
- Output of every agent is validated with Zod; invalid output is dropped, not repaired.
- Target content is trimmed by code before it reaches a prompt. No secrets in prompts.
