param([Parameter(Mandatory)][string]$Apk)
$ErrorActionPreference = 'Stop'
$analyzer = Join-Path $env:ANDROID_HOME 'cmdline-tools/latest/bin/apkanalyzer.bat'
$manifestText = & $analyzer manifest print (Resolve-Path -LiteralPath $Apk).Path
if ($LASTEXITCODE -ne 0) { throw 'Cannot read the packaged Android manifest.' }
$manifest = [xml]($manifestText -join "`n")
$android = 'http://schemas.android.com/apk/res/android'
$filters = $manifest.SelectNodes('//activity/intent-filter | //activity-alias/intent-filter')
$hasCallback = $false
$hasNativeLinks = $false
foreach ($filter in $filters) {
  $data = @($filter.SelectNodes('data'))
  $schemes = @($data | ForEach-Object { $_.GetAttribute('scheme',$android) })
  if ($schemes -contains 'foodlog') { $hasCallback = $true }
  if ($schemes -notcontains 'https') { continue }
  $hosts = @($data | ForEach-Object { $_.GetAttribute('host',$android) })
  if (!($hosts -contains 'foodlog.xyz' -or $hosts -contains 'www.foodlog.xyz')) { continue }
  $hasNativeLinks = $true
  $paths = @($data | ForEach-Object { $_.GetAttribute('path',$android) } | Where-Object { $_ })
  $prefixes = @($data | ForEach-Object { $_.GetAttribute('pathPrefix',$android) } | Where-Object { $_ })
  if (!$paths.Count -and !$prefixes.Count) { throw 'Unrestricted FoodLog HTTPS filter in APK.' }
  foreach ($browserPath in @('/mobile-signin.html','/api/auth/google','/downloads/foodlog.apk')) {
    if ($paths -contains $browserPath -or @($prefixes | Where-Object { $browserPath.StartsWith($_) }).Count) {
      throw "APK claims browser-only path $browserPath"
    }
  }
  if (@($data | Where-Object { $_.HasAttribute('pathPattern',$android) -or $_.HasAttribute('pathAdvancedPattern',$android) -or $_.HasAttribute('pathSuffix',$android) }).Count) { throw 'Check new path patterns before releasing.' }
}
if (!$hasCallback -or !$hasNativeLinks) { throw 'Missing browser return scheme or native App Links.' }
Write-Output 'Packaged Android sign-in routes verified.'
