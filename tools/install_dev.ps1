# Installa (o aggiorna) l'app EifelNav nel loader ACE UI App Loader, per sviluppo.
# Uso: powershell -ExecutionPolicy Bypass -File tools\install_dev.ps1 [-Uninstall]
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ace = Join-Path $env:USERPROFILE 'Saved Games\ACE'
$app = Join-Path $ace 'mods\uiresources\ACEUIAppLoader\eifelnav'
$marker = Join-Path $ace 'Video\ACEUIAppLoader-eifelnav.settingspreset'

if ($Uninstall) {
    if (Test-Path $app) { Remove-Item -Recurse -Force $app }
    if (Test-Path $marker) { Remove-Item -Force $marker }
    Write-Output 'EifelNav rimosso.'
    return
}
if (-not (Test-Path $ace)) { throw "Cartella $ace non trovata: avvia il gioco una volta." }
New-Item -ItemType Directory -Force $app | Out-Null
foreach ($f in 'app.json', 'eifelnav.js', 'eifelnav.css', 'eifelnav-locate.js', 'eifelnav-map.js', 'eifelnav-guide.js', 'eifelnav-search.js', 'eifelnav-host.js', 'eifelnav-data.js') {
    Copy-Item (Join-Path $root "ui\$f") $app -Force
}
New-Item -ItemType Directory -Force (Split-Path $marker) | Out-Null
if (-not (Test-Path $marker)) { New-Item -ItemType File $marker | Out-Null }
Write-Output "EifelNav installato in $app (ricarica l'HUD: esci e rientra nel free roam)."
