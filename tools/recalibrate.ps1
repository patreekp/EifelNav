# Ricalcola l'allineamento dai log di guida raccolti, ricostruisce i dati e reinstalla la mod.
# Uso: powershell -ExecutionPolicy Bypass -File tools\recalibrate.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    python tools\calibrate.py
    if ($LASTEXITCODE -ne 0) { throw 'calibrate.py fallito' }
    python tools\build_data.py
    if ($LASTEXITCODE -ne 0) { throw 'build_data.py fallito' }
    & (Join-Path $PSScriptRoot 'install_dev.ps1')
} finally { Pop-Location }
