#!/bin/sh
set -eu

REPO=MattyIceee/seerr
DRY_RUN=false

usage() {
  printf 'Usage: %s [--dry-run] [owner/repository]\n' "$0"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      printf 'Unknown option: %s\n' "$1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ "$REPO" != "MattyIceee/seerr" ]; then
        printf 'Only one repository may be specified.\n' >&2
        usage >&2
        exit 2
      fi
      REPO=$1
      shift
      ;;
  esac
done

if ! command -v gh >/dev/null 2>&1; then
  printf 'gh is required. Install the GitHub CLI and authenticate before running this script.\n' >&2
  exit 1
fi

printf 'Listing workflows in %s.\n' "$REPO"
if ! WORKFLOWS=$(gh workflow list --all --repo "$REPO" --json id,name,path,state); then
  printf 'Could not list workflows in %s. Enable Actions in the repository settings and authenticate gh, then retry.\n' "$REPO" >&2
  exit 1
fi

printf '%s\n' "$WORKFLOWS" | while IFS="$(printf '\t')" read -r ID NAME PATH STATE; do
  if [ "$PATH" = ".github/workflows/fork-books.yml" ] || [ "$STATE" != "active" ]; then
    continue
  fi

  if [ "$DRY_RUN" = true ]; then
    printf 'Would disable: %s (%s)\n' "$NAME" "$ID"
  else
    printf 'Disabling: %s (%s)\n' "$NAME" "$ID"
    gh workflow disable "$ID" --repo "$REPO"
  fi
done
