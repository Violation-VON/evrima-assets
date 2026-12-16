$ErrorActionPreference = 'Stop'
$configuration = Get-Content -Raw (Join-Path $PSScriptRoot 'config.json') | ConvertFrom-Json
$src = Join-Path $env:RUNNER_TEMP 'depotdownloader-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-depotdownloader'
git init $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src fetch --depth 1 https://github.com/SteamRE/DepotDownloader.git $($configuration.downloader_revision)
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src checkout --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$store = Join-Path $src 'DepotDownloader/AccountSettingsStore.cs'
$code = [IO.File]::ReadAllText($store)
$needle = 'if (IsolatedStorage.FileExists(filename))'
$import = @'
        var saved = Environment.GetEnvironmentVariable("STEAM_ACCOUNT_CONFIG");
        if (!string.IsNullOrWhiteSpace(saved))
        {
            using var ms = new MemoryStream(Convert.FromBase64String(saved));
            using var ds = new DeflateStream(ms, CompressionMode.Decompress);
            Instance = Serializer.Deserialize<AccountSettingsStore>(ds);
            Instance.FileName = filename;
            var user = Environment.GetEnvironmentVariable("STEAM_USERNAME");
            if (string.IsNullOrWhiteSpace(user) || !Instance.LoginTokens.ContainsKey(user))
                throw new InvalidOperationException("Saved Steam session does not match configured username.");
            return;
        }
'@
$code = $code.Replace($needle, $import + "`n            " + $needle)
$needle = 'if (!Loaded)'
$code = $code.Replace($needle, 'if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("STEAM_ACCOUNT_CONFIG"))) return;' + "`n            " + $needle)
[IO.File]::WriteAllText($store, $code)
dotnet publish (Join-Path $src 'DepotDownloader/DepotDownloader.csproj') -c Release -r win-x64 --self-contained true -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
