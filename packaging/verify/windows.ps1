# Install the Windows package for this user, start the app and wait until its window has
# loaded the UI (the WebView is connected to the app's own server), and remove it again.
#
#   packaging/verify/windows.ps1 SETUP.EXE
param([Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'

Start-Process -Wait -FilePath $Setup -ArgumentList '/S'
$folder = Join-Path $env:LOCALAPPDATA 'JSONBro'
$program = Join-Path $folder 'jsonbro-gui.exe'
if (-not (Test-Path $program)) { throw "$program is not there" }
Write-Output "OK: installed $((Get-Item $program).VersionInfo.ProductVersion) in $folder"

$file = Join-Path $PSScriptRoot '../../examples/order.json' | Resolve-Path
$app = Start-Process -PassThru -FilePath $program -ArgumentList "`"$file`""
$port = $null
$loaded = $false
foreach ($try in 1..120) {
    if ($app.HasExited) { throw "the app ended early with $($app.ExitCode)" }
    if (-not $port) {
        $port = Get-NetTCPConnection -State Listen -OwningProcess $app.Id -ErrorAction SilentlyContinue |
            Select-Object -First 1 -ExpandProperty LocalPort
    }
    if ($port -and (Get-NetTCPConnection -State Established -LocalPort $port -ErrorAction SilentlyContinue)) {
        $loaded = $true
        break
    }
    Start-Sleep -Milliseconds 500
}
if (-not $loaded) { throw "the window did not load the UI (port: $port)" }
Write-Output "OK: the window loaded the UI from 127.0.0.1:$port"
Stop-Process -Id $app.Id
$app.WaitForExit()

Start-Process -Wait -FilePath (Join-Path $folder 'uninstall.exe') -ArgumentList '/S'
# The uninstaller goes on in a copy of itself.
foreach ($try in 1..30) { if (Test-Path $program) { Start-Sleep 1 } }
if (Test-Path $program) { throw "$program is still there" }
Write-Output 'OK: removed'
