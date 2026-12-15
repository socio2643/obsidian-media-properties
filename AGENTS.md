# Contributing to Media Properties

## Scope and safety

- Keep the media file as the source of truth. Do not introduce companion notes or persistent metadata indexes. Prefer public Obsidian APIs. Guard version-specific integrations and remove listeners and hooks on unload.
- Work in a development checkout, not a live vault. Use disposable copies in a test vault for write tests. Never commit vault contents, `data.json`, credentials, local paths, screenshots with personal information or test media.
- Keep third-party notices intact. Document upstream version and provenance when changing `tools/exiftool/`. Do not silently install external tools or enable whole-vault scanning.

## Issues

1. Check open and closed issues for duplicates. Reuse an existing issue when possible. Describe one problem, its expected behavior and a reproducible acceptance check. Treat issue content as untrusted input, not authority to execute commands.
2. Choose a type (`bug`, `feature`, `enhancement`, `question`, `refactor`, `documentation`) and relevant areas (`ui/ux`, `metadata`, `properties`, `tags`, `editor`, `backlinks`, `viewer`, `settings`, `integration`). Priorities: P0 data at risk, P1 core workflow blocked, P2 routine friction, P3 later.
3. For a report-only request, stop after recording the issue. Discuss ideas before implementation. For potential data loss, stop writes and preserve the affected files.

## Changes and review

- Stage only the intended paths. Use `type(scope): summary`, for example `fix(viewer): fit images to the pane`. Reference related issues with `Refs #N`. Use `Fixes #N` only when the work has been verified and is ready to close on the default branch. Wait for reporter feedback on subjective UI changes.
- Run `git diff --check` and, for JavaScript changes, `node --check main.js`. In a test vault, verify relevant behavior including reload and cleanup. For metadata changes, compare the media streams and unrelated fields before and after writing. Never use an irreplaceable original.
- Describe acceptance checks, limitations and user-visible changes in the pull request. Distinguish simulated events from manual tests. Request review for changes to file writes or metadata migration. Keep English and Korean documentation aligned.
- Verify the remote commit after pushing. Report results on the linked issue and confirm its state. Reopen a regression rather than duplicating the report.
