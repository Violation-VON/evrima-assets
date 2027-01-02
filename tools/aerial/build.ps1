$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../build-exporter.ps1')
python (Join-Path $PSScriptRoot 'patch.py') $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
dotnet publish (Join-Path $src 'CUE4Parse.CLI/CUE4Parse.CLI.csproj') -c Release -r win-x64 --self-contained false -p:PublishSingleFile=false -p:PublishTrimmed=false -p:EnableCompressionInSingleFile=false -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item (Join-Path $src 'CUE4Parse-Natives/bin/Release/CUE4Parse-Natives.dll') $out -Force
