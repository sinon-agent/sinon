# scripts

- `check-banned-words.sh`: blocks names that must never enter the repo or its history. Runs in the
  pre-commit and commit-msg hooks and in CI. The list is base64 so the script does not contain it.
  Never bypass with `--no-verify`.
- `install-contract-deps.sh`: restores `contracts/lib` at pinned versions.
