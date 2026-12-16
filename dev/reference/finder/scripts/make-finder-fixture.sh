#!/bin/sh
# A workspace to try the finder on (plan, phase 8).
#   scripts/make-finder-fixture.sh [dir]            default: ./fixture
#   scripts/make-finder-fixture.sh [dir] --big N    plus N generated notes
set -e
dir="${1:-fixture}"
[ "$1" = "--big" ] && dir=fixture
rm -rf "$dir" && mkdir -p "$dir" && cd "$dir"

note() { mkdir -p "$(dirname "$1")"; printf '# %s\n\n%s\n' "$(basename "$1")" "${2:-Some text.}" > "$1"; }

note README.md "Fixture workspace for the file finder."
note notes/projects/tauri-editor.md "$(printf 'Ideas for the editor.\n\n- fuzzy finder\n- path mode\n- preview')"
note notes/projects/team.md
note notes/projects/roadmap-2027.md
note notes/daily/2026-12-14.md
note notes/daily/2026-12-15.md
note notes/tau/editorial.md
note notes/ideas.txt "Plain text counts as markdown."
note docs/guide/getting-started.md
note docs/guide/advanced/configuration.mdx
note docs/API.markdown
note "docs/Été à Montréal — café.md" "Unicode name."
note archive/2024/old.md
note "very/long/path/that/goes/on/and/on/through/many/nested/folders/to/check/middle/truncation/deep-note.md"
seq 1 200 | sed 's/^/line /' > notes/long-file.md

# Not listed with show-all off:
mkdir -p images && printf 'PNG' > images/logo.png && printf 'JPG' > images/photo.jpg
printf 'PNG' > notes/projects/diagram.png
note node_modules/some-pkg/README.md
note .hidden/secret.md
note .venv/lib/README.md
note pkg/__pycache__/cache.txt
note build/generated.md
note drafts/private.md
note sub/ignored-by-nested.md
printf 'drafts/\n' > .ignore
printf 'ignored-by-nested.md\n' > sub/.ignore

# Listed even though gitignored (.gitignore is not honoured):
note sub/kept.md
note tmp/scratch-plan.md
printf 'tmp/\n' > .gitignore
mkdir -p .git && printf 'ref: refs/heads/main\n' > .git/HEAD

if [ "$2" = "--big" ] || [ "$1" = "--big" ]; then
  n="${3:-${2:-100000}}"
  [ "$1" = "--big" ] && n="${2:-100000}"
  echo "generating $n notes…" >&2
  awk -v n="$n" 'BEGIN { for (i = 0; i < n; i++) printf "gen/area%d/topic%d/note-%d.md\n", i % 37, i % 211, i }' |
    while IFS= read -r f; do echo "$f"; done | xargs -n 1000 sh -c 'for f; do mkdir -p "${f%/*}"; : > "$f"; done' sh
fi
echo "fixture ready: $(pwd)" >&2
