#Requires -Version 7.2
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$Apk,
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [Parameter(Mandatory)][string]$Downloads,
    [Parameter(Mandatory)][string]$BuildTools,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ExpectedCertificate,
    [Parameter(Mandatory)][string]$Notes
)

$ErrorActionPreference = 'Stop'
$asset = Get-Item -LiteralPath $Apk
$root = (Get-Item -LiteralPath $Downloads).FullName
$manifestPath = Join-Path $root 'versions.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json -AsHashtable

$verified = & (Join-Path $BuildTools 'apksigner.bat') verify --print-certs $asset.FullName
if ($LASTEXITCODE) { throw 'APK signing verification failed.' }
$cert = @($verified | Select-String '^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$')
if ($cert.Count -ne 1 -or $cert[0].Matches[0].Groups[1].Value -ine $ExpectedCertificate) {
    throw 'The APK does not have the approved Foodlog signing certificate.'
}

$details = & (Join-Path $BuildTools 'aapt.exe') dump badging $asset.FullName
if ($LASTEXITCODE) { throw 'Could not read Android release metadata.' }
$match = @($details | Select-String "^package: name='xyz\.foodlog\.app' versionCode='([1-9]\d*)' versionName='([^']+)'")
if ($match.Count -ne 1 -or $match[0].Matches[0].Groups[2].Value -cne $Version -or
    !($details -match "^uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'")) {
    throw 'This release needs the requested version of the Foodlog website flavor.'
}
$code = [int]$match[0].Matches[0].Groups[1].Value
$published = $manifest.apps.foodlog
$hash = (Get-FileHash -LiteralPath $asset.FullName).Hash.ToLowerInvariant()
if ($code -lt $published.versionCode -or ($code -eq $published.versionCode -and $hash -ne $published.sha256)) {
    throw 'The new APK must advance the current release or exactly match an already-published version.'
}
$names = "foodlog-$Version.apk", 'foodlog-android.apk', 'foodlog.apk'
$versioned = Join-Path $root $names[0]
if ((Test-Path -LiteralPath $versioned) -and (Get-FileHash -LiteralPath $versioned).Hash -ine $hash) {
    throw 'A different APK already uses this release version.'
}
if (!$PSCmdlet.ShouldProcess($root, "Publish verified Foodlog Android $Version ($code) and refresh versions.json")) { return }

$published.versionName = $Version
$published.versionCode = $code
$published.apkUrl = "https://foodlog.xyz/downloads/$($names[0])"
$published.sha256 = $hash
$published.sizeMB = [Math]::Round($asset.Length / 1MB, 1)
$published.notes = $Notes
$token = [Guid]::NewGuid().ToString('N')
foreach ($name in $names) {
    $target = Join-Path $root $name
    $temporary = "$target.$token.new"
    try {
        [IO.File]::Copy($asset.FullName, $temporary)
        if ((Get-FileHash -LiteralPath $temporary).Hash -ine $hash) { throw 'APK changed while staging.' }
        [IO.File]::Move($temporary, $target, $name -ne $names[0])
    } catch [IO.IOException] {
        if (!(Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target).Hash -ine $hash) { throw }
    } finally { [IO.File]::Delete($temporary) }
}
$temporary = "$manifestPath.$token.new"
try {
    [IO.File]::WriteAllText($temporary, (ConvertTo-Json -InputObject $manifest -Depth 12) + "`n")
    [IO.File]::Replace($temporary, $manifestPath, $null)
} finally { [IO.File]::Delete($temporary) }

[pscustomobject]@{ version = $Version; code = $code; sha256 = $hash; certificate = $ExpectedCertificate.ToLowerInvariant(); bytes = $asset.Length }
