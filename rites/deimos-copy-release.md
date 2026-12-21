# DEI-WO-04 — Archive, Validator, and Runtime Pin

- **Objective:** Publish only validated fixed-copy source and translations, then point Deimos at an immutable archive revision.
- **Dependencies:** Each published dictionary is validated with truthful provenance; strict catalog completion and human release acceptance remain separate.
- **Rite:** Include the source, selected dictionaries, validator, and relevant license notices under `itch.io/deimos-ui/v1/`; after the archive commit is pushed, pin that exact revision in Deimos; fetch the source and selected locale; verify metadata, size, redirects, and the unchanged loopback-only user-text route.
- **Acceptance evidence required:** PR and commit identifiers, validator result, exact pinned revision, selected-file fetch result, and regression evidence for the loopback boundary.
- **Current evidence:** Archive commit `ac040e116c1070e073b82f3034feb2ddac37c4084f69174b776c02cf45c9bc25` is pushed to the open PR [#3](https://github.com/00face/beneficial-mimicry/pull/3). Both allow-gaps validators pass at 114/120 dictionaries, with `kr`, `mad`, `mnp`, `nqo`, `tzm`, and `za` missing. Deimos pins this immutable archive revision. PR review and merge remain open.
- **Status:** Published and pinned to the PR branch; merge, browser acceptance, and strict coverage remain open.
