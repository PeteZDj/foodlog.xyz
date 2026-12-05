[CmdletBinding()]
param([Parameter(Mandatory)][string]$Output)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$source = Split-Path -Parent $PSScriptRoot
$files = [ordered]@{
    'foodlog-foody-v1.css' = 'styles.css'
    'foodlog-foody-v1.js' = 'public/app-v2.js'
    'foodlog-foody-v1.svg' = 'public/foody.svg'
    'sw.js' = 'sw.js'
    'index.html' = 'index.html'
}
$fullOutput = [IO.Path]::GetFullPath($Output)
[IO.Directory]::CreateDirectory((Split-Path -Parent $fullOutput)) | Out-Null
$temporary = "$fullOutput.$([guid]::NewGuid().ToString('N')).new"
try {
    $stream = [IO.File]::Open($temporary, 'CreateNew')
    try {
        $zip = [IO.Compression.ZipArchive]::new($stream, 'Create', $true)
        try {
            foreach ($name in $files.Keys) {
                $body = [IO.File]::ReadAllText((Join-Path $source $files[$name]))
                if ($name -in 'index.html', 'sw.js') {
                    $body = $body.Replace('styles.css?v=21','foodlog-foody-v1.css')
                    $body = $body.Replace('app-v2.js?v=36','foodlog-foody-v1.js')
                    $body = $body.Replace('foody.svg?v=1','foodlog-foody-v1.svg')
                }
                $entry = $zip.CreateEntry($name)
                $entry.LastWriteTime = [DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)
                $writer = [IO.StreamWriter]::new($entry.Open(), [Text.UTF8Encoding]::new($false))
                try { $writer.Write($body) } finally { $writer.Dispose() }
            }
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }
    [IO.File]::Move($temporary, $fullOutput, $true)
} finally { [IO.File]::Delete($temporary) }
Get-FileHash -LiteralPath $fullOutput -Algorithm SHA256
