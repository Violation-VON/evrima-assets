local dumped = false

local function mark(status)
    local file = io.open(os.getenv("EVRIMA_MAPPING_STATUS"), "w")
    file:write(status)
    file:close()
end

local function loadBlueprints()
    local helpers = StaticFindObject("/Script/AssetRegistry.Default__AssetRegistryHelpers")
    local registry = helpers:GetAssetRegistry()
    local assets = {}
    registry:GetAssetsByClass({
        PackageName = FName("/Script/Engine"),
        AssetName = FName("BlueprintGeneratedClass")
    }, assets, true)
    local paths = {}
    for _, entry in ipairs(assets) do
        local asset = entry:get()
        paths[#paths + 1] = asset.PackageName:ToString() .. "." .. asset.AssetName:ToString()
    end
    table.sort(paths)
    for _, path in ipairs(paths) do
        if not StaticFindObject(path):IsValid() then
            LoadAsset(path)
        end
    end
    print(string.format("[AutoMappingsDumper] Processed %d Blueprint assets\n", #paths))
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
