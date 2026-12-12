# restore-lfs.ps1
# Copies real Git LFS binaries from cloned original repos into panda-ai-mcp.
# Run from a file, not by pasting:
#   powershell -ExecutionPolicy Bypass -File .\restore-lfs.ps1 -Src C:\orig -Dst "C:\Users\sweth\Downloads\PANDA AI MCP\panda-ai-mcp"
param(
  [Parameter(Mandatory = $true)] [string]$Src,
  [Parameter(Mandatory = $true)] [string]$Dst
)

$list = Join-Path $Dst 'MISSING_LFS_FILES.txt'
if (-not (Test-Path $list)) { Write-Error "Not found: $list"; exit 1 }

$ok = 0
$notFound = New-Object System.Collections.Generic.List[string]

foreach ($line in Get-Content $list) {
  $rel = $line.Trim() -replace '^- ', ''
  if ($rel -eq '' -or $rel.StartsWith('#')) { continue }

  # path inside the project, e.g. vendor/effekseer/Release/x.png -> Release\x.png
  $inside = ($rel -replace '^vendor/[^/]+/', '') -replace '/', '\'
  $name = Split-Path $inside -Leaf

  $hit = Get-ChildItem -Path $Src -Recurse -File -Filter $name -ErrorAction SilentlyContinue |
         Where-Object { $_.FullName.EndsWith($inside) -and $_.Length -gt 200 } |
         Select-Object -First 1

  if ($hit) {
    $target = Join-Path $Dst ($rel -replace '/', '\')
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    Copy-Item $hit.FullName $target -Force
    $ok++
  } else {
    $notFound.Add($rel)
  }
}

Write-Output "Restored: $ok"
Write-Output "Not found: $($notFound.Count)"
$notFound | Set-Content (Join-Path $Dst 'NOT_FOUND.txt')
