$ErrorActionPreference = 'Stop'
$src = Join-Path $env:RUNNER_TEMP 'depotdownloader-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-depotdownloader'
git clone --depth 1 --branch DepotDownloader_3.4.0 https://github.com/SteamRE/DepotDownloader.git $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ((git -C $src rev-parse HEAD) -ne 'c553ef4d60c00a4f5fd16c9fe017f569001589ff') { throw 'Downloader revision mismatch' }
$store = Join-Path $src 'DepotDownloader/AccountSettingsStore.cs'
$code = [IO.File]::ReadAllText($store)
$needle = 'if (IsolatedStorage.FileExists(filename))'
if (!$code.Contains($needle)) { throw 'Account store import anchor missing' }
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
if (!$code.Contains($needle)) { throw 'Account store save anchor missing' }
$code = $code.Replace($needle, 'if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("STEAM_ACCOUNT_CONFIG"))) return;' + "`n            " + $needle)
[IO.File]::WriteAllText($store, $code)
dotnet publish (Join-Path $src 'DepotDownloader/DepotDownloader.csproj') -c Release -r win-x64 --self-contained true -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if (!(Test-Path (Join-Path $out 'DepotDownloader.exe'))) { throw 'Downloader executable missing' }
