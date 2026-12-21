# Rite: Shared suite integration

- **Work orders:** MS-WO-02, MS-WO-03, MS-WO-06, MS-WO-07, MS-WO-08, MS-WO-09
- **Paths:** `marte.js`, `phobos/phobos.js`, `deimos/deimos.js`, `phobos/workorders.md`, `SITREP.md`
- **Dependencies:** all three individual rites; supported userscript managers and current itch.io page families.
- **Acceptance:** compatible interface/version contract; every install order and missing-script case degrades cleanly; no duplicate owners; security review covers permissions, redirects, size/time bounds, token lifecycle, and loopback exposure; menu, settings, theme, translation, and calendars work with keyboard and assistive technology; regressions and independent grades are evidenced against current artifacts.
- **Verification evidence:** exact commands and outputs, current browser/manager, routes, artifact fingerprints, and separate accessibility/security findings. No historical claim closes a current gate.
- **Status:** Open. Static and syntax evidence alone cannot pass shared integration.
- **2026-12-17 evidence refresh:** Syntax checks passed; Marte tests 10/10; suite-contract checks 4/4; isolated Phobos diagnostics 30/30 and generated userscript execution passed. Static security review recorded in `phobos/workorders.md`. Headless Firefox inspected public pages with no userscript manager and no login. Library and account pages were blocked by verification; script UI, assistive technology, native/dropdown/theme interactions, and live bridge remain unverified. Current hashes: Marte `eeb90907023dd8917000534b2c97f8854cb0250717c614305b370791e31c3d45`, Phobos `86e2b83170c80854621eba36451c5222da2e459373938b5d0a8d979f815f999f`, Deimos `cee9a8aa113262402e0021764fb7fefb457192273a870cd5a512ca8eed46049c`. **Status remains Open.**
