-- Innkeeper: on a level-up, a death or a good item won on a Need roll it takes a screenshot carrying the event as
-- a data strip.
-- Its screenshots are PNG and the player's own stay JPG: the Innkeeper overlay posts only new PNGs to Discord.
-- WoW cannot send anything to the internet itself, so the screenshot file is how the event leaves the game.
-- Settings are typed in game with /innkeeper and kept account-wide in InnkeeperDB.

local QUALITY_NAMES = { [2] = "Uncommon", [3] = "Rare", [4] = "Epic", [5] = "Legendary" }
local QUALITY_BY_COLOUR = { ["1eff00"] = 2, ["0070dd"] = 3, ["a335ee"] = 4, ["ff8000"] = 5 }
local NOT_GEAR = { INVTYPE_BAG = true, INVTYPE_QUIVER = true, INVTYPE_AMMO = true, INVTYPE_NON_EQUIP_IGNORE = true }
-- What reaches Discord is chosen in the Innkeeper app's settings window, which filters these events: the addon
-- reports every level-up, every death and every item of this quality or better (3 = blue) the player pressed Need on
-- and received.
local MIN_QUALITY = 3
local OLD_SETTINGS = { "minQuality", "gearOnly", "minLevel", "maxLevel", "levels", "deaths", "loot" }
local ENVIRONMENT = { Falling = "a long fall", Drowning = "drowning", Fatigue = "exhaustion in deep water",
  Fire = "fire", Lava = "lava", Slime = "slime" }

local LEVEL_TITLES = { "Ding! %s hit level %d!", "%s is now level %d. The innkeeper pours a round!",
  "Level %d for %s. Stronger every day!", "%s reached level %d. Onwards!" }
local DEATH_TITLES = { "%s has fallen.", "RIP %s.", "Spirit healer, party of one: %s.", "%s took a dirt nap." }
local LOOT_TITLES = { "Shiny! %s looted %s", "%s's bags just got heavier: %s", "Look what %s found: %s" }

local db
local frame = CreateFrame("Frame")
local playedAtLevel, playedAskedAt -- played seconds at this level as WoW last reported them, and GetTime() then
local silencePlayed = false
local formatBefore -- the player's screenshot format, put back once our screenshot is saved

-- ---------- data strip ----------
-- For the one frame of its screenshot, the addon draws the event as a strip of coloured cells along the bottom
-- edge of the screen. The app reads it from the saved PNG and cuts it off (overlay/event-strip.js holds the
-- layout and its tests): 16 calibration cells white and black in turn, then the bytes "IK", columns (2),
-- length (2), the payload and a Fletcher-16 checksum (2), three bits a cell as red, green and blue.

local CELL = 6 -- screen pixels a side
local strip = CreateFrame("Frame") -- no parent, so it shows even with the interface hidden (Alt+Z)
strip:SetFrameStrata("TOOLTIP")
strip:Hide()
local cells = {}

local function bitsOf(bytes)
  local bits = {}
  for _, byte in ipairs(bytes) do
    for k = 7, 0, -1 do bits[#bits + 1] = math.floor(byte / 2 ^ k) % 2 end
  end
  return bits
end

local function drawStrip(payload)
  local width, height = GetPhysicalScreenSize()
  strip:SetScale(768 / height) -- one unit is one screen pixel
  strip:ClearAllPoints()
  strip:SetPoint("BOTTOMLEFT", WorldFrame, "BOTTOMLEFT", 0, 0)
  local cols = math.floor(width / CELL)
  local bytes = { 0x49, 0x4B, math.floor(cols / 256), cols % 256, math.floor(#payload / 256), #payload % 256 }
  local a, b = 0, 0
  for i = 1, #payload do
    local byte = payload:byte(i)
    bytes[#bytes + 1] = byte
    a = (a + byte) % 255
    b = (b + a) % 255
  end
  bytes[#bytes + 1] = b
  bytes[#bytes + 1] = a
  local colours = {}
  for i = 1, 16 do colours[i] = i % 2 == 1 and { 1, 1, 1 } or { 0, 0, 0 } end
  local bits = bitsOf(bytes)
  for i = 1, #bits, 3 do colours[#colours + 1] = { bits[i], bits[i + 1] or 0, bits[i + 2] or 0 } end
  for i, rgb in ipairs(colours) do
    local cell = cells[i]
    if not cell then
      cell = strip:CreateTexture(nil, "OVERLAY")
      cell:SetSize(CELL, CELL)
      cells[i] = cell
    end
    local index = i - 1
    cell:ClearAllPoints()
    cell:SetPoint("BOTTOMLEFT", strip, "BOTTOMLEFT", (index % cols) * CELL, math.floor(index / cols) * CELL)
    cell:SetColorTexture(rgb[1], rgb[2], rgb[3], 1)
    cell:Show()
  end
  for i = #colours + 1, #cells do cells[i]:Hide() end
  strip:SetSize(width, math.ceil(#colours / cols) * CELL)
  strip:Show()
end

local function restoreFormat()
  if formatBefore then
    SetCVar("screenshotFormat", formatBefore)
    formatBefore = nil
  end
end

local function pick(list)
  return list[math.random(#list)]
end

local eventCount = 0

-- extra: the event's own fields, such as killer or item. They travel with the screenshot for the app and for
-- later integrations, and are kept in InnkeeperDB.events.
local function capture(kind, titleText, detailText, extra)
  eventCount = eventCount + 1
  local _, class = UnitClass("player")
  local fields = {
    v = 1, id = time() .. "-" .. eventCount, kind = kind, name = UnitName("player"), realm = GetRealmName(),
    class = class, level = UnitLevel("player"), zone = GetRealZoneText(), sub = GetSubZoneText(),
    title = titleText, detail = detailText,
  }
  for key, value in pairs(extra or {}) do fields[key] = value end
  local lines = {}
  for key, value in pairs(fields) do
    lines[#lines + 1] = key .. "=" .. (tostring(value):gsub("[\r\n]", " "))
  end
  table.insert(db.events, fields)
  -- A short wait lets the level-up glow or the loot show on the picture.
  C_Timer.After(0.6, function()
    drawStrip(table.concat(lines, "\n"))
    formatBefore = formatBefore or GetCVar("screenshotFormat") -- two events close together must not save "png"
    SetCVar("screenshotFormat", "png")
    -- The next frame, so the strip is drawn on it. Called inside a function of our own, as in the first version
    -- that worked in game: passing Screenshot itself to C_Timer saved no screenshot at all.
    C_Timer.After(0.05, function() Screenshot() end)
  end)
  C_Timer.After(3, function()
    strip:Hide()
    restoreFormat() -- in case WoW sent no screenshot event: the player's own screenshots must stay JPG
  end)
end

-- ---------- level-up ----------

local function duration(seconds)
  local h, m = math.floor(seconds / 3600), math.floor(seconds % 3600 / 60)
  if h > 0 then return string.format("%dh %dm", h, m) end
  return string.format("%dm", math.max(m, 1))
end

-- WoW answers RequestTimePlayed in the chat; the request at login is silenced so the chat stays clean.
local function askPlayed()
  silencePlayed = true
  RequestTimePlayed()
  C_Timer.After(2, function() silencePlayed = false end)
end
if ChatFrame_DisplayTimePlayed then
  local original = ChatFrame_DisplayTimePlayed
  ChatFrame_DisplayTimePlayed = function(...)
    if silencePlayed then return end
    return original(...)
  end
end

local function onLevelUp(level)
  local spent = playedAtLevel and (playedAtLevel + GetTime() - playedAskedAt)
  playedAtLevel, playedAskedAt = 0, GetTime()
  local name = UnitName("player")
  local t = pick(LEVEL_TITLES)
  local titleText = t:find("^Level") and t:format(level, name) or t:format(name, level)
  local detailText = "Level " .. (level - 1) .. " to " .. level
  if spent then detailText = detailText .. " in " .. duration(spent) .. " played" end
  -- UnitLevel can still give the old level while PLAYER_LEVEL_UP runs, so the new one is passed on.
  capture("level", titleText, detailText, { level = level, from = level - 1, to = level, played = spent and math.floor(spent) })
end

-- ---------- death ----------

-- This client forbids addons to read the combat log (ADDON_ACTION_FORBIDDEN on COMBAT_LOG_EVENT_UNFILTERED,
-- seen in game 2026-12-06). The cause comes from WoW's own death recap instead: after a death the game posts a
-- "[Death Recap]" link (|Hdeath:<id>|h) in the chat, and C_DeathRecap.GetRecapEvents(id) lists the last hits,
-- the killing blow first. Combat values may be "secret" on this client; anything unreadable gives no cause.

local function readable(value)
  return value ~= nil and not (issecretvalue and issecretvalue(value))
end

-- The id of the newest death recap link in the main chat window, or nil.
local function newestRecapID()
  local chat = ChatFrame1
  if not (chat and chat.GetNumMessages and chat.GetMessageInfo) then return nil end
  for i = chat:GetNumMessages(), math.max(chat:GetNumMessages() - 15, 1), -1 do
    local text = chat:GetMessageInfo(i)
    if readable(text) and type(text) == "string" then
      local id = text:match("|Hdeath:(%d+)|h")
      if id then return tonumber(id) end
    end
  end
end

-- The newest recap WoW holds, found by asking for ids 1, 2, 3 ... until a few in a row have none: the chat link is
-- missing on this client (seen 2026-12-06, maybe because Chattynator replaces the main chat window).
local function newestRecapByProbe()
  if not (C_DeathRecap and C_DeathRecap.HasRecapEvents) then return nil end
  local newest, misses = nil, 0
  for id = 1, 200 do
    local ok, has = pcall(C_DeathRecap.HasRecapEvents, id)
    if ok and readable(has) and has then
      newest, misses = id, 0
    else
      misses = misses + 1
      if misses >= 5 and newest then break end
      if misses >= 20 then break end
    end
  end
  return newest
end

-- The killing blow from the death recap: { killer, ability, amount, environment }, or nil, and a word on how far
-- the recap got ("no link", "no recap function", "refused", "empty", "secret", "read"). The word travels with the
-- death event, so the app's events.jsonl shows which step this client blocks.
local function killingBlow()
  local id = newestRecapID() or newestRecapByProbe()
  if not id then return nil, "no link" end
  if not (C_DeathRecap and C_DeathRecap.GetRecapEvents) then return nil, "no recap function" end
  local ok, events = pcall(C_DeathRecap.GetRecapEvents, id)
  if not ok then return nil, "refused" end
  if type(events) ~= "table" or type(events[1]) ~= "table" then return nil, "empty" end
  local hit = events[1]
  local blow = {}
  if readable(hit.environmentalType) then blow.environment = hit.environmentalType end
  if readable(hit.sourceName) then blow.killer = hit.sourceName end
  if readable(hit.spellName) then blow.ability = hit.spellName end
  if readable(hit.amount) then blow.amount = hit.amount end
  if not (blow.environment or blow.killer) then return nil, "secret" end
  return blow, "read"
end

-- Clues that need no combat data: a fall, running out of breath, and the enemy you were fighting.
local fellAt = 0
local breathEndsAt -- GetTime() when the breath bar runs out, while it shows
local watcher = CreateFrame("Frame")
local lastEnemy -- { name, level, at }: the last enemy targeted while alive; WoW clears the target on death

watcher:SetScript("OnUpdate", function()
  if IsFalling() then fellAt = GetTime() end
  if UnitExists("target") and UnitCanAttack("player", "target") and not UnitIsDeadOrGhost("player") then
    local name, level = UnitName("target"), UnitLevel("target")
    if readable(name) then
      lastEnemy = { name = name, level = (readable(level) and level and level > 0) and level or nil, at = GetTime() }
    end
  end
end)

-- The enemy targeted in the 20 seconds before now, if any.
local function enemyFought()
  if not lastEnemy or GetTime() - lastEnemy.at > 20 then return nil end
  return lastEnemy.name, lastEnemy.level
end

local function causeOfDeath(blow)
  if not blow then return nil end
  if blow.environment then
    local env = tostring(blow.environment)
    return "Done in by " .. (ENVIRONMENT[env] or ENVIRONMENT[env:sub(1, 1):upper() .. env:sub(2):lower()] or env:lower())
  end
  local text = "Killed by " .. blow.killer
  if blow.ability then text = text .. "'s " .. blow.ability end
  if blow.amount then text = text .. " (" .. blow.amount .. " damage)" end
  return text
end

-- The best cause this client lets the addon know, and the fields that go with it.
local function deathStory(enemy, enemyLevel, fell, drowned)
  local blow, recap = killingBlow()
  local fields = blow or {}
  fields.recap = recap
  local cause = causeOfDeath(blow)
  if not cause and drowned then cause, fields.environment = "Done in by drowning", "Drowning" end
  if not cause and fell then cause, fields.environment = "Done in by a long fall", "Falling" end
  if not cause and enemy then
    cause = "Last seen fighting " .. enemy .. (enemyLevel and (" (level " .. enemyLevel .. ")") or "")
    fields.enemy, fields.enemyLevel = enemy, enemyLevel
  end
  return cause or "Cause unknown", fields
end

local function onDeath()
  -- Read at once: the target and the breath bar are gone a moment later.
  local enemy, enemyLevel = enemyFought()
  local fell, drowned = GetTime() - fellAt < 3, breathEndsAt ~= nil and GetTime() >= breathEndsAt - 1
  -- The recap link reaches the chat a moment after PLAYER_DEAD.
  C_Timer.After(1, function()
    local cause, fields = deathStory(enemy, enemyLevel, fell, drowned)
    capture("death", pick(DEATH_TITLES):format(UnitName("player")), cause, fields)
  end)
end

-- ---------- loot ----------

-- The start of each "You receive ..." line, taken from the client's own texts so it works in any language.
local selfPrefixes = {}
for _, template in ipairs({ LOOT_ITEM_SELF, LOOT_ITEM_SELF_MULTIPLE, LOOT_ITEM_PUSHED_SELF, LOOT_ITEM_PUSHED_SELF_MULTIPLE }) do
  local prefix = template and template:match("^(.-)%%s")
  if prefix and prefix ~= "" then table.insert(selfPrefixes, prefix) end
end

local function isOwnLoot(message)
  for _, prefix in ipairs(selfPrefixes) do
    if message:sub(1, #prefix) == prefix then return true end
  end
  return false
end

-- Only items the player pressed Need on are shared. WoW posts "You have selected Need for: [item]" in the loot
-- chat, then "You won: [item]", then "You receive loot: [item]" (seen in the Chattynator history, 2026-12-13).
-- The item id is kept from the first line until the third arrives; a roll that is lost is forgotten after
-- NEED_KEPT_SECONDS.
local NEED_KEPT_SECONDS = 600
local needPrefix = (LOOT_ROLL_NEED_SELF or "You have selected Need for: %s"):match("^(.-)%%s")
local neededAt = {} -- item id -> GetTime() of the Need click

local function rememberNeed(message)
  if not needPrefix or needPrefix == "" or message:sub(1, #needPrefix) ~= needPrefix then return false end
  local itemId = message:match("|Hitem:(%d+)")
  if itemId then neededAt[itemId] = GetTime() end
  return true
end

-- Whether the player pressed Need on this item in the last NEED_KEPT_SECONDS; the item is then forgotten.
local function takeNeed(itemId)
  local at = itemId and neededAt[itemId]
  if not at then return false end
  neededAt[itemId] = nil
  return GetTime() - at <= NEED_KEPT_SECONDS
end

local function qualityOf(link)
  local _, _, quality = GetItemInfo(link)
  if quality then return quality end
  -- This client colours links as |cnIQ3: (quality 3); older clients as |cff0070dd.
  local code = link:match("^|cnIQ(%d):")
  if code then return tonumber(code) end
  local colour = link:match("|cff(%x%x%x%x%x%x)")
  return colour and QUALITY_BY_COLOUR[colour:lower()] or 0
end

local function equipSlot(link)
  local _, _, _, slot = GetItemInfoInstant(link)
  if not slot or slot == "" or NOT_GEAR[slot] then return nil end
  return slot
end

-- Whether the settings share this item.
local function worthSharing(link)
  return qualityOf(link) >= MIN_QUALITY
end

local function onLoot(message, isTest)
  if rememberNeed(message) or not isOwnLoot(message) then return end
  local link = message:match("(|c[^|]+|Hitem:.-|h|r)") -- both colour formats, see qualityOf
  if not link or not worthSharing(link) then return end
  if not isTest and not takeNeed(link:match("|Hitem:(%d+)")) then return end
  local _, _, quality, itemLevel, _, _, subType = GetItemInfo(link)
  quality = quality or qualityOf(link)
  local slot = equipSlot(link)
  local parts = { QUALITY_NAMES[quality] or "" }
  if slot and _G[slot] then table.insert(parts, _G[slot]) end
  if subType and slot and subType ~= _G[slot] and subType ~= "Miscellaneous" then table.insert(parts, subType) end
  local detailText = table.concat(parts, " ")
  if itemLevel and itemLevel > 0 then detailText = detailText .. ", item level " .. itemLevel end
  local name = link:match("|h%[(.-)%]|h") or "?"
  capture("loot", pick(LOOT_TITLES):format(UnitName("player"), "[" .. name .. "]"), detailText, {
    item = name, itemId = link:match("|Hitem:(%d+)"), quality = quality, itemLevel = itemLevel, slot = slot,
    test = isTest and 1 or nil,
  })
end

-- ---------- events ----------

frame:SetScript("OnEvent", function(_, event, arg1, arg2)
  if event == "ADDON_LOADED" and arg1 == "Innkeeper" then
    InnkeeperDB = InnkeeperDB or {}
    db = InnkeeperDB
    for _, key in ipairs(OLD_SETTINGS) do db[key] = nil end -- these choices moved to the app
    db.events = db.events or {}
  elseif event == "PLAYER_LOGIN" then
    C_Timer.After(5, askPlayed)
  elseif event == "TIME_PLAYED_MSG" then
    playedAtLevel, playedAskedAt = arg2, GetTime()
  elseif event == "PLAYER_LEVEL_UP" then
    onLevelUp(arg1)
  elseif event == "PLAYER_DEAD" then
    onDeath()
  elseif event == "MIRROR_TIMER_START" and arg1 == "BREATH" and readable(arg2) then
    breathEndsAt = GetTime() + arg2 / 1000 -- arg2: milliseconds of breath left
  elseif event == "MIRROR_TIMER_STOP" and arg1 == "BREATH" then
    breathEndsAt = nil
  elseif event == "CHAT_MSG_LOOT" then
    onLoot(arg1)
  elseif event == "SCREENSHOT_SUCCEEDED" or event == "SCREENSHOT_FAILED" then
    strip:Hide()
    restoreFormat()
    if event == "SCREENSHOT_FAILED" then print("|cffffd100Innkeeper:|r WoW could not save the screenshot.") end
  end
end)
for _, event in ipairs({ "ADDON_LOADED", "PLAYER_LOGIN", "TIME_PLAYED_MSG", "MIRROR_TIMER_START", "MIRROR_TIMER_STOP",
  "PLAYER_LEVEL_UP", "PLAYER_DEAD", "CHAT_MSG_LOOT", "SCREENSHOT_SUCCEEDED", "SCREENSHOT_FAILED" }) do
  frame:RegisterEvent(event)
end

-- ---------- /innkeeper ----------

-- The link of the first item in the bags the settings would share, or nil.
local function bagItemToShare()
  local numSlots = (C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots
  local itemLink = (C_Container and C_Container.GetContainerItemLink) or GetContainerItemLink
  local itemInfo = C_Container and C_Container.GetContainerItemInfo
  for bag = 0, NUM_BAG_SLOTS or 4 do
    for slot = 1, numSlots(bag) or 0 do
      local link = itemLink and itemLink(bag, slot)
      if not link and itemInfo then
        local info = itemInfo(bag, slot)
        link = info and info.hyperlink
      end
      if link and worthSharing(link) then return link end
    end
  end
end

local function say(text)
  print("|cffffd100Innkeeper:|r " .. text)
end

SLASH_INNKEEPER1 = "/innkeeper"
SlashCmdList.INNKEEPER = function(input)
  local command, rest = (input or ""):lower():match("^%s*(%S*)%s*(.-)%s*$")
  if command == "test" and rest == "level" then
    local level = UnitLevel("player")
    capture("level", "[Test] " .. LEVEL_TITLES[1]:format(UnitName("player"), level),
      "Level " .. (level - 1) .. " to " .. level, { from = level - 1, to = level, test = 1 })
    return
  elseif command == "test" and rest == "death" then
    local enemy, enemyLevel = enemyFought()
    local cause, fields = deathStory(enemy, enemyLevel, GetTime() - fellAt < 3, breathEndsAt ~= nil and GetTime() >= breathEndsAt - 1)
    fields.test = 1
    capture("death", "[Test] " .. DEATH_TITLES[1]:format(UnitName("player")), cause, fields)
    return
  elseif command == "test" and rest == "loot" then
    local link = bagItemToShare()
    if link then
      onLoot(LOOT_ITEM_SELF:format(link), true)
    else
      say("no blue or better item found in your bags.")
    end
    return
  elseif command == "test" then
    capture("test", "Innkeeper test: " .. UnitName("player") .. " says hello!", "The road to Discord is open.")
    return
  end
  say("what reaches Discord is set in the Innkeeper app: settings, Innkeeper Discord.")
  say("/innkeeper test, or /innkeeper test level|death|loot, posts a test.")
end
