$ErrorActionPreference = 'Stop'
$configuration = Get-Content -Raw (Join-Path $PSScriptRoot '../config.json') | ConvertFrom-Json
$src = Join-Path $env:RUNNER_TEMP 'cue4parse-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-cli'
git init $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src fetch --depth 1 https://github.com/joric/CUE4Parse.CLI.git $($configuration.exporter_revision)
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src checkout --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src submodule update --init --recursive
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
. (Join-Path $PSScriptRoot '../build-models.ps1')
python (Join-Path $PSScriptRoot 'patch.py') $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
dotnet publish (Join-Path $src 'CUE4Parse.CLI/CUE4Parse.CLI.csproj') -c Release -r win-x64 --self-contained false -p:PublishSingleFile=false -p:PublishTrimmed=false -p:EnableCompressionInSingleFile=false -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item (Join-Path $src 'CUE4Parse-Natives/bin/Release/CUE4Parse-Natives.dll') $out -Force
