# docs

Planning artifacts (design, research, issue plan, prompts), committed as required by the event
rules and marked as planning documents. English only, and they follow the root writing rules (no
external product named as a reference). When a decision changes in code or in an issue, update the
doc in the same PR.

## `sinon-design-v4.md`

The team's internal design doc, in Indonesian, and the source of truth for scope while building.
It must never name an external product as a reference (the guard blocks it). Before submission it is
removed with `git rm` in its own commit (or replaced by an English version), because the public
submission is English only. Removing it does not erase it from history, so keep it clean of anything
that must not be public.
