$ErrorActionPreference = 'Stop'
$configuration = Get-Content -Raw (Join-Path $PSScriptRoot 'config.json') | ConvertFrom-Json
$src = Join-Path $env:RUNNER_TEMP 'scanner-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-scanner'
git init $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src fetch --depth 1 https://github.com/chadlrnsn/aes-dumper-rs.git $($configuration.scanner_revision)
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src checkout --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Push-Location $src
try {
  cargo build --locked --release -p aes-dumper-cli
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $src 'target/release/aes-dumper.exe') $out -ErrorAction Stop
