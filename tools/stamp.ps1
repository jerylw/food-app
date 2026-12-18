# Writes the version code into docs/sw.js. Run it after you change any file in docs/ (tools\stamp.bat does the same).
# The code is made from the files themselves, so it changes exactly when something changed. The checker recomputes it
# the same way (tests/static.test.js) and fails if sw.js is out of date.
#   code = first 8 hex of SHA-256 over lines "<path>:<sha256 of file>\n", paths sorted A-Z, text files with CR removed.
$ErrorActionPreference = 'Stop'
$docs = (Resolve-Path (Join-Path $PSScriptRoot '..\docs')).Path
$swPath = Join-Path $docs 'sw.js'
$sw = [IO.File]::ReadAllText($swPath)
$m = [regex]::Match($sw, "const FILES = \[(.*?)\];", 'Singleline')
if (-not $m.Success) { throw 'Could not find the FILES list in sw.js' }
$found = [string[]]@([regex]::Matches($m.Groups[1].Value, "'([^']*)'") | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -ne './' })
$files = New-Object 'System.Collections.Generic.List[string]'
$files.AddRange($found)
$files.Sort([StringComparer]::Ordinal)   # strict by character code (capitals before lower case), same as the checker
$textExt = '.html', '.js', '.css', '.webmanifest', '.txt', '.md', ''
$sha = [Security.Cryptography.SHA256]::Create()
$hex = { param($b) (($sha.ComputeHash($b) | ForEach-Object { $_.ToString('x2') }) -join '') }
$sb = New-Object Text.StringBuilder
foreach ($f in $files) {
  $p = Join-Path $docs $f
  if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "sw.js lists '$f' but the file does not exist" }
  $bytes = [IO.File]::ReadAllBytes($p)
  $ext = [IO.Path]::GetExtension($f).ToLowerInvariant()
  if ($textExt -contains $ext) { $bytes = [byte[]]@($bytes | Where-Object { $_ -ne 13 }) }
  [void]$sb.Append($f + ':' + (& $hex $bytes) + "`n")
}
$code = (& $hex ([Text.Encoding]::UTF8.GetBytes($sb.ToString()))).Substring(0, 8)
$new = [regex]::Replace($sw, "const CACHE = '[^']*';", "const CACHE = 'foodspots-$code';")
if ($new -ne $sw) { [IO.File]::WriteAllText($swPath, $new, (New-Object Text.UTF8Encoding $false)); Write-Host "sw.js version is now foodspots-$code" }
else { Write-Host "sw.js already up to date (foodspots-$code)" }
