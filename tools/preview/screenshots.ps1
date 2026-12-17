# Renders the preview scenes with headless Microsoft Edge into docs/images (README screenshots).
#   powershell -ExecutionPolicy Bypass -File tools\preview\screenshots.ps1 [-Town Meuspath]
param([string]$Town = "Meuspath")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge not found" }
$page = (Join-Path $PSScriptRoot "preview.html") -replace '\\', '/'
$out = Join-Path $root "docs\images"
$profileDir = Join-Path $env:TEMP "eifelnav-preview-profile"
New-Item -ItemType Directory -Force $out | Out-Null
foreach ($scene in "main", "share", "search", "settings") {
    $file = Join-Path $out "$scene.png"
    Start-Process -FilePath $edge -Wait -WindowStyle Hidden -ArgumentList @(
        "--headless=new", "--disable-gpu", "--hide-scrollbars", "--user-data-dir=`"$profileDir`"",
        "--force-device-scale-factor=2", "--window-size=380,680", "--virtual-time-budget=4000",
        "--screenshot=`"$file`"", "file:///$page`?town=$Town#$scene")
    Write-Host "$scene -> $file"
}
