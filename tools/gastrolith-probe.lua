local extracted = false

local function mark(status)
    local file = io.open(os.getenv("EVRIMA_NATIVE_DATA_STATUS"), "w")
    file:write(status)
    file:close()
end

local function progress(stage)
    mark("progress: " .. stage)
    print("[NativeDataExtractor] " .. stage .. "\n")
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
    print(string.format("[NativeDataExtractor] Processed %d Blueprint assets\n", #paths))
end


-- Export game-owned settings and world-space collision/spline geometry.
local function quote(value)
    return '"' .. value:gsub('[%z\1-\31\\"]', function(c)
        if c == '\\' or c == '"' then return '\\' .. c end
        return string.format('\\u%04x', string.byte(c))
    end) .. '"'
end

local function json(value)
    local kind = type(value)
    if kind == "string" then return quote(value) end
    if kind == "boolean" then return tostring(value) end
    if kind == "number" then
        assert(value == value and math.abs(value) < math.huge, "Non-finite geometry")
        return string.format("%.17g", value)
    end
    assert(kind == "table", "Unsupported JSON value: " .. kind)
    local items = {}
    if getmetatable(value) == nil then
        for key, entry in pairs(value) do
            items[#items + 1] = quote(key) .. ":" .. json(entry)
        end
        table.sort(items)
        return "{" .. table.concat(items, ",") .. "}"
    end
    for _, entry in ipairs(value) do items[#items + 1] = json(entry) end
    return "[" .. table.concat(items, ",") .. "]"
end

local arrayType = {}
local function array() return setmetatable({}, arrayType) end

local function vector(v)
    assert(type(v.X) == "number" and type(v.Y) == "number" and type(v.Z) == "number", "Invalid native vector")
    return setmetatable({v.X, v.Y, v.Z}, arrayType)
end

local function rotation(r)
    assert(type(r.Pitch) == "number" and type(r.Yaw) == "number" and type(r.Roll) == "number", "Invalid native rotator")
    return {pitch = r.Pitch, yaw = r.Yaw, roll = r.Roll}
end

local function placed(actor)
    return actor and actor:IsValid() and
        actor:GetFullName():find("PersistentLevel.", 1, true) ~= nil
end




local function attempt(fn)
    local ok, value = pcall(fn)
    if ok then return value end
    return nil, tostring(value)
end

local function objectName(obj)
    return attempt(function()
        if obj:IsValid() then return obj:GetFullName() end
    end)
end

local function probe()
    local report = assert(io.open(os.getenv("EVRIMA_GAME_DATA"), "w"))
    local function row(kind, ...)
        local fields = {kind, ...}
        for i,v in ipairs(fields) do fields[i] = tostring(v):gsub("[\t\r\n]", " ") end
        report:write(table.concat(fields, "\t"), "\n")
        report:flush()
    end
    local points = {
        {163125,172125,20503.0588,"PM_Grass"},
        {198075,108075,22816.6035,"PM_Gravel"},
        {198525,109575,22809.7491,"PM_Grass"},
        {209325,100875,21081.2132,"PM_Gravel"},
        {219225,105675,20503.0862,"PM_Grass"},
    }
    progress("Checking decoded collision coordinates against live surface queries")
    local lib = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
    local gameplay = StaticFindObject("/Script/Engine.Default__GameplayStatics")
    local mode
    for _, actor in ipairs(FindAllOf("TIGameModeBase") or {}) do
        if placed(actor) then mode=actor break end
    end
    assert(mode, "Missing live game mode")
    local color = {R=0,G=0,B=0,A=1}
    for _, p in ipairs(points) do
        local hit = {}
        local found, err = attempt(function()
            return lib:LineTraceSingle(mode, {X=p[1],Y=p[2],Z=p[3]+100}, {X=p[1],Y=p[2],Z=p[3]-100},
                0,true,{},0,hit,false,color,color,0)
        end)
        local surface, surfaceError = attempt(function() return gameplay:GetSurfaceType(hit) end)
        local material, matError = attempt(function() return objectName(hit.PhysMaterial:Get()) end)
        local comp = attempt(function() return objectName(hit.Component:Get()) end)
        row("surface", p[1],p[2],p[3],p[4],tostring(found),tostring(surface),material or "",comp or "",err or "",surfaceError or "",matError or "")
    end

    progress("Reading native function reflection addresses")
    local functions = {
        "/Script/TheIsle.TIGameplayAbilityGraze:FireTypeTrace",
        "/Script/TheIsle.TIGameplayAbilityGraze:Graze",
        "/Script/TheIsle.TICharacterBase:StartGastrolithHungerDeplet",
        "/Script/TheIsle.TICharacterBase:GetGastrolithStage",
        "/Script/Engine.GameplayStatics:GetSurfaceType",
    }
    local addresses = assert(io.open(os.getenv("EVRIMA_GAME_DATA") .. ".functions", "w"))
    for _, path in ipairs(functions) do
        local f = StaticFindObject(path)
        if f:IsValid() then
            addresses:write(path, "\t", string.format("%X", f:GetAddress()), "\n")
            row("native-function", path, "valid")
        else row("native-function", path, "missing") end
    end
    addresses:close()
    report:close()
end

RegisterLoadMapPostHook(function()
    if extracted then return end
    extracted = true
    ExecuteInGameThread(function()
        local ok, err = pcall(function()
            loadBlueprints()
            progress("Dumping native mappings")
            DumpUSMAP(true)
            probe()
        end)
        if ok then mark("ok")
        else mark("error: " .. tostring(err)) end
    end, EGameThreadMethod.EngineTick)
end)
