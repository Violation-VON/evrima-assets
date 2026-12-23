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


-- Discovery only: name matches locate evidence; they do not define exported locations.
local function relevant(name)
    local n = name:lower()
    for _, term in ipairs({"gastrolith", "gastro", "forage", "foraging", "grazing", "graze", "gravel"}) do
        if n:find(term, 1, true) then return true end
    end
    return false
end

local function call(fn)
    local ok, result = pcall(fn)
    if ok then return result end
end

local function objectName(obj)
    return call(function()
        if obj:IsValid() then return obj:GetFullName() end
    end)
end

local function describe(value)
    local t = type(value)
    if t == "string" or t == "boolean" or t == "number" then return tostring(value) end
    return objectName(value)
        or call(function() return value:ToString() end)
        or call(function() return "array count=" .. tostring(value:GetArrayNum()) end)
        or call(function() return json(vector(value)) end)
end

local function probe()
    local report = assert(io.open(os.getenv("EVRIMA_GAME_DATA"), "w"))
    local counts, classes, meshes = {}, {}, {}
    local function row(kind, ...)
        local fields = {kind, ...}
        for i, v in ipairs(fields) do fields[i] = tostring(v):gsub("[\t\r\n]", " ") end
        report:write(table.concat(fields, "\t"), "\n")
        counts[kind] = (counts[kind] or 0) + 1
    end
    local function inspect(obj, name)
        local cls = obj:GetClass()
        local seen = {}
        while cls and cls:IsValid() do
            local declaring = cls:GetFullName()
            cls:ForEachProperty(function(p)
                local field = p:GetFName():ToString()
                if not seen[field] then
                    seen[field] = true
                    if relevant(field) or relevant(name) then
                        local value = call(function() return describe(obj[field]) end)
                        row("property", name, declaring, field, p:GetClass():GetFName():ToString(), value or "")
                    end
                end
            end)
            cls = cls:GetSuperStruct()
        end
    end

    progress("Reading native actor and object census")
    local actors = FindAllOf("Actor") or {}
    for _, actor in ipairs(actors) do
        local name = objectName(actor)
        if name and not name:find("Default__", 1, true) then
            local class = actor:GetClass():GetFullName()
            classes[class] = (classes[class] or 0) + 1
            if relevant(name) or relevant(class) then
                local loc = call(function() return json(vector(actor:K2_GetActorLocation())) end)
                row("actor", name, class, loc or "")
                inspect(actor, name)
            end
        end
    end
    for class, count in pairs(classes) do row("actor-class", class, count) end
    row("summary", "actors", #actors)
    for _, world in ipairs(FindAllOf("World") or {}) do
        local name = objectName(world)
        if name then
            row("world", name, call(function() return world:GetLevelCount() end) or "")
            for _, field in ipairs({"PersistentLevel", "WorldPartition", "StreamingLevels", "Levels"}) do
                row("world-field", name, field, call(function() return describe(world[field]) end) or "")
            end
        end
    end
    for _, level in ipairs(FindAllOf("Level") or {}) do
        local name = objectName(level)
        if name then row("level", name) end
    end

    progress("Inspecting reflected native types and loaded gastrolith related objects")
    ForEachUObject(function(obj)
        local name = objectName(obj)
        if not name then return end
        if name:find("^Class /Script/TheIsle%.") or name:find("^ScriptStruct /Script/TheIsle%.") or
            name:find("^BlueprintGeneratedClass ") then
            call(function()
                obj:ForEachProperty(function(p)
                    local member = p:GetFName():ToString()
                    if relevant(member) or relevant(name) then
                        row("native-field", name, member, p:GetClass():GetFName():ToString())
                    end
                end)
            end)
        end
        if relevant(name) then
            row("object", name)
            if name:find("^Function ") then return end
            if name:find("PersistentLevel.", 1, true) then
                local loc = call(function() return json(vector(obj:K2_GetComponentLocation())) end)
                if loc then row("component", name, loc) end
            end
        end
    end)

    progress("Inspecting foliage and static mesh references")
    local components = FindAllOf("StaticMeshComponent") or {}
    for _, component in ipairs(components) do
        local name = objectName(component)
        if name and not name:find("Default__", 1, true) then
            local mesh = objectName(component.StaticMesh)
            if mesh then
                meshes[mesh] = (meshes[mesh] or 0) + 1
                if relevant(mesh) or relevant(name) then
                    local loc = call(function() return json(vector(component:K2_GetComponentLocation())) end)
                    local count = call(function() return component:GetInstanceCount() end)
                    row("mesh-component", name, mesh, loc or "", count or "")
                    if type(count) == "number" and count > 0 then
                        for i = 0, count - 1 do
                            local result = {}
                            local success = call(function() return component:GetInstanceTransform(i, result, true) end)
                            if success then
                                local transform = call(function() return json(vector(result.Translation)) end)
                                if transform then row("mesh-instance", name, i, transform) end
                            end
                        end
                    end
                end
            end
        end
    end
    for mesh, count in pairs(meshes) do row("mesh-reference", mesh, count) end
    row("summary", "mesh-components", #components)

    progress("Inspecting asset registry")
    local helpers = StaticFindObject("/Script/AssetRegistry.Default__AssetRegistryHelpers")
    local registry = helpers:GetAssetRegistry()
    local assets = {}
    local success = call(function() return registry:GetAllAssets(assets, true) end)
    row("summary", "asset-registry", tostring(success), #assets)
    for _, entry in ipairs(assets) do
        local asset = entry:get()
        local path = asset.PackageName:ToString() .. "." .. asset.AssetName:ToString()
        if relevant(path) then row("asset", path) end
    end
    for kind, count in pairs(counts) do print(string.format("[GastrolithProbe] %s: %d\n", kind, count)) end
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
