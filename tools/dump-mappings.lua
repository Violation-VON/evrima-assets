local dumped = false

local function mark(status)
    local file = io.open(os.getenv("EVRIMA_MAPPING_STATUS"), "w")
    file:write(status)
    file:close()
end

local function progress(stage)
    mark("progress: " .. stage)
    print("[AutoMappingsDumper] " .. stage .. "\n")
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
    return {x = v.X, y = v.Y, z = v.Z}
end

local function rotation(r)
    assert(type(r.Pitch) == "number" and type(r.Yaw) == "number" and type(r.Roll) == "number", "Invalid native rotator")
    return {pitch = r.Pitch, yaw = r.Yaw, roll = r.Roll}
end

local function placed(actor)
    return actor and actor:IsValid() and
        actor:GetFullName():find("PersistentLevel.", 1, true) ~= nil
end

local function zoneGeometry(zone)
    -- /Script/TheIsle.EShapes: E_Sphere=0, E_Box=1, E_Custom=2.
    local shape = zone.AreaShape
    if shape == 0 then
        local component = zone.Sphere
        return {type = "sphere", center = vector(component:K2_GetComponentLocation()),
                radius = component:GetScaledSphereRadius()}
    elseif shape == 1 then
        local component = zone.Box
        return {type = "box", center = vector(component:K2_GetComponentLocation()),
                halfExtent = vector(component:GetScaledBoxExtent()),
                rotation = rotation(component:K2_GetComponentRotation())}
    elseif shape == 2 then
        -- These are the game's generated polygon vertices, not a sampled
        -- visual approximation of its editor spline.
        local points = array()
        local nativePoints = zone.SplineShapePointsList
        local count = nativePoints:GetArrayNum()
        for index = 1, count do
            points[#points + 1] = vector(nativePoints[index])
        end
        assert(#points >= 3, "Missing generated polygon: " .. zone:GetFullName())
        return {type = "polygon", points = points}
    end
    error("Unknown EShapes value: " .. tostring(shape))
end

local function exportGameData()
    local characters = {}
    -- The game mode exposes the cooked roster, including disabled species.
    -- EDietType is a native enum; do not infer diets from species names.
    local dietNames = {[0] = "carnivore", [1] = "herbivore", [2] = "omnivore"}
    progress("Reading native character registry")
    local modes = FindAllOf("TIGameModeBase") or {}
    for _, mode in ipairs(modes) do
        if placed(mode) then
            for _, field in ipairs({"CookedClasses", "AvailableClasses"}) do
                -- UE4SS v4.0.0 grows a TArray on out-of-bounds reads.
                -- Never use ipairs on native arrays: snapshot Num and stay in bounds.
                local nativeClasses = mode[field]
                local count = nativeClasses:GetArrayNum()
                progress(string.format("Reading %s (%d entries)", field, count))
                for index = 1, count do
                    local item = nativeClasses[index]
                    local name = item.Name:ToString()
                    local diet = dietNames[item.Diet]
                    -- Only entries belonging to the three character-selection
                    -- categories are part of the published character catalogue.
                    if diet then
                        if characters[name] then
                            assert(characters[name].diet == diet, "Conflicting diet for " .. name)
                        else
                            characters[name] = {name = name, diet = diet}
                        end
                    elseif item.Diet ~= 3 and item.Diet ~= 4 then
                        error("Unknown EDietType for " .. name .. ": " .. tostring(item.Diet))
                    end
                end
            end
        end
    end
    assert(next(characters), "No native cooked character classes found")

    progress("Finding native edible spawners")
    local zones = {migration = array(), patrol = array(), sanctuaries = array()}
    local spawners = FindAllOf("TIEdibleSpawner") or {}
    progress(string.format("Reading migration relationships (%d spawners)", #spawners))
    -- Use both native links: the parent owns AssignedSpawnAreas and a
    -- subordinate area can reference its MasterMigrationZone.
    local parents = {}
    local function link(child, parent)
        local id = child:GetFullName()
        local parentId = parent:GetFullName()
        assert(not parents[id] or parents[id] == parentId, "Conflicting migration parents: " .. id)
        parents[id] = parentId
    end
    for _, zone in ipairs(spawners) do
        if placed(zone) then
            mark("progress: Reading relationships for " .. zone:GetFullName())
            local parent = zone.MasterMigrationZone
            if placed(parent) then link(zone, parent) end
            zone.AssignedSpawnAreas:ForEach(function(element)
                local child = element:get()
                if placed(child) then link(child, zone) end
            end)
        end
    end
    for _, zone in ipairs(spawners) do
        if placed(zone) then
            local id = zone:GetFullName()
            local parentId = parents[id]
            local isPatrol = parentId ~= nil
            local isMigration = zone.bEligibleForSpeciesMigration or zone.bEligibleForPlayerMigration
            local isSanctuary = zone.bJuvenilesZone or zone.bCarnivoreSanctuary
            if isMigration or isPatrol or isSanctuary then
                mark("progress: Reading geometry for " .. id)
                local label = zone.ZoneDebugLabel:ToString()
                local record = {id = id, name = label ~= "" and label or zone:GetName(),
                                geometry = zoneGeometry(zone)}
                if isMigration then
                    zones.migration[#zones.migration + 1] = record
                end
                if isPatrol then
                    zones.patrol[#zones.patrol + 1] = {id = id, name = record.name,
                        geometry = record.geometry, migrationZone = parentId}
                end
                if isSanctuary then
                    zones.sanctuaries[#zones.sanctuaries + 1] = {id = id, name = record.name,
                        geometry = record.geometry, juvenile = zone.bJuvenilesZone,
                        carnivore = zone.bCarnivoreSanctuary}
                end
            end
        end
    end
    assert(#zones.migration > 0, "No native migration geometry found")
    assert(#zones.sanctuaries > 0, "No native sanctuary geometry found")
    for category, records in pairs(zones) do
        table.sort(records, function(a, b) return a.id < b.id end)
        print(string.format("[AutoMappingsDumper] %s: %d zones\n", category, #records))
    end
    progress("Writing native game data")
    local output = assert(io.open(os.getenv("EVRIMA_GAME_DATA"), "w"))
    output:write(json({characters = characters, zones = zones}))
    output:close()
end

RegisterLoadMapPostHook(function()
    if dumped then return end
    dumped = true
    ExecuteInGameThread(function()
        local ok, err = pcall(function()
            loadBlueprints()
            DumpUSMAP(true)
            progress("Mappings completed; exporting game data")
            exportGameData()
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
