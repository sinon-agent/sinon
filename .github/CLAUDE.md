# .github

`workflows/ci.yml` runs on every push to main and every PR: the banned-name guard over files and
commit messages, Biome, typecheck and tests for every workspace, and `forge fmt`, build and test for
the contracts. A red CI blocks merging.
