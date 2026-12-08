// Every change to a live auction runs as one Lua script, so Redis applies it atomically: two bids
// arriving together are ordered, and the second is judged against the price the first set. Time
// comes from Redis itself, so every API node agrees on when a lot closes.
//
// Key layout per auction (the braces keep an auction's keys in one cluster slot):
//   live:{a}          hash  phase, seq, lot fields, rules needed to judge a bid
//   live:{a}:teams    hash  p:<team> purse, s:<team> squad size, o:<team> overseas count,
//                           c:<team> managers (a football coach sits outside the squad)
//   live:{a}:events   stream of everything that happened, for replay
//   live:{a}:req:<id> cached reply to a bid request, so a retried request is answered, not reapplied
//   live:{a}:sealed   hash  team -> "amount:seq", the sealed bids for the open lot
//   live:{a}:proxy    hash  team -> "ceiling:userId", auto-bid ceilings for the open lot
//   live:{a}:runners  hash  userId -> when that auctioneer's screen last checked in
//   live:deadlines    sorted set of auctions by when their open lot closes
//   live:next         sorted set of auctions by when their next player comes up on their own

const clock = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
`;

// Whether a team may take this lot at this amount: the same checks, in the same order, as
// bidBlocker in the shared package, which the room uses to label the bid button. A manager takes
// no player place, so it leaves every place still needed for the minimum squad to pay for, at
// no less than the lowest base price left (the floor). Returns the refusal, or nil.
const limits = `
local function limits(team, amount, coachLot, managers, squadMax, overseasMax, overseasLot,
    squadMin, floor)
  local purse = redis.call('HGET', KEYS[2], 'p:' .. team)
  if not purse then return 'no_team' end
  purse = tonumber(purse)
  local squad = tonumber(redis.call('HGET', KEYS[2], 's:' .. team) or '0')
  local coaches = tonumber(redis.call('HGET', KEYS[2], 'c:' .. team) or '0')
  if coachLot then
    if coaches >= 1 then return 'coach_full' end
  else
    if squad >= squadMax then
      -- A football team with every player place filled can still sign its manager, and only that
      if managers and coaches == 0 then return 'manager_only' end
      return 'squad_full'
    end
    local overseas = tonumber(redis.call('HGET', KEYS[2], 'o:' .. team) or '0')
    if overseasLot and overseas >= overseasMax then return 'overseas_full' end
  end
  if amount > purse then return 'insufficient_purse' end
  local after = (squadMin or 0) - squad - (coachLot and 0 or 1)
  if after > 0 and amount > purse - after * (floor or 0) then return 'purse_reserve' end
  return nil
end
`;

// KEYS: live, teams, request, events, deadlines
// ARGV: franchiseId, amount, auctionId, extendMs, placedBy, playerId (or '' when not given)
export const BID = `${clock}${limits}
local cached = redis.call('GET', KEYS[3])
if cached then return cached end

local s = redis.call('HMGET', KEYS[1], 'phase', 'playerId', 'price', 'leader', 'deadline', 'seq',
  'overseas', 'squadMax', 'overseasMax', 'increments', 'format', 'bidMs', 'coach', 'managers',
  'squadMin', 'floor')
local function reply(body)
  local encoded = cjson.encode(body)
  redis.call('SET', KEYS[3], encoded, 'EX', 120)
  return encoded
end
local function reject(code)
  return reply({ ok = false, code = code, price = tonumber(s[3]), seq = tonumber(s[6]) })
end

if s[1] ~= 'bidding' or s[11] == 'sealed' then return reject('not_open') end
-- Sent for a player who has since gone: never let it land on whoever is up now
if ARGV[6] ~= '' and ARGV[6] ~= s[2] then return reject('moved_on') end
if now >= tonumber(s[5]) then return reject('closed') end
local team = ARGV[1]
local amount = tonumber(ARGV[2])
if s[4] == team then return reject('already_leading') end

local price = tonumber(s[3])
local expected = price
if s[4] ~= '' then
  for _, band in ipairs(cjson.decode(s[10])) do
    if band.upTo == cjson.null or price < band.upTo then
      expected = price + band.step
      break
    end
  end
end
if amount ~= expected then return reject('stale_amount') end

local refused = limits(team, amount, s[13] == '1', s[14] == '1', tonumber(s[8]), tonumber(s[9]),
  s[7] == '1', tonumber(s[15]), tonumber(s[16]))
if refused then return reject(refused) end

local seq = tonumber(s[6]) + 1
-- A room with its own bid clock gives every bid that much time; otherwise the server default
local extend = tonumber(s[12]) or tonumber(ARGV[4])
local deadline = math.max(tonumber(s[5]), now + extend)
redis.call('HSET', KEYS[1], 'price', amount, 'leader', team, 'seq', seq, 'deadline', deadline)
redis.call('ZADD', KEYS[5], deadline, ARGV[3])
redis.call('XADD', KEYS[4], '*', 'type', 'bid', 'seq', seq,
  'player', s[2], 'team', team, 'amount', amount, 'by', ARGV[5], 'at', now)
return reply({ ok = true, seq = seq, price = amount, leader = team, deadline = deadline,
  now = now, playerId = s[2] })
`;

// One hidden bid per team, which it may replace until the clock runs out. The clock does not
// extend; the amount must be at least the base price and within the team's purse and limits.
// KEYS: live, teams, request, events, sealed
// ARGV: franchiseId, amount, placedBy
export const SEAL = `${clock}${limits}
local cached = redis.call('GET', KEYS[3])
if cached then return cached end

local s = redis.call('HMGET', KEYS[1], 'phase', 'playerId', 'base', 'deadline', 'seq', 'overseas',
  'squadMax', 'overseasMax', 'coach', 'managers', 'squadMin', 'floor')
local function reply(body)
  local encoded = cjson.encode(body)
  redis.call('SET', KEYS[3], encoded, 'EX', 120)
  return encoded
end
local function reject(code)
  return reply({ ok = false, code = code, price = tonumber(s[3]), seq = tonumber(s[5]) })
end

if s[1] ~= 'bidding' then return reject('not_open') end
if now >= tonumber(s[4]) then return reject('closed') end
local team = ARGV[1]
local amount = tonumber(ARGV[2])
if amount < tonumber(s[3]) then return reject('below_base') end
local refused = limits(team, amount, s[9] == '1', s[10] == '1', tonumber(s[7]), tonumber(s[8]),
  s[6] == '1', tonumber(s[11]), tonumber(s[12]))
if refused then return reject(refused) end

local seq = tonumber(s[5]) + 1
redis.call('HSET', KEYS[5], team, amount .. ':' .. seq)
local count = redis.call('HLEN', KEYS[5])
redis.call('HSET', KEYS[1], 'seq', seq, 'sealedCount', count)
redis.call('XADD', KEYS[4], '*', 'type', 'seal', 'seq', seq, 'player', s[2], 'team', team,
  'amount', amount, 'by', ARGV[3], 'at', now)
return reply({ ok = true, seq = seq, price = amount, count = count, playerId = s[2], now = now })
`;

// KEYS: live, events, deadlines, sealed, proxy
// ARGV: auctionId, lotJson, playerId, basePrice, overseas (1/0), openMs, coach (1/0)
export const OPEN = `${clock}
local s = redis.call('HMGET', KEYS[1], 'phase', 'seq', 'bidMs')
if s[1] ~= 'idle' then return cjson.encode({ ok = false, phase = s[1] }) end
redis.call('DEL', KEYS[4], KEYS[5])
local seq = tonumber(s[2]) + 1
-- With a room bid clock, a new lot gets five seconds to read the player before the clock applies
local bidMs = tonumber(s[3])
local deadline = now + (bidMs and (bidMs + 5000) or tonumber(ARGV[6]))
redis.call('HSET', KEYS[1], 'phase', 'bidding', 'seq', seq, 'lot', ARGV[2], 'playerId', ARGV[3],
  'base', ARGV[4], 'price', ARGV[4], 'leader', '', 'overseas', ARGV[5], 'coach', ARGV[7] or '0',
  'deadline', deadline, 'remaining', '', 'recovered', '', 'sealedCount', 0)
redis.call('ZADD', KEYS[3], deadline, ARGV[1])
redis.call('XADD', KEYS[2], '*', 'type', 'open', 'seq', seq, 'player', ARGV[3],
  'lot', cjson.decode(ARGV[2]).lot, 'base', ARGV[4], 'overseas', ARGV[5], 'at', now)
return cjson.encode({ ok = true, seq = seq })
`;

// Closes the open lot once its deadline has passed, or at once when forced by the auctioneer.
// Only one caller can win: the lot is gone for everyone after the first close.
// In the sealed format the winner is decided here: the highest sealed bid, and of two equal bids
// the one placed first. A team whose squad filled up meanwhile cannot win.
// KEYS: live, teams, events, deadlines, sealed, proxy
// ARGV: auctionId, force (1/0), outcome ('' | 'unsold')
export const CLOSE = `${clock}
local s = redis.call('HMGET', KEYS[1], 'phase', 'playerId', 'price', 'leader', 'deadline', 'seq',
  'overseas', 'lot', 'format', 'coach')
local open = s[1] == 'bidding' or (s[1] == 'paused' and ARGV[2] == '1')
if not open then return false end
if ARGV[2] ~= '1' and now < tonumber(s[5]) then return false end

if s[9] == 'sealed' then
  local best, bestAmount, bestSeq = '', -1, math.huge
  local sealed = redis.call('HGETALL', KEYS[5])
  for i = 1, #sealed, 2 do
    local amount, at = string.match(sealed[i + 1], '^(%d+):(%d+)$')
    amount, at = tonumber(amount), tonumber(at)
    local purse = tonumber(redis.call('HGET', KEYS[2], 'p:' .. sealed[i]) or '0')
    if amount <= purse and (amount > bestAmount or (amount == bestAmount and at < bestSeq)) then
      best, bestAmount, bestSeq = sealed[i], amount, at
    end
  end
  if best ~= '' then
    s[4] = best
    s[3] = tostring(bestAmount)
  end
end
redis.call('DEL', KEYS[5], KEYS[6])

local seq = tonumber(s[6]) + 1
local lot = cjson.decode(s[8])
local result
if s[4] ~= '' and ARGV[3] ~= 'unsold' then
  local team = s[4]
  local price = tonumber(s[3])
  redis.call('HINCRBY', KEYS[2], 'p:' .. team, -price)
  if s[10] == '1' then
    redis.call('HINCRBY', KEYS[2], 'c:' .. team, 1)
  else
    redis.call('HINCRBY', KEYS[2], 's:' .. team, 1)
    if s[7] == '1' then redis.call('HINCRBY', KEYS[2], 'o:' .. team, 1) end
  end
  result = { type = 'sold', playerId = s[2], name = lot.name, imageUrl = lot.imageUrl,
    franchiseId = team, price = price, seq = seq, overseas = (s[7] == '1'), coach = (s[10] == '1'),
    lot = lot.lot }
else
  result = { type = 'unsold', playerId = s[2], name = lot.name, imageUrl = lot.imageUrl,
    franchiseId = cjson.null, price = cjson.null, seq = seq, overseas = (s[7] == '1'),
    coach = (s[10] == '1'), lot = lot.lot }
end

local encoded = cjson.encode(result)
redis.call('HSET', KEYS[1], 'phase', 'idle', 'seq', seq, 'lot', '', 'playerId', '', 'leader', '',
  'coach', '0', 'deadline', '', 'remaining', '', 'recovered', '', 'lastResult', encoded, 'sealedCount', 0)
-- Sold or unsold, the player leaves the pool still to be auctioned
if redis.call('HEXISTS', KEYS[1], 'remainingLots') == 1 then
  redis.call('HINCRBY', KEYS[1], 'remainingLots', -1)
end
redis.call('ZREM', KEYS[4], ARGV[1])
redis.call('XADD', KEYS[3], '*', 'type', result.type, 'seq', seq, 'player', s[2], 'team', s[4],
  'amount', s[3], 'overseas', s[7], 'coach', s[10] or '0', 'at', now)
return encoded
`;

// Pause freezes the clock with whatever time was left; resume restarts it, never with less than
// a few seconds so nobody is cut off the moment play resumes.
// KEYS: live, events, deadlines
// ARGV: auctionId, action ('pause' | 'resume'), reason for a pause ('host' | 'host-away')
export const PAUSE = `${clock}
local s = redis.call('HMGET', KEYS[1], 'phase', 'deadline', 'remaining', 'seq', 'playerId')
local seq = tonumber(s[4]) + 1
if ARGV[2] == 'pause' then
  if s[1] ~= 'bidding' then return false end
  local remaining = math.max(0, tonumber(s[2]) - now)
  redis.call('HSET', KEYS[1], 'phase', 'paused', 'remaining', remaining, 'deadline', '', 'seq', seq,
    'pausedBy', ARGV[3])
  redis.call('ZREM', KEYS[3], ARGV[1])
else
  if s[1] ~= 'paused' then return false end
  local deadline = now + math.max(5000, tonumber(s[3]))
  redis.call('HSET', KEYS[1], 'phase', 'bidding', 'deadline', deadline, 'remaining', '', 'recovered', '',
    'seq', seq, 'pausedBy', '')
  redis.call('ZADD', KEYS[3], deadline, ARGV[1])
end
redis.call('XADD', KEYS[2], '*', 'type', ARGV[2], 'seq', seq, 'player', s[5], 'at', now)
return seq
`;

// KEYS: live, events, deadlines ; ARGV: auctionId
export const END = `${clock}
local s = redis.call('HMGET', KEYS[1], 'phase', 'seq')
if s[1] ~= 'idle' then return false end
local seq = tonumber(s[2]) + 1
redis.call('HSET', KEYS[1], 'phase', 'ended', 'seq', seq)
redis.call('ZREM', KEYS[3], ARGV[1])
redis.call('XADD', KEYS[2], '*', 'type', 'end', 'seq', seq, 'at', now)
return seq
`;

// Takes back the most recent sale or unsold call, but only while nothing has happened since: the
// result must carry the current sequence number. Purse, squad and overseas counts go back, and the
// lot becomes available to open again.
// KEYS: live, teams, events
export const UNDO = `${clock}
local s = redis.call('HMGET', KEYS[1], 'phase', 'seq', 'lastResult')
if s[1] ~= 'idle' or s[3] == '' then return false end
local r = cjson.decode(s[3])
if tonumber(r.seq) ~= tonumber(s[2]) then return false end
local team = ''
local amount = 0
if r.type == 'sold' then
  team = r.franchiseId
  amount = r.price
  redis.call('HINCRBY', KEYS[2], 'p:' .. team, amount)
  if r.coach then
    redis.call('HINCRBY', KEYS[2], 'c:' .. team, -1)
  else
    redis.call('HINCRBY', KEYS[2], 's:' .. team, -1)
    if r.overseas then redis.call('HINCRBY', KEYS[2], 'o:' .. team, -1) end
  end
end
local seq = tonumber(s[2]) + 1
redis.call('HSET', KEYS[1], 'seq', seq, 'lastResult', '', 'lastLot', math.max(0, tonumber(r.lot) - 1))
if redis.call('HEXISTS', KEYS[1], 'remainingLots') == 1 then
  redis.call('HINCRBY', KEYS[1], 'remainingLots', 1)
end
redis.call('XADD', KEYS[3], '*', 'type', 'undo', 'seq', seq, 'player', r.playerId, 'team', team,
  'amount', amount, 'overseas', r.overseas and '1' or '0', 'coach', r.coach and '1' or '0',
  'at', now)
return s[3]
`;
