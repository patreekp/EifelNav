# Builds dist\EifelNav-<version>.zip: what players download from the GitHub release page.
# Usage: powershell -ExecutionPolicy Bypass -File tools\make_release.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content (Join-Path $root "ui\app.json") -Raw | ConvertFrom-Json).version
$dist = Join-Path $root "dist"
$stage = Join-Path $dist "EifelNav"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force (Join-Path $stage "ui"), (Join-Path $stage "install") | Out-Null

Copy-Item (Join-Path $root "Install EifelNav.bat"), (Join-Path $root "Uninstall EifelNav.bat"),
          (Join-Path $root "README.md"), (Join-Path $root "LICENSE") $stage
Copy-Item (Join-Path $root "install\installer.ps1") (Join-Path $stage "install")
foreach ($f in "app.json", "eifelnav.css", "eifelnav-data.js", "eifelnav-locate.js", "eifelnav-map.js",
               "eifelnav-guide.js", "eifelnav-search.js", "eifelnav-host.js", "eifelnav.js") {
    Copy-Item (Join-Path $root "ui\$f") (Join-Path $stage "ui")
}

$zip = Join-Path $dist "EifelNav-$version.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path $stage -DestinationPath $zip
Remove-Item -Recurse -Force $stage
Write-Output ("{0} ({1:N1} MB)" -f $zip, ((Get-Item $zip).Length / 1MB))
