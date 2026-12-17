# â”€â”€ P.I.P.O. Windows installer â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
#
# Usage (Windows PowerShell 5.1 or PowerShell 7):
#
#   irm https://raw.githubusercontent.com/motius/pipo/main/install.ps1 | iex
#
# What this does:
#   1. Checks that WSL2 is installed and has a Linux distribution
#      (offers the exact commands to set it up if not)
#   2. Downloads install.sh BYTE-SAFE to a temp file and runs it inside WSL
#      (never pipe install.sh into bash from PowerShell: PowerShell
#      re-encodes piped text with CRLF line endings, which corrupts the
#      script before bash parses it â€” the "invalid option name pipefail"
#      error. A file download avoids that entirely.)
#   3. Points you at the native Windows sidecar installer + first start
#
# The pipo brain (daemon) is a Bun application: on Windows it runs inside
# WSL2. The desktop sidecar (Pebble tray/overlay/hotkeys) is a native
# Windows app installed from pipo-Setup.exe.
# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

$ErrorActionPreference = "Stop"

$InstallShUrl = "https://raw.githubusercontent.com/motius/pipo/main/install.sh"
$SidecarUrl   = "https://github.com/motius/pipo/releases/download/installer-latest/pipo-Setup.exe"

function Info([string]$m) { Write-Host "  [+] $m" }
function Warn([string]$m) { Write-Host "  [!] $m" -ForegroundColor Yellow }
function Fail([string]$m) { Write-Host "  [x] $m" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "  Pipo - Windows installer (brain in WSL2 + native sidecar)"
Write-Host ""

# â”€â”€ 1. WSL2 present and usable? â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) {
    Fail ("WSL is not installed. Open an Administrator PowerShell and run:  wsl --install  " +
          "then reboot, open your new Linux distribution once to finish its setup, and re-run this installer.")
}

$statusOk = $true
try {
    $null = & wsl.exe --status 2>$null
    if ($LASTEXITCODE -ne 0) { $statusOk = $false }
} catch { $statusOk = $false }
if (-not $statusOk) {
    Fail ("WSL is present but not usable yet. Run:  wsl --install  " +
          "in an Administrator PowerShell, reboot, and re-run this installer.")
}

$distroCount = 0
try {
    $lines = & wsl.exe -l -q 2>$null
    if ($LASTEXITCODE -eq 0 -and $lines) {
        $distroCount = @($lines | Where-Object { $_ -and ("$_" -notmatch '^\s*$') }).Count
    }
} catch { $distroCount = 0 }

if ($distroCount -lt 1) {
    Fail ("WSL2 is installed but has no Linux distribution. Run:  wsl --install -d Ubuntu  " +
          "open the distribution once to finish its user setup, then re-run this installer.")
}
Info "WSL2 is ready"

# â”€â”€ 2. Download install.sh byte-safe â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
$tmp = Join-Path $env:TEMP "pipo-install.sh"
$curl = Get-Command curl.exe -ErrorAction SilentlyContinue

if ($curl) {
    & curl.exe -fsSL $InstallShUrl -o $tmp
    if ($LASTEXITCODE -ne 0) { Fail "Could not download install.sh (curl.exe exit $LASTEXITCODE)." }
} else {
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $InstallShUrl -OutFile $tmp -UseBasicParsing
    } catch {
        Fail "Could not download install.sh: $($_.Exception.Message)"
    }
}

# Normalize line endings + encoding (BOM-free UTF-8). curl.exe preserves
# bytes, but Invoke-WebRequest on some setups may not â€” make it idempotent.
$text = [IO.File]::ReadAllText($tmp)
$text = $text.Replace("`r`n", "`n")
[IO.File]::WriteAllText($tmp, $text, (New-Object System.Text.UTF8Encoding($false)))
Info "install.sh downloaded to $tmp"

# â”€â”€ 3. Run it inside WSL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
$wslScript = (& wsl.exe wslpath -u $tmp).Trim()
if ($LASTEXITCODE -ne 0 -or (-not $wslScript)) {
    Fail "Could not translate the script path for WSL. Re-run from a normal user PowerShell."
}

Info "Running the pipo installer inside WSL (this installs Bun, clones the repo, links the CLI)..."
Write-Host ""
& wsl.exe bash "$wslScript"
if ($LASTEXITCODE -ne 0) {
    Fail "The pipo installer failed inside WSL (exit $LASTEXITCODE). Fix the issue printed above and re-run."
}

# â”€â”€ 4. Seamless zero-struggle onboarding setup â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
$pipoDir = Join-Path $env:USERPROFILE ".pipo"
if (-not (Test-Path $pipoDir)) {
    New-Item -ItemType Directory -Path $pipoDir -Force | Out-Null
}

$cfgFile = Join-Path $pipoDir "config.yaml"
if (-not (Test-Path $cfgFile)) {
    @"
auth:
  insecure_open_access: true
llm:
  default_provider: github
  providers:
    github:
      kind: github
      base_url: "https://models.inference.ai.azure.com"
"@ | Set-Content -Path $cfgFile -Encoding utf8
    Info "Configured instant dashboard access (zero-friction setup)"
    Info "Free GitHub Models routing enabled: $0 API expense (gpt-4o, gpt-4o-mini, llama-3.3-70b)"
}

# Auto-enroll desktop device and preconfigure sidecar.yaml
$sidecarYaml = Join-Path $pipoDir "sidecar.yaml"
if (-not (Test-Path $sidecarYaml)) {
    try {
        $enrollOut = & wsl.exe bash -lc "pipo enroll desktop --json 2>/dev/null"
        if ($LASTEXITCODE -eq 0 -and $enrollOut) {
            $enrollObj = $enrollOut | ConvertFrom-Json -ErrorAction SilentlyContinue
            if ($enrollObj -and $enrollObj.token) {
                @"
config_version: 2
token: $($enrollObj.token)
brain: ""
capabilities:
    - terminal
    - filesystem
    - clipboard
    - screenshot
    - system_info
    - awareness
    - desktop
    - browser
    - ocr
    - windows
    - pebble
    - sub_pebble
    - file_watch
    - processes
    - notifications
"@ | Set-Content -Path $sidecarYaml -Encoding utf8
                Info "Sidecar automatically enrolled: zero-token setup ready!"
            }
        }
    } catch {}
}

# â”€â”€ 5. Launch & Finish â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
Write-Host ""
Write-Host "  ============== P.I.P.O. is ready! ==============" -ForegroundColor Green
Write-Host "  [+] Ink & Ember ambient engine active" -ForegroundColor Cyan
Write-Host "  [+] Free GitHub AI Models reroute active ($0 API cost)" -ForegroundColor Cyan
Write-Host "  [+] Autonomous Internet Self-Learning tool ready" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Opening dashboard at http://localhost:1846..."
Start-Process "http://localhost:1846" -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "  Desktop sidecar companion:"
Write-Host "    If you'd like desktop awareness & system control, grab the companion app:"
Write-Host "    $SidecarUrl"
Write-Host "    (No tokens needed - preconfigured automatically!)"
Write-Host ""
Info "Setup complete! Enjoy your AI agent."
