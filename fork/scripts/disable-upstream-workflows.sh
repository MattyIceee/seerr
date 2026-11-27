#!/bin/sh
set -eu

REPO_SET=false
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
      if [ "$REPO_SET" = true ]; then
        printf 'Only one repository may be specified.\n' >&2
        usage >&2
        exit 2
      fi
      REPO=$1
      REPO_SET=true
      shift
      ;;
  esac
done

if ! command -v gh >/dev/null 2>&1; then
  printf 'gh is required. Install the GitHub CLI and authenticate before running this script.\n' >&2
  exit 1
fi

printf 'Listing workflows in %s.\n' "$REPO"
WORKFLOWS=$(gh workflow list --all --repo "$REPO" --json name,path,state --template '{{range .}}{{tabwriter .name}}{{tab}}{{.path}}{{tab}}{{.state}}{{"\n"}}{{end}}') || {
  printf 'Could not list workflows in %s. Enable Actions in the repository settings and authenticate gh, then retry.\n' "$REPO" >&2
  exit 1
}

STATUS=0
while IFS="$(printf '\t')" read -r NAME WORKFLOW_PATH WORKFLOW_STATE; do
  if [ "$WORKFLOW_PATH" = ".github/workflows/fork-books.yml" ] || [ "$WORKFLOW_STATE" != "active" ]; then
    continue
  fi

  if [ "$DRY_RUN" = true ]; then
    printf 'Would disable: %s (%s)\n' "$NAME" "$WORKFLOW_PATH"
  else
    printf 'Disabling: %s (%s)\n' "$NAME" "$WORKFLOW_PATH"
    if ! gh workflow disable "$WORKFLOW_PATH" --repo "$REPO"; then
      printf 'Could not disable: %s (%s)\n' "$NAME" "$WORKFLOW_PATH" >&2
      STATUS=1
    fi
  fi
done <<EOF
$WORKFLOWS
EOF

exit "$STATUS"
