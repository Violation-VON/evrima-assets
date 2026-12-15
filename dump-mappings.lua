local dumped = false

local function mark(status)
    local file = assert(io.open(assert(os.getenv("EVRIMA_MAPPING_STATUS")), "w"))
    file:write(status)
    file:close()
end

RegisterLoadMapPostHook(function()
    if dumped then return end
    dumped = true
    print("[AutoMappingsDumper] Map loaded; scheduling mapping dump\n")
    ExecuteInGameThread(function()
        local ok, err = pcall(function()
            print("[AutoMappingsDumper] Starting native USMAP dump\n")
            DumpUSMAP(false)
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
