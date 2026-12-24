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
        local spline = zone.AreaSpline
        assert(spline:IsValid() and spline:IsClosedLoop(),
               "Missing closed native area spline: " .. zone:GetFullName())
        local count = spline:GetNumberOfSplinePoints()
        assert(count >= 3, "Missing native spline control points: " .. zone:GetFullName())
        local points = array()
        -- ESplineCoordinateSpace::World = 1. Preserve the native curve,
        -- including input keys, interpolation modes and world-space tangents.
        for index = 0, count - 1 do
            local key = spline:GetInputKeyValueAtSplinePoint(index)
            local pointType = spline:GetSplinePointType(index)
            assert(type(key) == "number" and type(pointType) == "number" and
                   pointType >= 0 and pointType <= 4 and pointType % 1 == 0,
                   "Invalid native spline point: " .. zone:GetFullName())
            assert(index == 0 or key > points[index].key,
                   "Non-increasing native spline input keys: " .. zone:GetFullName())
            points[#points + 1] = {
                key = key,
                position = vector(spline:GetLocationAtSplinePoint(index, 1)),
                arriveTangent = vector(spline:GetArriveTangentAtSplinePoint(index, 1)),
                leaveTangent = vector(spline:GetLeaveTangentAtSplinePoint(index, 1)),
                type = pointType
            }
        end
        local loopKey = spline:GetInputKeyValueAtDistanceAlongSpline(spline:GetSplineLength())
        assert(type(loopKey) == "number" and loopKey > points[count].key,
               "Invalid native spline loop key: " .. zone:GetFullName())
        return {type = "spline", points = points, loopKey = loopKey}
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

-- Sex eligibility is executable game logic, not a field of FMutationsData.
-- Compare the native getter on an isolated character of each native diet,
-- after satisfying only the mutation registry's explicit unlock requirements.
local function mutationSexEligibility(mode, mutations)
    local base = StaticFindObject("/Script/TheIsle.TICharacterBase")
    local roster = mode.CookedClasses
    local observed = {}
    local tested = {}
    local function available(actor, female)
        actor.CustomizerData.bIsFemale = female
        assert(actor:IsFemale() == female, "Native character sex did not change")
        local entries = actor:GetAllEnabledLifecycleMutations()
        local result = {}
        local count = type(entries) == "table" and #entries or entries:GetArrayNum()
        for index = 1, count do
            local row = entries[index]
            if type(entries) == "table" then row = row:get() end
            local name = row.MutationName:ToString()
            assert(mutations[name], "Unknown available mutation: " .. name)
            result[name] = true
        end
        assert(next(result), "Native mutation availability query returned no entries")
        return result
    end
    for index = 1, roster:GetArrayNum() do
        local entry = roster[index]
        local diet = entry.Diet
        if diet >= 0 and diet <= 2 and not tested[diet] then
            local path = entry.Class:GetObjectID():GetAssetPathName():ToString()
            local class = StaticFindObject(path)
            if class:IsValid() and class:IsChildOf(base) then
                local name = entry.Name:ToString()
                progress("Reading native mutation sex restrictions for " .. name)
                local actor = mode:GetWorld():SpawnActor(class, {X = 0, Y = 0, Z = 100000},
                                                        {Pitch = 0, Yaw = 0, Roll = 0})
                if actor:IsValid() then
                    local required = actor.MutationsRequirementsData.UnlockRequiredMutations
                    local definitions = mode.LifecycleMutations
                    for i = 1, definitions:GetArrayNum() do
                        local mutation = definitions[i]
                        if mutation.bHasRequirement then
                            required[required:GetArrayNum() + 1] = FName(mutation.MutationName:ToString())
                        end
                    end
                    mode:UpdateAllMutationsLists()
                    local male = available(actor, false)
                    local female = available(actor, true)
                    for mutation in pairs(mutations) do
                        local sex
                        if male[mutation] and female[mutation] then sex = "any"
                        elseif male[mutation] then sex = "male"
                        elseif female[mutation] then sex = "female" end
                        if sex then
                            assert(not observed[mutation] or observed[mutation] == sex,
                                   "Native sex restrictions disagree across diets: " .. mutation)
                            observed[mutation] = sex
                        end
                    end
                    tested[diet] = true
                end
            end
        end
    end
    assert(tested[0] and tested[1] and tested[2], "Could not query all native diet categories")
    for name, row in pairs(mutations) do
        assert(observed[name], "Native sex eligibility missing: " .. name)
        row.sex = observed[name]
    end
end

local function exportMutations()
    progress("Reading native lifecycle mutation definitions")
    local definition = StaticFindObject("/Script/TheIsle.MutationsData")
    assert(definition:IsValid(), "Native mutation struct missing")
    local mutations = {}
    local count = 0
    -- The live game mode owns the complete authored mutation registry.
    -- Character CDO arrays are empty; individual pawns can have filtered lists.
    for _, mode in ipairs(FindAllOf("TIGameModeBase") or {}) do
        if placed(mode) then
            local entries = mode.LifecycleMutations
            for index = 1, entries:GetArrayNum() do
                local row = reflectedStruct(entries[index], definition)
                local name = row.MutationName
                assert(type(name) == "string" and name ~= "" and name ~= "None",
                       "Native mutation has no name")
                row.MutationName = nil
                assert(mutations[name] == nil, "Duplicate native mutation name: " .. name)
                mutations[name] = row
                count = count + 1
            end
            mutationSexEligibility(mode, mutations)
        end
    end
    assert(count > 0, "No native lifecycle mutations found")
    progress(string.format("Read %d native lifecycle mutations", count))
    return mutations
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

    progress("Reading native migration manager's spawner registry")
    local zones = {migration = {}, patrol = {}, sanctuaries = {}}
    local counts = {migration = 0, patrol = 0, sanctuaries = 0}
    local managers = FindAllOf("TIMigrationManager") or {}
    local registry
    for _, manager in ipairs(managers) do
        if manager:IsValid() and manager.AllEdibleSpawners:GetArrayNum() > 0 then
            assert(not registry, "Multiple populated native migration registries")
            registry = manager.AllEdibleSpawners
        end
    end
    assert(registry, "Native migration manager has no registered spawners")
    local seen = {}
    local excluded = 0
    local registeredCount = registry:GetArrayNum()
    for index = 1, registeredCount do
        local zone = registry[index]
        assert(zone:IsValid(), "Invalid native registered spawner")
        local label = zone.ZoneDebugLabel:ToString()
        assert(label ~= "" and not seen[label], "Missing or duplicate native zone name: " .. label)
        seen[label] = true
        local speciesMigration = zone.bEligibleForSpeciesMigration
        local playerMigration = zone.bEligibleForPlayerMigration
        local migrationEnabled = zone.bShouldUseMigration
        local sanctuary = zone.bJuvenilesZone or zone.bCarnivoreSanctuary
        assert(type(speciesMigration) == "boolean" and type(playerMigration) == "boolean" and
               type(migrationEnabled) == "boolean" and type(sanctuary) == "boolean",
               "Missing native spawner flags: " .. label)
        local category
        if sanctuary then
            category = "sanctuaries"
        elseif migrationEnabled then
            -- Patrol is the legacy export name for migration-enabled spawners
            -- that cannot independently be selected for either migration type.
            category = (speciesMigration or playerMigration) and "migration" or "patrol"
        else
            -- Ordinary food spawners are not eligible zones even if their
            -- eligibility flags have the default value of true.
            excluded = excluded + 1
        end
        print(string.format("[NativeDataExtractor] Zone %s: %s (enabled=%s species=%s player=%s sanctuary=%s)\n",
            label, category or "excluded food spawner", tostring(migrationEnabled),
            tostring(speciesMigration), tostring(playerMigration), tostring(sanctuary)))
        if category then
            mark("progress: Reading geometry for " .. label)
            zones[category][label] = zoneGeometry(zone)
            counts[category] = counts[category] + 1
        end
    end
    local total = excluded
    for category, count in pairs(counts) do
        assert(count > 0, "No native " .. category .. " geometry found")
        total = total + count
        print(string.format("[NativeDataExtractor] %s: %d zones\n", category, count))
    end
    assert(total == registeredCount, "Zone classification lost registered spawners")
    print(string.format("[NativeDataExtractor] Excluded %d non-migration food spawners\n", excluded))
    local mutations = exportMutations()
    progress("Writing native game data")
    local output = assert(io.open(os.getenv("EVRIMA_GAME_DATA"), "w"))
    local collision = array()
    for _, c in ipairs(FindAllOf("LandscapeHeightfieldCollisionComponent") or {}) do
        if c:IsValid() and c:GetFullName():find("/Gateway/", 1, true) then
            local materials = array()
            local native = c.CookedPhysicalMaterials
            for i = 1, native:GetArrayNum() do
                materials[#materials + 1] = native[i]:GetFullName()
            end
            collision[#collision + 1] = {name = c:GetFullName(), position = vector(c:K2_GetComponentLocation()),
                scale = vector(c:K2_GetComponentScale()), quads = c.CollisionSizeQuads,
                collisionScale = c.CollisionScale, materials = materials}
        end
    end
    output:write(json({characters = characters, zones = zones, mutations = mutations, collision = collision}))
    output:close()
end

RegisterLoadMapPostHook(function()
    if extracted then return end
    extracted = true
    ExecuteInGameThread(function()
        local ok, err = pcall(function()
            loadBlueprints()
            DumpUSMAP(true)
            progress("Mappings completed; exporting game data")
            exportGameData()
        end)
        if ok then
            mark("ok")
            print("[NativeDataExtractor] Native data extraction completed\n")
        else
            mark("error: " .. tostring(err))
            print("[NativeDataExtractor] Native data extraction failed: " .. tostring(err) .. "\n")
        end
    end, EGameThreadMethod.EngineTick)
end)
