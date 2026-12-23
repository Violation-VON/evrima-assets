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
        for i, v in ipairs(fields) do fields[i] = tostring(v):gsub("[\t\r\n]", " ") end
        report:write(table.concat(fields, "\t"), "\n")
    end

    progress("Inspecting physical material and grazing functions")
    local gravelPath = "/Game/TheIsle/MaterialLibrary/PhysicalMaterials/PM_Gravel.PM_Gravel"
    if not StaticFindObject(gravelPath):IsValid() then LoadAsset(gravelPath) end
    local gravel = StaticFindObject(gravelPath)
    assert(gravel:IsValid(), "PM_Gravel not loaded")
    row("gravel", gravel:GetFullName(), tostring(gravel.SurfaceType))
    for _, mat in ipairs(FindAllOf("PhysicalMaterial") or {}) do
        if mat:IsValid() then row("material", mat:GetFullName(), tostring(mat.SurfaceType)) end
    end
    ForEachUObject(function(obj)
        local name = objectName(obj)
        if not name or not name:find("^Function /Script/TheIsle%.") then return end
        local n = name:lower()
        if not (n:find("gastrolith",1,true) or n:find("graz",1,true) or n:find("surfac",1,true)
             or n:find("trace",1,true) or n:find("interact",1,true) or n:find("eat",1,true)) then return end
        local fields = {}
        local ok, err = pcall(function()
            obj:ForEachProperty(function(p)
                fields[#fields+1] = p:GetFName():ToString() .. ":" .. p:GetClass():GetFName():ToString()
            end)
        end)
        row("function", name, table.concat(fields,";"), ok and "" or tostring(err))
    end)

    progress("Reading native landscape collision material inventories")
    local collision = FindAllOf("LandscapeHeightfieldCollisionComponent") or {}
    row("summary", "collision-components", #collision)
    local components, candidates, cellCount = 0, {}, 0
    local fieldsWritten = false
    for _, c in ipairs(collision) do
        local name = objectName(c)
        if name and name:find("/Gateway/",1,true) then
            components = components + 1
            if not fieldsWritten then
                local cls = c:GetClass()
                while cls and cls:IsValid() do
                    cls:ForEachProperty(function(p)
                        local f = p:GetFName():ToString()
                        local kind = p:GetClass():GetFName():ToString()
                        row("collision-field", cls:GetFullName(), f, kind)
                    end)
                    cls = cls:GetSuperStruct()
                end
                fieldsWritten = true
            end
            local materials, err = attempt(function()
                local a = c.CookedPhysicalMaterials
                local result = {}
                local contains = false
                for i = 1, a:GetArrayNum() do
                    local name = objectName(a[i]) or "<invalid>"
                    result[#result+1] = name
                    if name == gravel:GetFullName() then contains = true end
                end
                return {names = result, contains = contains}
            end)
            local p = c:K2_GetComponentLocation()
            local s = c:K2_GetComponentScale()
            local quads, scale = c.CollisionSizeQuads, c.CollisionScale
            row("collision", name, json(vector(p)), json(vector(s)), tostring(quads), tostring(scale),
                materials and table.concat(materials.names,";") or ("ERROR " .. tostring(err)))
            if materials and materials.contains then
                candidates[#candidates+1] = {component=c, position=p, scale=s, quads=quads, collisionScale=scale}
                if type(quads) == "number" then cellCount = cellCount + quads*quads end
            end
        end
    end
    row("summary", "gateway-collision-components", components)
    row("summary", "components-containing-PM_Gravel", #candidates)
    row("summary", "candidate-collision-quads", cellCount)

    progress("Testing native physical surface traces")
    local lib = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
    local color = {R=0,G=0,B=0,A=1}
    local hits = 0
    -- Limited diagnostic traces, not a claimed complete spatial extraction.
    for index = 1, math.min(12,#candidates) do
        local item = candidates[index]
        local c, p, s = item.component, item.position, item.scale
        local size = item.quads * item.collisionScale
        for _, u in ipairs({0.125,0.5,0.875}) do
            for _, v in ipairs({0.125,0.5,0.875}) do
                local x, y = p.X + s.X*size*u, p.Y + s.Y*size*v
                local hit = {}
                local found, err = attempt(function()
                    return lib:LineTraceSingle(c:GetOwner(), {X=x,Y=y,Z=300000}, {X=x,Y=y,Z=-300000},
                        0, true, {}, 0, hit, false, color, color, 0)
                end)
                local material = attempt(function() return objectName(hit.PhysMaterial:Get()) end)
                    or attempt(function() return objectName(hit.PhysMaterial) end)
                local loc = attempt(function() return json(vector(hit.ImpactPoint)) end)
                local other = attempt(function() return objectName(hit.Component:Get()) end)
                if found then hits = hits + 1 end
                row("trace", x, y, tostring(found), material or "", loc or "", other or "", err or "")
            end
        end
    end
    row("summary", "successful-traces", hits)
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
