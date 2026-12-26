#!/bin/bash
# electron-builder Linux afterInstall: expose the CLI next to the desktop binary.
set -e
INSTALL_DIR="${DPKG_INSTALL_PREFIX:-/opt}/RLM IDE"
if [ -f "$INSTALL_DIR/rlm" ]; then
  chmod 755 "$INSTALL_DIR/rlm" || true
  ln -sf "$INSTALL_DIR/rlm" /usr/bin/rlm || true
fi
if [ -x "$INSTALL_DIR/rlm-ide" ]; then
  ln -sf "$INSTALL_DIR/rlm-ide" /usr/bin/rlm-ide || true
fi
