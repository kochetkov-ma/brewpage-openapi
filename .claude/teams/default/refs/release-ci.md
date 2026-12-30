---
last_updated: "2026-12-22"
update_every: 7d
---

# release-ci: release steps and their traps

Read this before a version bump, a tag or a dispatch, and when a run of Release, Packages, Docker Hub, Yandex or Mirrors failed or only warned. Every step that pushes a tag or starts a publishing run needs an explicit request in the task.

## MCP release

Prepare the version commit:

1. The version is the next patch, the next minor with `.0` or the next major with `.0.0` after the latest published release. The Docs workflow on `main` fails on any other number.
2. Change all version fields (list in your profile) and let `docs-content` write the pins in `docs/src` and `mcp-server/README.md`. `mcp-server/package.json` and the pins in `docs/src` go to `main` in one push, else the Docs workflow fails; `mcp-server/README.md` must be in the commit that gets the tag. Until the release is published, Docs builds the site but does not deploy it, so other docs changes wait too.
3. Write the section in `RELEASE-NOTES.md` in plain words for users: `## MCP X.Y.Z — <title>`. The workflow looks for the version followed by a space, so a heading that ends with the number is not found. The text runs to the next `## ` heading. It must be in the commit that gets the tag.
4. `jq -r ".description | length" server.json` must print at most 100, the limit of the MCP registry. The workflow checks it only after npm was published, when the version can no longer be corrected.

Publish:

5. The tag `vX.Y.Z` on that commit builds the image, runs the smoke test with both catalogs and pushes to GHCR. The commit must be part of the history of `main`.
6. The hosted deployment and its receipt come from the owner, outside this repository. The receipt names the tag commit and the image digest and is refused 30 minutes after its observation time. Never write or edit a receipt by hand: it is the proof that the hosted server was tested.
7. The dispatch command is in `README.md`, section "MCP Server". The run publishes to npm, waits up to 25 minutes until npm serves the version, then writes to the MCP registry and creates the GitHub Release. After that Docs, Docker Hub and Yandex start on their own.
8. Check `npm view brewpage-mcp version gitHead`, then tell `docs-content` to move the remaining install commands.

A failed run can be started again with a fresh receipt. It accepts an existing npm version only from the same commit, and an existing GitHub Release only with exactly the same notes and OpenAPI files. So never edit the text of a GitHub Release by hand: the next run would fail on it.

## Data package release

1. `page-data-sdk` runs the full `node scripts/sync-lambda.mjs --check <checkout>` and updates the install line in `packages/data/README.md`. CI cannot run this check, because the application repository is private.
2. Change the version in `packages/data/package.json` and its lock file.
3. Write `## Page data packages X.Y.Z — <date>` in `RELEASE-NOTES.md`; the space after the version is needed here too.
4. The tag `data-vX.Y.Z` publishes to npm at once and then creates the GitHub Release.
5. A version already on npm is skipped without comparing the commit. A green rerun therefore does not prove that npm has this code.
6. When npm serves the version, `docs-content` moves the pin in `docs/src/content/docs/mcp-server.mdx`; `mcp-tools` moves those in `mcp-server/src/guides/` by regenerating them and the one in `mcp-server/test/compact-lambda.test.ts`.
7. Keep `make_latest: false` in `packages.yml`: the latest release on GitHub stays the MCP server.

## Copies after an MCP release

| Copy | Start by hand | Know |
|---|---|---|
| Docker Hub | `gh workflow run dockerhub.yml -f version=X.Y.Z` | copies the GHCR digest; an existing tag with another digest is refused; `latest` moves only for the highest version; the expiry date of its token is in `README.md`, section "MCP Server" |
| Yandex registry | `gh workflow run yandex.yml -f version=X.Y.Z` | skips with a green run and a notice while `YC_SA_KEY_JSON` or `YC_REGISTRY_ID` is not set; `gh secret list` shows the names that exist |
| GitFlic, SourceCraft, GitVerse | `gh workflow run mirrors.yml` | pushes `main`, then all tags, without force; a failure is only a warning in a green run |

The warning of a mirror does not say what failed. The job log does: `gh api --allow-escape-sequences repos/<owner>/<repo>/actions/jobs/<job id>/logs`. `[rejected] <tag> (already exists)` means that the mirror has this tag on another commit while `main` and the other tags did arrive. Starting the run again does not repair it. Only a changed tag on the mirror does, and that is a decision of the owner.
