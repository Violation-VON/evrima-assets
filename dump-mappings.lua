local dumped = false

local function mark(status)
    local file = assert(io.open(assert(os.getenv("EVRIMA_MAPPING_STATUS")), "w"))
    file:write(status)
    file:close()
end

local function loadBlueprints()
    local helpers = StaticFindObject("/Script/AssetRegistry.Default__AssetRegistryHelpers")
    assert(helpers:IsValid(), "AssetRegistryHelpers is unavailable")
    local registry = helpers:GetAssetRegistry()
    assert(registry:IsValid(), "Asset registry is unavailable")
    local assets = {}
    local success = registry:GetAssetsByClass({
        PackageName = FName("/Script/Engine"),
        AssetName = FName("BlueprintGeneratedClass")
    }, assets, true)
    assert(success and #assets > 0, "Blueprint asset enumeration failed")
    local paths = {}
    for _, entry in ipairs(assets) do
        local asset = entry:get()
        paths[#paths + 1] = asset.PackageName:ToString() .. "." .. asset.AssetName:ToString()
    end
    table.sort(paths)
    for _, path in ipairs(paths) do
        if not StaticFindObject(path):IsValid() then
            local _, found, loaded = LoadAsset(path)
            assert(found and loaded, "Failed to load " .. path)
        end
    end
    print(string.format("[AutoMappingsDumper] Loaded or verified %d Blueprint assets\n", #paths))
end

RegisterLoadMapPostHook(function()
    if dumped then return end
    dumped = true
    ExecuteInGameThread(function()
        local ok, err = pcall(function()
            loadBlueprints()
            DumpUSMAP(true)
        end)
        if ok then
            mark("ok")
            print("[AutoMappingsDumper] Mapping dump returned\n")
        else
            mark("error: " .. tostring(err))
            print("[AutoMappingsDumper] Mapping dump failed: " .. tostring(err) .. "\n")
        end
    end, EGameThreadMethod.EngineTick)
end)
