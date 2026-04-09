<#
.SYNOPSIS
    Installs Plaud → Obsidian skill and agent plugin for AI coding tools.
.DESCRIPTION
    Installs the plaud-obsidian plugin to ~/.copilot/installed-plugins/plaud-obsidian/
    (full plugin with agent + skill, for gh copilot CLI) and also copies the skill to
    ~/.copilot/skills/plaud-obsidian/ (for VS Code Copilot Chat). Optionally copies
    cross-tool compatibility files to the current project.
.PARAMETER SkillsPath
    Custom skills installation path. Defaults to ~/.copilot/skills/plaud-obsidian.
.PARAMETER PluginPath
    Custom plugin installation path. Defaults to ~/.copilot/installed-plugins/plaud-obsidian.
.PARAMETER ProjectPath
    Path to copy compatibility files into. Defaults to current directory.
.PARAMETER SkipCompatibility
    Skip copying compatibility files to project root.
.EXAMPLE
    .\install.ps1
.EXAMPLE
    .\install.ps1 -ProjectPath "C:\MyProject" -SkipCompatibility
#>
param(
    [string]$SkillsPath = "",
    [string]$PluginPath = "",
    [string]$ProjectPath = ".",
    [switch]$SkipCompatibility
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Write-Status($message) { Write-Host "[*] $message" -ForegroundColor Cyan }
function Write-Success($message) { Write-Host "[+] $message" -ForegroundColor Green }
function Write-Info($message) { Write-Host "    $message" -ForegroundColor Gray }

Write-Host ""
Write-Host "╔══════════════════════════════════════════════╗" -ForegroundColor Magenta
Write-Host "║   Plaud → Obsidian Skill Installer           ║" -ForegroundColor Magenta
Write-Host "╚══════════════════════════════════════════════╝" -ForegroundColor Magenta
Write-Host ""

# --- Determine paths ---
if ([string]::IsNullOrEmpty($SkillsPath)) {
    $SkillsPath = Join-Path $env:USERPROFILE ".copilot\skills\plaud-obsidian"
}
if ([string]::IsNullOrEmpty($PluginPath)) {
    $PluginPath = Join-Path $env:USERPROFILE ".copilot\installed-plugins\plaud-obsidian"
}

# --- Install full plugin (agent + skill + manifest) ---
Write-Status "Installing plugin to $PluginPath"
if (Test-Path $PluginPath) {
    Write-Info "Removing existing plugin installation..."
    Remove-Item -Recurse -Force $PluginPath
}
New-Item -ItemType Directory -Force -Path $PluginPath | Out-Null

# Copy entire project structure needed by the plugin manifest
$foldersToInstall = @("skills", "agents", ".github")
foreach ($folder in $foldersToInstall) {
    $src = Join-Path $ScriptDir $folder
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination $PluginPath -Recurse -Force
        Write-Info "Installed: $folder/"
    }
}
Write-Success "Plugin installed: plaud-obsidian (with PlaudObsidian agent)"

# --- Install skill to skills path (for VS Code Copilot Chat) ---
Write-Status "Installing skill to $SkillsPath"
if (Test-Path $SkillsPath) {
    Write-Info "Removing existing skill installation..."
    Remove-Item -Recurse -Force $SkillsPath
}
New-Item -ItemType Directory -Force -Path $SkillsPath | Out-Null

$skillSrc = Join-Path $ScriptDir "skills\plaud-obsidian"
Copy-Item -Path "$skillSrc\*" -Destination $SkillsPath -Recurse
Write-Success "Skill installed: plaud-obsidian"

# --- Build if dist/ is missing ---
$distPath = Join-Path $ScriptDir "dist\cli.js"
if (-not (Test-Path $distPath)) {
    Write-Status "Building plaud-obsidian CLI (dist/ not found)..."
    Push-Location $ScriptDir
    try {
        npm run build
        Write-Success "Build complete"
    } catch {
        Write-Host "[!] Build failed — run 'npm run build' manually in $ScriptDir" -ForegroundColor Yellow
    }
    Pop-Location
}

# --- Compatibility files ---
if (-not $SkipCompatibility) {
    $compatSrc = Join-Path $ScriptDir "compatibility"
    $projectRoot = Resolve-Path $ProjectPath

    Write-Status "Copying compatibility files to $projectRoot"

    $files = @(
        @{ src = "CLAUDE.md";        dst = "CLAUDE.md" }
        @{ src = "AGENTS.md";        dst = "AGENTS.md" }
        @{ src = ".cursorrules";     dst = ".cursorrules" }
        @{ src = ".windsurfrules";   dst = ".windsurfrules" }
    )

    foreach ($f in $files) {
        $src = Join-Path $compatSrc $f.src
        $dst = Join-Path $projectRoot $f.dst
        if (Test-Path $src) {
            Copy-Item -Path $src -Destination $dst -Force
            Write-Info "Copied: $($f.dst)"
        }
    }
    Write-Success "Compatibility files installed"
}

Write-Host ""
Write-Success "Installation complete!"
Write-Host ""
Write-Host "Usage (GitHub Copilot CLI):" -ForegroundColor White
Write-Host "  Ask Copilot: 'Sync my Plaud recordings from last week to Obsidian'" -ForegroundColor Gray
Write-Host ""
Write-Host "Usage (direct CLI):" -ForegroundColor White
$cliPath = Join-Path $ScriptDir "dist\cli.js"
Write-Host "  node $cliPath sync --last 7d --target github" -ForegroundColor Gray
Write-Host ""
Write-Host "Check config:" -ForegroundColor White
Write-Host "  node $cliPath config" -ForegroundColor Gray
Write-Host ""
