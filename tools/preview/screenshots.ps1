# Renders the preview scenes with headless Microsoft Edge into docs/images (README screenshots).
#   powershell -ExecutionPolicy Bypass -File tools\preview\screenshots.ps1
# Each screenshot uses a different town and map setup, so together they show more of EifelNav.
# The URL parameters are documented in preview.html (zoom is an index 0-6, not a factor).
#
# Edge is driven through the DevTools protocol: the picture is taken only once the page sets
# window.previewDone, i.e. after the scene's clicks have had their effect. (Edge's own --screenshot
# flag shoots after a fixed time, which missed the clicks in about half of the runs.)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge not found" }
$page = (Join-Path $PSScriptRoot "preview.html") -replace '\\', '/'
$out = Join-Path $root "docs\images"
$profileDir = Join-Path $env:TEMP "eifelnav-preview-profile"
New-Item -ItemType Directory -Force $out | Out-Null

# image name = preview parameters + scene
$scenes = [ordered]@{
    "main"     = "town=Adenau&zoom=2#main"                             # route on the rotating standard map
    "share"    = "town=Kelberg&style=night&north=1&nav=0&zoom=3#meet"   # meeting point on a north-up night map
    "search"   = "town=Barweiler&q=muhle#search"                       # umlaut-tolerant search
    "settings" = "town=Falkenberg&style=light#settings"                # settings panel, light map style
}

# ---- DevTools protocol over a WebSocket (no extra tools needed)
$script:ws = $null
$script:msgId = 0
function Send-Cdp([string]$method, [hashtable]$params = @{}) {
    $script:msgId++
    $id = $script:msgId
    $json = @{ id = $id; method = $method; params = $params } | ConvertTo-Json -Depth 5 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $script:ws.SendAsync([ArraySegment[byte]]::new($bytes), "Text", $true, [Threading.CancellationToken]::None).Wait()
    $buf = New-Object byte[] 65536
    while ($true) {
        $ms = New-Object IO.MemoryStream
        do {
            $r = $script:ws.ReceiveAsync([ArraySegment[byte]]::new($buf), [Threading.CancellationToken]::None).Result
            $ms.Write($buf, 0, $r.Count)
        } while (-not $r.EndOfMessage)
        $text = [Text.Encoding]::UTF8.GetString($ms.ToArray())
        if ($text -match "^\{`"id`":$id,") {   # the reply to this call (events have no id)
            if ($text -match '"error":\{') { throw "DevTools $method failed: $text" }
            return $text
        }
    }
}
function Get-PageValue([string]$expr) {
    $reply = Send-Cdp "Runtime.evaluate" @{ expression = $expr; returnByValue = $true }
    if ($reply -match '"value":(true|false|"[^"]*"|-?[\d.]+)') { return $Matches[1] }
    return $null
}

if (Test-Path (Join-Path $profileDir "DevToolsActivePort")) { Remove-Item -Force (Join-Path $profileDir "DevToolsActivePort") }
$proc = Start-Process -FilePath $edge -PassThru -WindowStyle Hidden -ArgumentList @(
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--user-data-dir=`"$profileDir`"",
    "--remote-debugging-port=0", "--allow-file-access-from-files", "--window-size=380,680", "about:blank")
try {
    $portFile = Join-Path $profileDir "DevToolsActivePort"
    for ($i = 0; -not (Test-Path $portFile) -and $i -lt 100; $i++) { Start-Sleep -Milliseconds 100 }
    if (-not (Test-Path $portFile)) { throw "Edge did not start its DevTools endpoint" }
    $port = (Get-Content $portFile)[0]
    $target = (Invoke-RestMethod "http://127.0.0.1:$port/json/list") | Where-Object { $_.type -eq "page" } | Select-Object -First 1
    $script:ws = New-Object Net.WebSockets.ClientWebSocket
    $script:ws.ConnectAsync([Uri]$target.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
    Send-Cdp "Emulation.setDeviceMetricsOverride" @{ width = 380; height = 680; deviceScaleFactor = 2; mobile = $false } | Out-Null

    foreach ($name in $scenes.Keys) {
        $url = "file:///$page`?$($scenes[$name])"
        Send-Cdp "Page.navigate" @{ url = $url } | Out-Null
        # the scene id in the check makes sure we never read the previous page's flag
        $check = "location.search === decodeURI('?$($scenes[$name] -replace '#.*$')') && location.hash === '#$($scenes[$name] -replace '^[^#]*#')'" +
                 " ? (window.previewDone === true ? true : (window.previewDone || false)) : false"
        $state = $null
        for ($i = 0; $i -lt 150 -and $state -ne "true" -and $state -ne '"failed"'; $i++) {
            Start-Sleep -Milliseconds 100
            $state = Get-PageValue $check
        }
        if ($state -ne "true") { Write-Warning "$name`: scene did not complete ($state), skipped"; continue }
        $reply = Send-Cdp "Page.captureScreenshot" @{ format = "png" }
        if ($reply -notmatch '"data":"([^"]+)"') { throw "no screenshot data for $name" }
        $file = Join-Path $out "$name.png"
        [IO.File]::WriteAllBytes($file, [Convert]::FromBase64String($Matches[1]))
        Write-Host "$name -> $file"
    }
} finally {
    if ($script:ws) { $script:ws.Dispose() }
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
