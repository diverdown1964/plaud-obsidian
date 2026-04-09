#!/usr/bin/env bash
# Installs Plaud → Obsidian plugin (agent + skill) for AI coding tools.
# Usage: ./install.sh [--skills-path PATH] [--plugin-path PATH] [--project-path PATH] [--skip-compatibility]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILLS_PATH=""
PLUGIN_PATH=""
PROJECT_PATH="."
SKIP_COMPAT=false

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skills-path) SKILLS_PATH="$2"; shift 2 ;;
        --plugin-path) PLUGIN_PATH="$2"; shift 2 ;;
        --project-path) PROJECT_PATH="$2"; shift 2 ;;
        --skip-compatibility) SKIP_COMPAT=true; shift ;;
        *) echo "Unknown option: $1"; exit 1 ;;
    esac
done

info()    { echo "    $*"; }
status()  { echo "[*] $*"; }
success() { echo "[+] $*"; }

echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║   Plaud → Obsidian Skill Installer           ║"
echo "╚══════════════════════════════════════════════╝"
echo ""

# --- Determine paths ---
if [[ -z "$SKILLS_PATH" ]]; then
    SKILLS_PATH="$HOME/.copilot/skills/plaud-obsidian"
fi
if [[ -z "$PLUGIN_PATH" ]]; then
    PLUGIN_PATH="$HOME/.copilot/installed-plugins/plaud-obsidian"
fi

# --- Install full plugin (agent + skill + manifest) ---
status "Installing plugin to $PLUGIN_PATH"
rm -rf "$PLUGIN_PATH"
mkdir -p "$PLUGIN_PATH"

for folder in skills agents .github; do
    src="$SCRIPT_DIR/$folder"
    if [[ -d "$src" ]]; then
        cp -r "$src" "$PLUGIN_PATH/"
        info "Installed: $folder/"
    fi
done
success "Plugin installed: plaud-obsidian (with PlaudObsidian agent)"

# --- Install skill to skills path (for VS Code Copilot Chat) ---
status "Installing skill to $SKILLS_PATH"
rm -rf "$SKILLS_PATH"
mkdir -p "$SKILLS_PATH"

cp -r "$SCRIPT_DIR/skills/plaud-obsidian/." "$SKILLS_PATH/"
success "Skill installed: plaud-obsidian"

# --- Build if dist/ is missing ---
if [[ ! -f "$SCRIPT_DIR/dist/cli.js" ]]; then
    status "Building plaud-obsidian CLI (dist/ not found)..."
    pushd "$SCRIPT_DIR" > /dev/null
    if npm run build; then
        success "Build complete"
    else
        echo "[!] Build failed — run 'npm run build' manually in $SCRIPT_DIR"
    fi
    popd > /dev/null
fi

# --- Compatibility files ---
if [[ "$SKIP_COMPAT" == false ]]; then
    COMPAT_SRC="$SCRIPT_DIR/compatibility"
    PROJECT_ROOT="$(realpath "$PROJECT_PATH")"

    status "Copying compatibility files to $PROJECT_ROOT"

    for f in CLAUDE.md AGENTS.md .cursorrules .windsurfrules; do
        src="$COMPAT_SRC/$f"
        if [[ -f "$src" ]]; then
            cp "$src" "$PROJECT_ROOT/$f"
            info "Copied: $f"
        fi
    done
    success "Compatibility files installed"
fi

echo ""
success "Installation complete!"
echo ""
echo "Usage (GitHub Copilot CLI):"
echo "  Ask Copilot: 'Sync my Plaud recordings from last week to Obsidian'"
echo ""
echo "Usage (direct CLI):"
echo "  node \"$SCRIPT_DIR/dist/cli.js\" sync --last 7d --target github"
echo ""
echo "Check config:"
echo "  node \"$SCRIPT_DIR/dist/cli.js\" config"
echo ""
