# Architecture decision records

One file per significant decision: context, alternatives, the choice, the reasoning, trade-offs and consequences. Add a new numbered file when a decision changes; do not rewrite history in an old one, mark it superseded instead.

| #                                           | Decision                                                                     | Status   |
| ------------------------------------------- | ---------------------------------------------------------------------------- | -------- |
| [0001](0001-application-stack.md)           | Static Vite + React + TypeScript application                                 | Accepted |
| [0002](0002-mapping-engine.md)              | MapLibre GL JS 6                                                             | Accepted |
| [0003](0003-geographic-data.md)             | Self-hosted Protomaps extract; CDE as the authority for schools and boundary | Accepted |
| [0004](0004-theme-architecture.md)          | One theme object for UI, map and print                                       | Accepted |
| [0005](0005-site-model.md)                  | Sites and programs, stable ids, overrides                                    | Accepted |
| [0006](0006-print-rendering.md)             | Dedicated vector print renderer with outlined type                           | Accepted |
| [0007](0007-persistence.md)                 | Versioned files, no database                                                 | Accepted |
| [0008](0008-hosting.md)                     | Hosting deferred; build stays host-neutral                                   | Accepted |
| [0009](0009-data-refresh-in-ci.md)          | Data refresh runs in GitHub Actions                                          | Accepted |
| [0011](0011-platform-and-district-packs.md) | A public platform and private district packs                                 | Accepted |
| [0010](0010-presentation-features.md)       | Presentation features draw only on data the app already has                  | Accepted |
