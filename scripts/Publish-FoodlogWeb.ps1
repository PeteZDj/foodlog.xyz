[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$Package,
    [Parameter(Mandatory)][ValidateSet('1.9.0')][string]$Version,
    [Parameter(Mandatory)][string]$WebRoot
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$root = (Get-Item -LiteralPath $WebRoot).FullName
$releaseAssets = 'foodlog-foody-v1.css', 'foodlog-foody-v1.js', 'foodlog-foody-v1.svg'
$entryFiles = 'sw.js', 'index.html'
$expected = $releaseAssets + $entryFiles
foreach ($file in $entryFiles) {
    if (!(Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) { throw "Missing existing Foodlog file $file in the target root." }
}

$archiveStream = [IO.File]::OpenRead((Get-Item -LiteralPath $Package).FullName)
$content = @{}
try {
    $zip = [IO.Compression.ZipArchive]::new($archiveStream, 'Read', $true)
    try {
        if ($zip.Entries.Count -ne $expected.Count) { throw 'Unexpected number of files in the Foodlog package.' }
        foreach ($entry in $zip.Entries) {
            $name = $entry.FullName
            if ($name -cnotin $expected -or $content.ContainsKey($name) -or $entry.Length -lt 1 -or $entry.Length -gt 2097152) {
                throw 'Unexpected path, duplicate or file size in the Foodlog package.'
            }
            $inputStream = $entry.Open()
            $bytes = [byte[]]::new([int]$entry.Length)
            try {
                $inputStream.ReadExactly($bytes)
                if ($inputStream.ReadByte() -ne -1) { throw 'The entry exceeded its declared size.' }
            } finally { $inputStream.Dispose() }
            $content[$name] = $bytes
        }
    } finally { $zip.Dispose() }
} finally { $archiveStream.Dispose() }

foreach ($file in $entryFiles) {
    $body = [Text.Encoding]::UTF8.GetString($content[$file])
    foreach ($name in $releaseAssets) {
        if (!$body.Contains($name)) { throw "Foodlog $file is missing its versioned asset $name." }
    }
}
foreach ($name in $releaseAssets) {
    $target = Join-Path $root $name
    if ((Test-Path -LiteralPath $target) -and
        (Get-FileHash -LiteralPath $target).Hash -ne [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([byte[]]$content[$name]))) {
        throw "A different asset already uses the immutable name $name."
    }
}
if (!$PSCmdlet.ShouldProcess($root, "Publish Foodlog Web $Version ($($expected.Count) validated files)")) { return }

$token = [guid]::NewGuid().ToString('N')
$staged = @{}
$published = [Collections.Generic.List[string]]::new()
$finished = $false
try {
    foreach ($name in $expected) {
        $staged[$name] = Join-Path $root ".$name.$token.new"
        [IO.File]::WriteAllBytes($staged[$name], $content[$name])
    }
    foreach ($name in $releaseAssets) {
        $target = Join-Path $root $name
        if (![IO.File]::Exists($target)) { [IO.File]::Move($staged[$name], $target) }
    }
    foreach ($name in $entryFiles) {
        $target = Join-Path $root $name
        [IO.File]::Replace($staged[$name], $target, "$target.$token.previous")
        $published.Add($target)
    }
    $finished = $true
} catch {
    foreach ($target in $published) {
        [IO.File]::Replace("$target.$token.previous", $target, $null)
    }
    throw
} finally {
    foreach ($temporary in $staged.Values) { [IO.File]::Delete($temporary) }
    if ($finished) {
        foreach ($target in $published) { [IO.File]::Delete("$target.$token.previous") }
    }
}
Write-Output "Published Foodlog Web $Version to $root."
