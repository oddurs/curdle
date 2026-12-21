#!/bin/sh
set -eu

ROOT=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

VERSION="${1:-0.1.0}"
VERSION="${VERSION#v}"
BIN_PATH="${2:-$ROOT/bazel-bin/cli/curdle}"

if [ ! -x "$BIN_PATH" ]; then
  "$ROOT/scripts/task" build
fi
[ -x "$BIN_PATH" ] || {
  printf 'error: verified binary not found at %s\n' "$BIN_PATH" >&2
  exit 1
}

PKG_NAME="curdle-${VERSION}-x86_64-linux"
STAGE_ROOT="$ROOT/dist/stage"
STAGE_DIR="$STAGE_ROOT/$PKG_NAME"
ARCHIVE="$ROOT/dist/${PKG_NAME}.tar.gz"

mkdir -p \
  "$STAGE_DIR/bin" \
  "$STAGE_DIR/share/man/man1" \
  "$STAGE_DIR/share/bash-completion/completions" \
  "$STAGE_DIR/share/zsh/site-functions" \
  "$STAGE_DIR/share/fish/vendor_completions.d"

cp "$BIN_PATH" "$STAGE_DIR/bin/curdle"
chmod 0755 "$STAGE_DIR/bin/curdle"
cp "$ROOT/docs/curdle.1" "$STAGE_DIR/share/man/man1/curdle.1"
cp "$ROOT/completions/curdle.bash" "$STAGE_DIR/share/bash-completion/completions/curdle"
cp "$ROOT/completions/curdle.zsh" "$STAGE_DIR/share/zsh/site-functions/_curdle"
cp "$ROOT/completions/curdle.fish" "$STAGE_DIR/share/fish/vendor_completions.d/curdle.fish"
cp "$ROOT/LICENSE" "$STAGE_DIR/LICENSE"
cp "$ROOT/README.md" "$STAGE_DIR/README.md"

tar -C "$STAGE_ROOT" -czf "$ARCHIVE" "$PKG_NAME"
(
  cd "$ROOT/dist"
  sha256sum "${PKG_NAME}.tar.gz" > "${PKG_NAME}.tar.gz.sha256"
)

printf 'packaged %s\n' "$ARCHIVE"
cat "$ARCHIVE.sha256"
