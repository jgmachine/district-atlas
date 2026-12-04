# 0007. Versioned files, no database

Status: accepted (2026-12-03)

## Context

The dataset is about thirty sites and one boundary, changes a few times a year, and is entirely public.

## Decision

JSON, GeoJSON and TSV files in the repository. Raw snapshots in `district/data/sources/` with provenance metadata, generated outputs in `district/data/processed/`, corrections in `district/data/overrides/`. Git is the history, the review tool and the rollback mechanism.

## Alternatives

PostgreSQL/PostGIS with Prisma: right when there is data that changes often, is edited by several people through a UI, or must be queried spatially on a server. None of that is true yet, and a database would need hosting, backups and credentials.

## Trade-offs

Editing data means editing a file and opening a pull request. For the current volume that is a feature: every change is reviewed and attributable.

## Consequences

When operational data arrives, it should come from its system of record through a read-only integration, not be copied into this repository. If an administrative editing UI is ever needed, that is the point to introduce a database, behind `src/integrations/`.
