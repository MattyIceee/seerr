# Seerr books fork

This downstream fork of [seerr-team/seerr](https://github.com/seerr-team/seerr) adds audiobooks and ebooks as
requestable media types.

## Branch model

`books` is the working and default branch. It starts from upstream release tags and merges one new release at
a time. The `develop` and `main` branches mirror upstream and are not used for fork development.

## Sync an upstream release

Add the upstream repository once, then fetch its tags and merge the next release into `books`:

```sh
git remote add upstream https://github.com/seerr-team/seerr.git
git fetch upstream --tags && git checkout books && git merge vX.Y.Z
```

Resolve only the documented fork integration points, then run `pnpm lint`, `pnpm typecheck`, and `pnpm test`.

## Container images

The fork workflow publishes `linux/amd64` images to
`ghcr.io/mattyiceee/seerr`:

- `books` for pushes to the `books` branch
- `books-<short sha>` for every push
- The Git tag for tags matching `v*-books.*`, such as `v3.5.2-books.1`

After enabling Actions on the fork, preview the one-time upstream workflow cleanup with
`sh fork/scripts/disable-upstream-workflows.sh --dry-run`. Remove `--dry-run` to disable the upstream
workflows while leaving `fork-books.yml` enabled.

See [fork/AGENTS.md](AGENTS.md) for the conventions every contributor and agent must follow.
