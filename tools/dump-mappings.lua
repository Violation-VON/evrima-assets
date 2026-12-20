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
    return paths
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


-- Read native fields, including enum labels, without parsing UI strings or
-- maintaining a second list of mutation names or eligibility rules.
local reflectedValue
local function reflectedStruct(value, definition)
    local result = {}
    definition:ForEachProperty(function(property)
        local name = property:GetFName():ToString()
        result[name] = reflectedValue(value[name], property)
    end)
    return result
end

reflectedValue = function(value, property)
    local kind = property:GetClass():GetFName():ToString()
    if kind == "EnumProperty" then
        return property:GetEnum():GetNameByValue(value):ToString()
    elseif kind == "ArrayProperty" then
        local result = array()
        local inner = property:GetInner()
        for index = 1, value:GetArrayNum() do
            result[index] = reflectedValue(value[index], inner)
        end
        return result
    elseif kind == "StructProperty" then
        return reflectedStruct(value, property:GetStruct())
    elseif kind == "NameProperty" or kind == "TextProperty" or kind == "StrProperty" then
        return value:ToString()
    elseif type(value) == "boolean" or type(value) == "number" or type(value) == "string" then
        return value
    elseif kind == "ObjectProperty" or kind == "ClassProperty" then
        if value:IsValid() then return value:GetFullName() end
        return nil
    end
    error("Unsupported native mutation field " .. property:GetFullName() .. " (" .. kind .. ")")
end

local function exportMutations(blueprints)
    progress("Reading native lifecycle mutation definitions")
    local base = StaticFindObject("/Script/TheIsle.TICharacterBase")
    local definition = StaticFindObject("/Script/TheIsle.MutationsData")
    assert(base:IsValid() and definition:IsValid(), "Native mutation class or struct missing")
    local mutations = {}
    local count = 0
    local function readRows(entries, label)
        local size = entries:GetArrayNum()
        if size == 0 then return end
        progress(string.format("Reading %d mutation definitions from %s", size, label))
        for index = 1, size do
            local row = reflectedStruct(entries[index], definition)
            local name = row.MutationName
            assert(type(name) == "string" and name ~= "" and name ~= "None",
                   "Native mutation has no name")
            row.MutationName = nil
            if mutations[name] then
                assert(json(mutations[name]) == json(row),
                       "Different native definitions for mutation " .. name .. " on " .. label)
            else
                mutations[name] = row
                count = count + 1
            end
        end
    end
    local function describe(class, object)
        while class:IsValid() do
            class:ForEachProperty(function(property)
                local name = property:GetFName():ToString()
                if name:lower():find("mutation", 1, true) then
                    local kind = property:GetClass():GetFName():ToString()
                    local suffix = ""
                    if kind == "ArrayProperty" then
                        local entries = object[name]
                        suffix = " (" .. entries:GetArrayNum() .. " entries)"
                        local inner = property:GetInner()
                        if inner:GetClass():GetFName():ToString() == "StructProperty" then
                            local struct = inner:GetStruct()
                            suffix = suffix .. " " .. struct:GetFullName()
                            if entries:GetArrayNum() > 0 and struct:GetFullName() == definition:GetFullName() then
                                readRows(entries, object:GetFullName() .. "." .. name)
                            end
                        end
                    end
                    print("[AutoMappingsDumper] Native field " .. property:GetFullName() .. " " .. kind .. suffix .. "\n")
                end
            end)
            class = class:GetSuperStruct()
        end
    end
    local function readActor(actor)
        if not actor:IsValid() then return end
        local label = actor:GetFullName()
        readRows(actor.LifecycleMutationsList, label)
    end
    -- Server actor instances initialise their mutation list at runtime.
    local actors = FindAllOf("TICharacterBase") or {}
    print("[AutoMappingsDumper] Found " .. #actors .. " character actors\n")
    for _, actor in ipairs(actors) do
        if placed(actor) then readActor(actor) end
    end
    for _, state in ipairs(FindAllOf("TIGameStateBase") or {}) do
        if placed(state) then describe(state:GetClass(), state) end
    end
    for _, mode in ipairs(FindAllOf("TIGameModeBase") or {}) do
        if placed(mode) then describe(mode:GetClass(), mode) end
    end
    describe(base, base:GetCDO())
    if count == 0 then
        -- Use a native playable class in the isolated extraction server, not a
        -- guessed mutation list. Class refs come directly from the cooked roster.
        for _, mode in ipairs(FindAllOf("TIGameModeBase") or {}) do
            if placed(mode) then
                local roster = mode.CookedClasses
                for index = 1, roster:GetArrayNum() do
                    local entry = roster[index]
                    local chosen
                    entry:GetProperty():GetStruct():ForEachProperty(function(property)
                        local field = property:GetFName():ToString()
                        local kind = property:GetClass():GetFName():ToString()
                        if kind == "ClassProperty" then
                            local class = entry[field]
                            if class:IsValid() and class:IsChildOf(base) then chosen = class end
                        end
                    end)
                    if chosen then
                        progress("Initialising native character " .. chosen:GetFullName())
                        local world = mode:GetWorld()
                        local actor = world:SpawnActor(chosen, {X = 0, Y = 0, Z = 100000}, {Pitch = 0, Yaw = 0, Roll = 0})
                        if actor:IsValid() then
                            readActor(actor)
                            if count > 0 then break end
                        end
                    end
                end
            end
        end
    end
    assert(count > 0, "No native lifecycle mutations found")
    progress(string.format("Read %d native lifecycle mutations", count))
    -- Keep native field names and values visible in runner output for verification.
    for name, row in pairs(mutations) do
        print("[AutoMappingsDumper] Mutation " .. name .. ": " .. json(row) .. "\n")
    end
    return mutations
end

local function exportGameData(blueprints)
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
    local zones = {migration = {}, patrol = {}, sanctuaries = {}}
    local counts = {migration = 0, patrol = 0, sanctuaries = 0}
    local spawners = FindAllOf("TIEdibleSpawner") or {}
    local unknown = {}
    local placedCount = 0
    for _, zone in ipairs(spawners) do
        if placed(zone) then
            placedCount = placedCount + 1
            local label = zone.ZoneDebugLabel:ToString()
            assert(label ~= "", "Edible spawner has no native zone name")
            local speciesMigration = zone.bEligibleForSpeciesMigration
            local playerMigration = zone.bEligibleForPlayerMigration
            local sanctuary = zone.bJuvenilesZone or zone.bCarnivoreSanctuary
            -- Both authored patrol labels were observed in the Gateway actor dump.
            -- Neither depends on which areas are assigned to a migration at runtime.
            local patrol = label:find("EPS_Patrol", 1, true) == 1 or
                           label:find("_AdvancedFoodSpawner", 1, true) ~= nil
            local category
            if sanctuary then
                category = "sanctuaries"
            elseif patrol then
                category = "patrol"
            elseif speciesMigration or playerMigration then
                category = "migration"
            else
                unknown[#unknown + 1] = label
            end
            print(string.format("[AutoMappingsDumper] Zone %s: %s (species=%s player=%s sanctuary=%s)\n",
                label, category or "unclassified", tostring(speciesMigration),
                tostring(playerMigration), tostring(sanctuary)))
            if category then
                assert(zones[category][label] == nil, "Duplicate native zone name: " .. label)
                mark("progress: Reading geometry for " .. label)
                zones[category][label] = zoneGeometry(zone)
                counts[category] = counts[category] + 1
            end
        end
    end
    assert(#unknown == 0, "Unclassified edible spawners: " .. table.concat(unknown, ", "))
    local total = 0
    for category, count in pairs(counts) do
        assert(count > 0, "No native " .. category .. " geometry found")
        total = total + count
        print(string.format("[AutoMappingsDumper] %s: %d zones\n", category, count))
    end
    assert(total == placedCount, "Zone classification lost placed spawners")
    local mutations = exportMutations(blueprints)
    progress("Writing native game data")
    local output = assert(io.open(os.getenv("EVRIMA_GAME_DATA"), "w"))
    output:write(json({characters = characters, zones = zones, mutations = mutations}))
    output:close()
end

RegisterLoadMapPostHook(function()
    if dumped then return end
    dumped = true
    ExecuteInGameThread(function()
        local ok, err = pcall(function()
            local blueprints = loadBlueprints()
            DumpUSMAP(true)
            progress("Mappings completed; exporting game data")
            exportGameData(blueprints)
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
