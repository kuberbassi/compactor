# Agent Skills Directory (`.agents/skills/`)

Repo-local skills live in `.agents/skills/<skill-name>/SKILL.md` so AI collaborators consistently follow Compactor's architecture, security, and verification standards.

## Existing Imported Skills (Preserved)
Recorded in `skills-lock.json`:
- `improve` (`shadcn/improve`) — Read-only senior advisor audit and handoff planning.
- `improve-codebase-architecture` (`mattpocock/skills`) — Deepening modules and identifying clean architectural boundaries.
- `thermo-nuclear-code-quality-review` (`cursor/plugins`) — High-rigor code quality review.

## Compactor Specialist Skills
Created locally for this repository (zero external supply-chain risk):
- `compactor-rust-core` — Shared `compactor-core` & `compactor-mobile` UniFFI rules, feature gates, streaming `fs_ops`, and verification commands.
- `compactor-android-compose` — Kotlin + Jetpack Compose + Material 3 + SAF/PhotoPicker/Share Intent/UniFFI architecture rules.
- `compactor-tauri-desktop` — Tauri 2 modular backend ownership, FFmpeg validation, subprocess lifecycle, dialogs, and CSP invariants.
- `compactor-release-audit` — Version/license parity, dependency audits, third-party notices, and honest platform test gates.

## Policy for Adding External Skills
Before installing any skill from `skills.sh` or GitHub (`npx skills add ...`):
1. Verify repository provenance and license.
2. Read the entire `SKILL.md` and supporting references before installing.
3. Confirm compatibility with Antigravity and check for overlap with existing skills.
4. Never install broad unrelated skill packs or untrusted scripts.
