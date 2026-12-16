local dumped = false

local function mark(status)
    local file = assert(io.open(assert(os.getenv("EVRIMA_MAPPING_STATUS")), "w"))
    file:write(status)
    file:close()
end

local function interesting(name)
    local n = name:lower()
    return n:find("slid") or n:find("slope") or n:find("walkable") or
           n:find("incline") or n:find("steep") or n:find("hill") or
           n:find("floor") or n:find("groundnormal") or n:find("angle")
end

local function dumpMovement()
    local status = assert(os.getenv("EVRIMA_MAPPING_STATUS"))
    local report = assert(io.open(status:gsub("mapping%-status%.txt$", "movement-defaults.tsv"), "w"))
    report:write("kind\tobject\tdeclaring_class\tproperty\tvalue\n")
    local function row(kind, obj, cls, prop, value)
        local fields = {kind, obj, cls, prop, tostring(value)}
        for i, v in ipairs(fields) do fields[i] = tostring(v):gsub("[\t\r\n]", " ") end
        report:write(table.concat(fields, "\t"), "\n")
    end
    local seen = {}
    local function inspect(obj)
        local name = obj:GetFullName()
        if seen[name] then return end
        seen[name] = true
        local cls = obj:GetClass()
        local className = cls:GetFullName()
        row("object", name, className, "", "")
        local propertySeen = {}
        local depth = 0
        while cls and cls:IsValid() and depth < 32 do
            local declaring = cls:GetFullName()
            cls:ForEachProperty(function(p)
                local prop = p:GetFName():ToString()
                if not propertySeen[prop] and interesting(prop) then
                    propertySeen[prop] = true
                    local ok, value = pcall(function() return obj:GetPropertyValue(prop) end)
                    if ok and (type(value) == "number" or type(value) == "boolean" or type(value) == "string") then
                        row("value", name, declaring, prop, value)
                    else
                        row(ok and "non_scalar" or "unreadable", name, declaring, prop, ok and type(value) or value)
                        -- These four settings are structured, not scalar angles.
                        -- Read their reflected member names and values without invoking native code on a CDO.
                        if ok and (prop == "HillSlide" or prop == "CrouchedHillSlide" or prop == "JuvenileHillSlide" or prop == "JuvenileCrouchedHillSlide") then
                            local nestedOk, nestedErr = pcall(function()
                                local struct = p:GetStruct()
                                assert(struct and struct:IsValid(), "No reflected struct")
                                struct:ForEachProperty(function(member)
                                    local field = member:GetFName():ToString()
                                    local fieldOk, fieldValue = pcall(function() return value[field] end)
                                    local scalar = type(fieldValue) == "number" or type(fieldValue) == "boolean" or type(fieldValue) == "string"
                                    row(fieldOk and scalar and "value" or "struct_member", name, declaring, prop .. "." .. field, fieldOk and scalar and fieldValue or (fieldOk and type(fieldValue) or fieldValue))
                                end)
                            end)
                            if not nestedOk then row("struct_error", name, declaring, prop, nestedErr) end
                        end
                    end
                end
            end)
            cls:ForEachFunction(function(f)
                local fname = f:GetFullName()
                if interesting(fname) then row("function", name, declaring, fname, "") end
            end)
            cls = cls:GetSuperStruct()
            depth = depth + 1
        end
    end
    ForEachUObject(function(obj)
        local ok, err = pcall(function()
            local name = obj:GetFullName()
            local lower = name:lower()
            local default = lower:find("default__", 1, true) or lower:find("charmovecomp", 1, true)
            local relevant = lower:find("movementcomponent", 1, true) or lower:find("charmovecomp", 1, true)
                or (lower:find("/core/characters/dinosaurs/", 1, true) and lower:find("default__", 1, true))
            if default and relevant then inspect(obj) end
        end)
        if not ok then row("error", "", "", "", err) end
    end)
    report:close()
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
            dumpMovement()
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
