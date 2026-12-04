# 0009. Data refresh runs in GitHub Actions

Status: accepted (2026-12-03)

## Context

The project was started in a cloud development sandbox whose network policy allowed package registries and GitHub but not the data hosts (CDE, data.ca.gov, Protomaps, Census). The brief also asks for repeatable, programmatic acquisition with versioned snapshots.

## Decision

The pipeline is three scripts: **fetch** (network), **build** (offline, deterministic), **validate**. A workflow, `.github/workflows/data-refresh.yml`, runs them on a GitHub-hosted runner and commits the snapshot to the branch. It is started manually, or by pushing a change to `district/data/refresh.trigger`.

## Reasoning

- It works from any development environment, restricted or not.
- A data refresh becomes an ordinary commit with a readable diff, which a person reviews before merging.
- The offline build step can be re-run and tested anywhere, against the committed snapshots.

## Trade-offs

- The workflow has `contents: write` on the repository so it can commit. It uses the built-in token, no stored secrets.
- Third-party actions are referenced by major version tag. Pinning them to commit hashes is listed as hardening work in the roadmap.
- There is no schedule. A refresh is a deliberate act; add `schedule:` if a regular cadence is wanted.

## Consequences

The same scripts run locally with `npm run data:refresh` where the network allows it (the `pmtiles` CLI must be installed). The fetch step records each source's URL, retrieval time and SHA-256 next to the file.
