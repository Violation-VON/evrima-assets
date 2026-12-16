local dumped = false

local function mark(status)
    local file = assert(io.open(assert(os.getenv("EVRIMA_MAPPING_STATUS")), "w"))
    file:write(status)
    file:close()
end

local function dumpWater()
    local status = assert(os.getenv("EVRIMA_MAPPING_STATUS"))
    local report = assert(io.open(status:gsub("mapping%-status%.txt$", "water-levels.tsv"), "w"))
    report:write("kind\tobject\tclass\tproperty\tvalue\n")
    local function row(kind, obj, cls, prop, value)
        local fields = {kind, obj, cls, prop, tostring(value)}
        for i,v in ipairs(fields) do fields[i] = tostring(v):gsub("[\t\r\n]", " ") end
        report:write(table.concat(fields,"\t"),"\n")
    end
    local function water(name)
        local n = name:lower()
        return n:find("ocean",1,true) or n:find("aquaticsurface",1,true) or
               n:find("waterbody",1,true) or n:find("sealevel",1,true) or
               n:find("watersurface",1,true) or n:find("lake",1,true) or
               n:find("river",1,true) or n:find("waterplane",1,true)
    end
    local function propRelevant(name)
        local n = name:lower()
        return n:find("height",1,true) or n:find("level",1,true) or
               n:find("water",1,true) or n:find("ocean",1,true) or
               n:find("offset",1,true) or n:find("location",1,true) or
               n:find("scale",1,true) or n:find("bounds",1,true)
    end
    local function scalar(v)
        return type(v)=="number" or type(v)=="boolean" or type(v)=="string"
    end
    local function vector(v)
        return string.format("%.9f,%.9f,%.9f",v.X,v.Y,v.Z)
    end
    local count=0
    ForEachUObject(function(obj)
        local ok, err=pcall(function()
            local name=obj:GetFullName()
            local lower=name:lower()
            -- Inspect live level instances only, not package or blueprint defaults.
            if not lower:find("persistentlevel",1,true) or not water(name) then return end
            if lower:find("default__",1,true) then return end
            local cls=obj:GetClass()
            local className=cls:GetFullName()
            count=count+1
            row("object",name,className,"","")
            local actorOk,actorLoc=pcall(function() return vector(obj:K2_GetActorLocation()) end)
            if actorOk then row("world_location",name,className,"K2_GetActorLocation",actorLoc) end
            local compOk,compLoc=pcall(function() return vector(obj:K2_GetComponentLocation()) end)
            if compOk then row("world_location",name,className,"K2_GetComponentLocation",compLoc) end
            local scaleOk,scale=pcall(function() return vector(obj:K2_GetComponentScale()) end)
            if scaleOk then row("world_scale",name,className,"K2_GetComponentScale",scale) end
            local actorScaleOk,actorScale=pcall(function() return vector(obj:GetActorScale3D()) end)
            if actorScaleOk then row("world_scale",name,className,"GetActorScale3D",actorScale) end
            local seen={}
            local depth=0
            while cls and cls:IsValid() and depth<32 do
                local declaring=cls:GetFullName()
                cls:ForEachProperty(function(p)
                    local prop=p:GetFName():ToString()
                    if not seen[prop] and propRelevant(prop) then
                        seen[prop]=true
                        local good,v=pcall(function() return obj:GetPropertyValue(prop) end)
                        if good and scalar(v) then
                            row("value",name,declaring,prop,v)
                        elseif good then
                            local xyz,coords=pcall(function() return vector(v) end)
                            if xyz then row("vector",name,declaring,prop,coords) end
                        end
                    end
                end)
                cls=cls:GetSuperStruct()
                depth=depth+1
            end
        end)
        if not ok then row("error","","","",err) end
    end)
    row("summary","","","water_objects",count)
    report:close()
    print(string.format("[WaterLevelProbe] inspected %d live water-related objects\n",count))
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
            dumpWater()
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
