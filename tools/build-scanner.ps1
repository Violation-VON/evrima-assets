$ErrorActionPreference = 'Stop'
$src = Join-Path $env:RUNNER_TEMP 'scanner-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-scanner'
git init $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src fetch --depth 1 https://github.com/chadlrnsn/aes-dumper-rs.git 1c9017c23fa2717e3c1e8e5193bfa48d02cb3f8b
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src checkout --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ((git -C $src rev-parse HEAD) -ne '1c9017c23fa2717e3c1e8e5193bfa48d02cb3f8b') { throw 'Scanner revision mismatch' }
Push-Location $src
try {
  cargo build --locked --release -p aes-dumper-cli
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $src 'target/release/aes-dumper.exe') $out -ErrorAction Stop
