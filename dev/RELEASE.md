# Releasing pome (macOS)

SemVer; release candidates `vX.Y.Z-rc.N`, tags on `main` only (no release branch). The `.dmg` is universal, ad hoc signed, not notarized (no Apple account).

1. `main` green (CI), up to date locally; `brew install git-cliff` once.
2. On a branch `chore/release-X.Y.Z`: `npm run release:prepare -- X.Y.Z` writes the version to `Cargo.toml`, `Cargo.lock`, `package.json`, `package-lock.json` (check: `npm run set-version`) and prepends a `CHANGELOG.md` section from the commits since the last tag. Edit the section: user-facing wording, drop noise.
3. Commit `chore(release): vX.Y.Z`, PR, squash-merge once green.
4. Tag the merge commit and push the tag: `git checkout main && git pull && git tag vX.Y.Z && git push origin vX.Y.Z`.
5. `.github/workflows/release.yml` checks that the tag matches the version files, runs every check, builds the universal `.dmg` and opens a **draft** Release (pre-release for `-rc.N`) with the `.dmg`, its `.sha256` and the changelog section.
6. Smoke test the draft's `.dmg` (download it in a browser so it gets quarantined; a clean user account if possible): drag to Applications, first open (Open Anyway), `lipo -archs /Applications/pome.app/Contents/MacOS/pome`, open a `.md` from Finder, Help → pome Guide, menu → Install `pome` command.
7. Publish the draft on GitHub.
8. Homebrew: `node scripts/release.mjs cask X.Y.Z <sha256 from the .sha256 file> > ../homebrew-tap/Casks/pome.rb` in a clone of `pdgarden/homebrew-tap`, commit `pome X.Y.Z`, push. Check: `brew update && brew upgrade --cask pome` (or `brew install pdgarden/tap/pome`), then the first-open step again.
9. `dev/PROGRESS.md`: log line with the version.

A failed release workflow: fix on `main` (a new PR), delete the tag (`git push origin :vX.Y.Z && git tag -d vX.Y.Z`) and the draft, then tag again. A published version is never re-tagged: bump to the next one.
