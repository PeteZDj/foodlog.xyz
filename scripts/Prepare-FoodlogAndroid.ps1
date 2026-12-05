#Requires -Version 7.2
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$tracked = @(git -C $repo ls-files -- foodlog-rn/android/)
if ($LASTEXITCODE -or !$tracked) { throw 'Run this from the Foodlog Git checkout.' }
$app = Join-Path $repo 'foodlog-rn'
$expo = Join-Path $app 'node_modules/expo/bin/cli'
if (!(Test-Path -LiteralPath $expo -PathType Leaf)) { throw 'Install the locked Foodlog mobile dependencies first.' }

# Expo generates the Android scaffold. Restore versioned native customizations
# afterwards, including the website updater flavor and browser sign-in routes.
$overlays = @{}
foreach ($name in $tracked) {
    $path = Join-Path $repo $name
    $overlays[$path] = [IO.File]::ReadAllBytes($path)
}
Push-Location $app
try {
    & node $expo prebuild --platform android --no-install
    if ($LASTEXITCODE) { throw 'Expo Android prebuild failed.' }
} finally {
    foreach ($path in $overlays.Keys) {
        [IO.Directory]::CreateDirectory((Split-Path -Parent $path)) | Out-Null
        [IO.File]::WriteAllBytes($path, $overlays[$path])
    }
    Pop-Location
}
