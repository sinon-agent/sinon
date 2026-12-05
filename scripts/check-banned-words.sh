#!/bin/sh
# Blocks names that must never appear in this repository or its history (see CLAUDE.md,
# "Writing rules"). The list is base64 so that this file does not itself contain the names.
#
#   sh scripts/check-banned-words.sh --staged        added lines in the staged diff (pre-commit)
#   sh scripts/check-banned-words.sh --msg <file>    a commit message (commit-msg)
#   sh scripts/check-banned-words.sh --all           tracked files + every commit message (CI)
set -eu

BANNED_B64="YXJtYWRpbgo="
pattern=$(printf '%s' "$BANNED_B64" | base64 -d 2>/dev/null || printf '%s' "$BANNED_B64" | base64 -D)
pattern=$(printf '%s' "$pattern" | tr '\n' '|' | sed 's/|$//')

fail() {
  echo "error: a banned name was found ($1). See CLAUDE.md, rule 2." >&2
  exit 1
}

case "${1:-}" in
  --staged)
    if git diff --cached -U0 --no-color -- . ':(exclude)scripts/check-banned-words.sh' \
      | grep '^+' | grep -v '^+++' | grep -Eiq "$pattern"; then
      fail "staged changes"
    fi
    ;;
  --msg)
    if grep -v '^#' "$2" | grep -Eiq "$pattern"; then
      fail "commit message"
    fi
    ;;
  --all)
    if git grep -Eiq "$pattern" -- . ':(exclude)scripts/check-banned-words.sh'; then
      git grep -Eil "$pattern" -- . ':(exclude)scripts/check-banned-words.sh' >&2
      fail "tracked files"
    fi
    if git rev-parse --verify -q HEAD >/dev/null && git log --format=%B | grep -Eiq "$pattern"; then
      fail "commit history"
    fi
    ;;
  *)
    echo "usage: $0 --staged | --msg <file> | --all" >&2
    exit 2
    ;;
esac
