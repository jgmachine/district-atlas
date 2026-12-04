# 0005. Sites and programs, stable ids, overrides

Status: accepted (2026-12-03)

## Context

Several schools can share a campus, departments share the district office, and future systems (inventory, tickets, network, facilities) will need to attach their records to places.

## Decision

- **Site**: a physical place with one coordinate, an address, a category and a verification record.
- **Program**: a school, programme or department located at a site (`kind`), with its own category, operator, grades, CDS code and sources.
- Programs are grouped into sites by normalised street address. The primary program (district-run first, then largest enrollment) names the site.
- **Ids** are slugs recorded in `district/data/registry/site-ids.json`, keyed by source identity (address for sites, CDS code or facility id for programs). Entries are only added.
- **Overrides** in `district/data/overrides/sites.overrides.json` are applied after every import and can rename, re-categorise, move, hide or mark a site as district-confirmed.
- **Verification** is explicit: `district-confirmed`, `source-verified`, `needs-review`, `unverified`, with human-readable notes for every check.
- Every record carries `dataSources` (source id, record key, retrieval date).

## Alternatives

- One flat "school" record per CDS code: cannot represent a shared campus or a department, and four markers would stack on one point.
- A full three-level model (facility, building, organisation): more than the public data supports today. The current two levels extend naturally.

## Trade-offs

- Grouping by address assumes one address is one campus. The report lists shared campuses and close neighbours so a person can catch exceptions; overrides fix them.
- The schema describes public information only. Internal fields must not be added to it, because the file is shipped to every browser.

## Consequences

`Site.id` is the join key for future integrations. A site that moves keeps its programs' ids; a school that is renamed keeps its site id.
