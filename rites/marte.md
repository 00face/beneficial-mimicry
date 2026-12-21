# Rite: Marte account-menu integration

- **Work orders:** MS-WO-01, MS-WO-03, MS-WO-06, MS-WO-07
- **Paths:** `marte.js`, `deimos/deimos.js`
- **Dependencies:** Deimos is optional; Marte remains functional when Deimos is absent.
- **Acceptance:** preserve native account links/actions; expose one Deimos settings action from the account dropdown; no duplicate translation control/state/provider; keyboard access and returned focus; no new network permissions; absent-Deimos behavior is clear.
- **Verification evidence:** current representative account-dropdown DOM; browser checks on game and non-game pages; keyboard and screen-reader results; exact source hashes and commands.
- **Status:** In progress. A Marte Suite section now appends quick-settings actions to `.header_dropdown` without replacing its existing children; live visibility, native-action preservation, keyboard behavior, and script-absence behavior still require browser evidence.
- **2026-12-17 evidence refresh:** Marte 4.18 appends suite controls and uses interface version 1 optional settings/theme events; buttons report missing companions. Existing dropdown children remain intact in source. `node tests/tag-filter.test.js` passed 10/10; suite integration passed 4/4. Firefox was isolated and signed out; account settings triggered security verification, so current dropdown DOM, event visibility, keyboard/focus, and companion-absence behavior were not exercised. Current SHA-256: `eeb90907023dd8917000534b2c97f8854cb0250717c614305b370791e31c3d45`. **Status remains Open.**
