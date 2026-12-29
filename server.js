require('dotenv').config();
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use((req, _res, next) => { console.log(`[REQ] ${req.method} ${req.originalUrl}`); next(); });
app.use((req, _res, next) => { req.url = req.url.replace(/\/{2,}/g, '/'); next(); });
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// ===== LOAD MODULAR JSONs =====
let sharedData = {};
let sharedHash = '';

function loadJsonFile(filename) {
  try {
    const p = path.join(__dirname, filename);
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    console.error(`[${filename}] erro:`, e.message);
    return {};
  }
}

function rebuildSharedData() {
  const base = loadJsonFile('shared.json');
  const skins = loadJsonFile('skins.json');
  const shop = loadJsonFile('shop.json');
  const missions = loadJsonFile('missions.json');
  const battlepass = loadJsonFile('battlepass.json');
  const events = loadJsonFile('events.json');
  const cosmetics = loadJsonFile('cosmetics.json');
  const world = loadJsonFile('world.json');

  // Merge: base primeiro, depois os modulares sobrescrevem
  sharedData = {
    ...base,
    ...skins,
    ...shop,
    ...missions,
    ...battlepass,
    ...events,
    ...cosmetics,
    ...world
  };

  sharedHash = 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(sharedData)).digest('hex');
  console.log('[SHARED] OK', sharedHash);
}

rebuildSharedData();

const MONGODB_URI = process.env.MONGODB_URI ||
  'mongodb://vazalan720_db_user:kzMdx2AKMktgfPtf@ac-wl0iwws-shard-00-00.qkbdpus.mongodb.net:27017,ac-wl0iwws-shard-00-01.qkbdpus.mongodb.net:27017,ac-wl0iwws-shard-00-02.qkbdpus.mongodb.net:27017/?ssl=true&replicaSet=atlas-l6oo58-shard-0&authSource=admin';

let dbReady = false;
mongoose.connect(MONGODB_URI)
  .then(() => { dbReady = true; console.log('[DB] Mongo conectado'); })
  .catch(e => console.warn('[DB] Memória:', e.message));

const UserSchema = new mongoose.Schema({
  deviceId: { type: String, index: true, unique: true },
  stumbleId: String,
  country: { type: String, default: 'BR' },
  name: { type: String, default: 'Player' },
  level: { type: Number, default: 4 },
  xp: { type: Number, default: 200 },
  trophies: { type: Number, default: 1000 },
  crowns: { type: Number, default: 10 },
  passStars: { type: Number, default: 75 },
  battlePassTier: { type: Number, default: 1 },
  isPremiumPass: { type: Boolean, default: true },
  balances: { type: Object, default: {} },
  equipped: { type: Object, default: {} },
  updatedAt: { type: Date, default: Date.now }
}, { collection: 'users' });

const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
const mem = new Map();

function defaultBalances() {
  return {
    Coins: 50000, Gems: 50000, Tokens: 50000, StumbleTokens: 50000,
    Shards: 50000, Keys: 50, Dust: 50000, Crowns: 10, Trophies: 1000,
    Stars: 500, PassTokens: 500,
    coins: 50000, gems: 50000, tokens: 50000, stumbleTokens: 50000,
    shards: 50000, keys: 50, dust: 50000, crowns: 10, trophies: 1000,
    stars: 500, passTokens: 500
  };
}

function defaultEquipped() {
  return {
    equippedItems: [
      { slot: 'SKIN', item: { id: 'SKIN1', flags: [], type: 'SKIN', modelUrl: '', textureUrl: '' } },
      { slot: 'COLOR', item: { id: 'COLOR1', flags: [], type: 'COLOR', modelUrl: '', textureUrl: '' } },
      { slot: 'ANIMATION', item: { id: 'animation1', flags: [], type: 'ANIMATION', modelUrl: '', textureUrl: '' } },
      { slot: 'FOOTSTEPS', item: { id: 'footsteps_smoke', flags: [], type: 'FOOTSTEPS', modelUrl: '', textureUrl: '' } },
      { slot: 'EMOTE0', item: { id: 'emote_happy', flags: [], type: 'EMOTE', modelUrl: '', textureUrl: '' } },
      { slot: 'EMOTE1', item: { id: 'emote_cry', flags: [], type: 'EMOTE', modelUrl: '', textureUrl: '' } },
      { slot: 'EMOTE2', item: { id: 'emote_hi', flags: [], type: 'EMOTE', modelUrl: '', textureUrl: '' } },
      { slot: 'EMOTE3', item: { id: 'emote_gg', flags: [], type: 'EMOTE', modelUrl: '', textureUrl: '' } },
      { slot: 'EMOTE4', item: { id: 'emote_haha', flags: [], type: 'EMOTE', modelUrl: '', textureUrl: '' } }
    ],
    hairModelUri: '',
    hairTextureUri: '',
    skinTextureUri: ''
  };
}

function idsOf(list) {
  return (list || []).map(s => s && (s.ID || s.id || s.SkinID)).filter(Boolean);
}

function allSkinIds() { return idsOf(sharedData.Skins_v4); }
function allEmoteIds() { return idsOf(sharedData.Emotes_v2); }
function allAnimationIds() { return idsOf(sharedData.Animations_v2); }
function allFootstepsIds() { return idsOf(sharedData.Footsteps_v2); }

function numericId(key) {
  const h = crypto.createHash('md5').update(String(key)).digest('hex');
  return (parseInt(h.slice(0, 8), 16) % 2000000000) + 1;
}

function buildBalancesList() {
  const bal = defaultBalances();
  const names = ['coins', 'gems', 'dust', 'shards', 'tokens', 'stumbleTokens', 'keys', 'crowns', 'trophies', 'stars', 'passTokens',
    'COINS', 'GEMS', 'DUST', 'SHARDS', 'TOKENS', 'STUMBLE_TOKENS', 'KEYS', 'CROWNS', 'TROPHIES', 'STARS', 'PASS_TOKENS'];
  const lookup = (n) => {
    if (bal[n] != null) return bal[n];
    const lower = n.toLowerCase();
    for (const k of Object.keys(bal)) if (k.toLowerCase() === lower) return bal[k];
    return 0;
  };
  return names.map(n => ({
    Name: n,
    Amount: lookup(n),
    SecondsPerUnit: 0,
    MaxAmount: 0,
    SecondsSince: 0,
    LastGiven: new Date().toISOString()
  }));
}

function defaultUser(deviceId, stumbleId) {
  const key = deviceId || stumbleId || 'anon';
  const short = key.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || '0d460b';
  return {
    id: key, deviceId: key, stumbleId: stumbleId || key,
    country: 'BR', name: 'Player' + short,
    level: 4, xp: 200, trophies: 1000, crowns: 10,
    passStars: 75, battlePassTier: 1, isPremiumPass: true,
    balances: defaultBalances(), equipped: defaultEquipped()
  };
}

async function getUser(deviceId, stumbleId) {
  const key = deviceId || stumbleId || 'anon';
  if (!mem.has(key)) mem.set(key, defaultUser(key, stumbleId));
  const memUser = mem.get(key);
  if (!dbReady) return memUser;
  try {
    const u = await UserModel.findOneAndUpdate(
      { deviceId: key },
      {
        $setOnInsert: {
          deviceId: key, stumbleId: stumbleId || key, country: 'BR',
          name: memUser.name, level: 4, xp: 200, trophies: 1000, crowns: 10,
          passStars: 75, battlePassTier: 1, isPremiumPass: true,
          balances: defaultBalances(), equipped: defaultEquipped()
        },
        $set: { updatedAt: new Date() }
      },
      { new: true, upsert: true }
    ).lean();
    if (u) {
      u.balances = Object.assign(defaultBalances(), u.balances || {});
      u.equipped = Object.assign(defaultEquipped(), u.equipped || {});
      mem.set(key, u);
      return u;
    }
  } catch (e) { console.warn('[DB] erro:', e.message); }
  return memUser;
}

function makeJwt(id, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { sub: String(id), iat: now, exp: now + 3600, iss: 'sg-backend', ...extra },
    process.env.PHOTON_SECRET || 'sg-night-secret',
    { algorithm: 'HS256' }
  );
}

function buildUserPayload(u, deviceId, stumbleId) {
  const key = String(u.deviceId || u.id || deviceId || 'anon');
  const idNum = numericId(key);
  const bal = Object.assign(defaultBalances(), u.balances || {});
  const eq = Object.assign(defaultEquipped(), u.equipped || {});
  const name = u.name || ('Player' + key.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || '0d460b');
  const xp = u.xp != null ? u.xp : 200;
  const crowns = u.crowns != null ? u.crowns : 10;
  const passStars = u.passStars != null ? u.passStars : 75;
  const bpTier = u.battlePassTier || 1;
  const now = new Date().toISOString();

  const userObj = {
    // ===== schema real do jogo (class User) =====
    Id: idNum,
    id: idNum,
    StumbleId: stumbleId || key,
    DeviceId: deviceId || key,
    ScopelyJWT: '',
    Username: name,
    Name: name,
    name: name,
    Country: u.country || 'BR',
    Region: '',
    Token: '',
    Version: '0.63.2',
    Friends: [],
    Skins: allSkinIds(),
    SkinVariants: ['COLOR1','COLOR2','COLOR3','COLOR4','COLOR5','COLOR6','COLOR7','COLOR8','COLOR9','COLOR10','COLOR11','COLOR12'],
    Rewards: [],
    Balances: buildBalancesList(),
    balances: bal,
    Created: now,
    LastLogin: now,
    SkillRating: u.trophies != null ? u.trophies : 1000,
    Crowns: crowns,
    crowns: crowns,
    HiddenRating: 0,
    Experience: xp,
    xp: xp,
    XP: xp,
    level: u.level || 4,
    Level: u.level || 4,
    NewsVersion: 0,
    AvailableNewsVersion: 0,
    LatestNewsIdBackend: 0,
    Emotes: allEmoteIds(),
    Animations: allAnimationIds(),
    Footsteps: allFootstepsIds(),
    HasBattlePass: true,
    PassTokens: passStars,
    FreePassRewards: [],
    PremiumPassRewards: [],
    KidFriendlyMode: 0,
    Age: 0,
    TermsOfServiceAccepted: true,
    FeaturesEnabled: [],
    BattlePass: {
      PassID: 21,
      PassTokens: passStars,
      HasPurchased: true,
      FreePassRewards: [],
      PremiumPassRewards: [],
      SecondsToEnd: 31536000
    },
    SecondsSinceCreated: 0,
    RewardID: '',
    PhotonJwt: '',
    NativeId: '',
    PlatformType: 0,
    Inventory: [],
    Settings: {
      FriendIsOnlinePush: false,
      InvitedToPartyPush: false,
      PartyInviteToastNotification: true,
      PartyInviteInGameToastNotification: true,
      PhotonServerRegion: ''
    },
    InventoryShards: {},
    // ===== campos legados/compat =====
    deviceId: deviceId || key,
    stumbleId: stumbleId || key,
    country: u.country || 'BR',
    trophies: u.trophies != null ? u.trophies : 1000,
    Trophies: u.trophies != null ? u.trophies : 1000,
    PassStars: passStars,
    BattlePassStars: passStars,
    BattlePassLevel: bpTier,
    BattlePassTier: bpTier,
    IsPremiumPass: u.isPremiumPass !== false,
    HasPremiumPass: u.isPremiumPass !== false,
    IsPremium: true,
    HasPremium: true,
    equipped: eq,
    Equipped: eq,
    EquippedCosmetics: eq,
    equippedCosmetics: eq
  };
  return userObj;
}

function loginResponse(u, deviceId, stumbleId) {
  const userObj = buildUserPayload(u, deviceId, stumbleId);
  const idNum = userObj.Id;
  const ph = makeJwt(String(idNum), { deviceId: userObj.DeviceId, stumbleId: userObj.StumbleId, country: userObj.Country });
  userObj.PhotonJwt = ph;
  const rewardHash = 'sha256:' + crypto.createHash('sha256').update(`reward-${idNum}`).digest('hex');
  return {
    success: true, Success: true,
    User: userObj, user: userObj,
    TermsOfServiceAccepted: true,
    PhotonJwt: ph, photonJwt: ph, PhotonToken: ph,
    ScopelyId: String(idNum),
    FeatureFlags: [], featureFlags: [],
    EquippedCosmetics: userObj.EquippedCosmetics,
    HelpshiftUserIdentity: null,
    RewardHash: rewardHash, SharedHash: sharedHash,
    Balances: userObj.Balances, balances: userObj.balances,
    Id: idNum, id: idNum,
    DeviceId: userObj.DeviceId, StumbleId: userObj.StumbleId,
    Name: userObj.Name, Username: userObj.Username, Country: userObj.Country
  };
}

// ===== ROTAS =====
app.get('/debug/shared', (_req, res) => res.status(200).json({ sharedHash, sharedData }));
app.get('/debug/login', async (_req, res) => {
  const u = await getUser('debug-device');
  res.status(200).json(loginResponse(u, 'debug-device', null));
});

app.post('/admin/reload', (_req, res) => {
  rebuildSharedData();
  res.status(200).json({ success: true, message: 'Shared data recarregada', hash: sharedHash });
});

app.get(['/user/config', '/user/config/', '/user/configuration', '/user/configuration/'], (_req, res) => res.status(200).json(sharedData));
app.get('/shared/:version/:type', (_req, res) => res.status(200).json(sharedData));
app.get('/shared/*', (_req, res) => res.status(200).json(sharedData));

app.post(['/user/login/', '/user/login'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || b.id || 'unknown-device';
  const stumbleId = b.stumbleId || b.StumbleId || null;
  const u = await getUser(deviceId, stumbleId);
  u.country = b.country || b.Country || 'BR';
  res.status(200).json(loginResponse(u, deviceId, stumbleId));
});

app.post(['/user-equipped-cosmetics/update', '/user-equipped-cosmetics/update/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  const incoming = b.EquippedCosmetics || b.equippedCosmetics || b.equipped || b.Equipped || {};
  u.equipped = Object.assign(defaultEquipped(), u.equipped || {}, incoming);
  if (dbReady) { try { await UserModel.updateOne({ deviceId }, { $set: { equipped: u.equipped, updatedAt: new Date() } }); } catch {} }
  const eq = u.equipped;
  const ph = makeJwt(String(u._id || deviceId), { deviceId, country: u.country || 'BR' });
  res.status(200).json({ EquippedCosmetics: eq, equippedCosmetics: eq, equipped: eq, Equipped: eq, PhotonJwt: ph, photonJwt: ph, success: true, Success: true });
});

app.get(['/user/profile', '/user/profile/', '/user/profile/:id'], async (req, res) => {
  const id = req.params.id || req.query.id || req.query.deviceId || 'unknown';
  const u = await getUser(id);
  const userObj = buildUserPayload(u, u.deviceId || id, u.stumbleId);
  res.status(200).json({ User: userObj, user: userObj });
});

app.post(['/user/updateusername', '/user/updateusername/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  u.name = b.name || b.Name || b.username || b.UserName || u.name;
  if (dbReady) { try { await UserModel.updateOne({ deviceId }, { $set: { name: u.name, updatedAt: new Date() } }); } catch {} }
  res.status(200).json({ success: true, Success: true, name: u.name, Name: u.name });
});

const friendsEmpty = { Friends: [], friends: [], PendingInvites: [], pendingInvites: [], RecommendedFriends: [], recommendedFriends: [], FriendsOnline: 0, friendsOnline: 0, OnlineFriends: [], onlineFriends: [], success: true, Success: true };
app.get(['/friends', '/friends/', '/friends/list', '/friends/list/', '/friends/get', '/friends/get/', '/friends/all', '/friends/all/', '/user/friends', '/user/friends/', '/user/friends/list', '/user/friends/list/'], (_req, res) => res.status(200).json(friendsEmpty));
app.get(['/friends/pending', '/friends/pending/', '/friends/invites', '/friends/invites/', '/friends/pending-invites', '/friends/pending-invites/'], (_req, res) => res.status(200).json({ PendingInvites: [], pendingInvites: [], invites: [], success: true, Success: true }));
app.get(['/friends/recommended', '/friends/recommended/', '/friends/suggestions', '/friends/suggestions/'], (_req, res) => res.status(200).json({ RecommendedFriends: [], recommendedFriends: [], suggestions: [], success: true, Success: true }));
app.get(['/friends/online', '/friends/online/'], (_req, res) => res.status(200).json({ OnlineFriends: [], onlineFriends: [], FriendsOnline: 0, success: true }));
app.post(['/friends/add', '/friends/add/', '/friends/invite', '/friends/invite/', '/friends/accept', '/friends/accept/', '/friends/decline', '/friends/decline/', '/friends/remove', '/friends/remove/', '/friends/refresh', '/friends/refresh/'], (_req, res) => res.status(200).json({ success: true, Success: true }));

app.get(['/missions', '/missions/', '/user/missions', '/user/missions/', '/missionx', '/missionx/'], (_req, res) => {
  res.status(200).json({
    MissionsProgressionsUpdated: [],
    MissionsAutoClaimedData: [],
    SegmentedMissions: [],
    MilestonesAutoClaimedData: [],
    missions: sharedData.Missions || [],
    Missions: sharedData.Missions || [],
    success: true, Success: true
  });
});

app.get(['/events', '/events/', '/user/events', '/user/events/'], (_req, res) => {
  res.status(200).json({ events: sharedData.GameEvents || [], Events: sharedData.GameEvents || [], GameEvents: sharedData.GameEvents || [] });
});

app.get(['/tournaments', '/tournaments/', '/tournamentx', '/tournamentx/'], (_req, res) => {
  const t = (sharedData.TournamentXConfig && sharedData.TournamentXConfig.Tournaments) || [];
  res.status(200).json({ tournaments: t, Tournaments: t });
});

app.get(['/battlepass', '/battlepass/', '/battlepass/state'], async (req, res) => {
  const deviceId = req.query.deviceId || req.query.id || 'unknown';
  const u = await getUser(deviceId);
  res.status(200).json({
    battlePass: sharedData.BattlePass || {}, BattlePass: sharedData.BattlePass || {},
    battlePasses: sharedData.BattlePassesV3 || sharedData.BattlePasses || [],
    BattlePasses: sharedData.BattlePassesV3 || sharedData.BattlePasses || [],
    BattlePassesV3: sharedData.BattlePassesV3 || [],
    Stars: u.passStars != null ? u.passStars : 75, stars: u.passStars != null ? u.passStars : 75,
    PassStars: u.passStars != null ? u.passStars : 75, BattlePassStars: u.passStars != null ? u.passStars : 75,
    Tier: u.battlePassTier || 1, tier: u.battlePassTier || 1, Level: u.battlePassTier || 1, level: u.battlePassTier || 1,
    IsPremium: true, IsPremiumPass: true, HasPremium: true, HasPremiumPass: true
  });
});

app.post(['/battlepass/claim', '/battlepass/claim/', '/battlepass/claimv2'], (_req, res) => res.status(200).json({ success: true, Success: true, Claimed: true, claimed: true }));

app.post(['/photon/auth', '/photon/auth/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  const ph = makeJwt(u.deviceId || deviceId, { deviceId: u.deviceId || deviceId, stumbleId: u.stumbleId || deviceId, country: u.country || 'BR' });
  res.status(200).json({ photonJwt: ph, PhotonToken: ph, token: ph, PhotonJwt: ph });
});

app.get('/photon/get', (_req, res) => {
  const ph = makeJwt('anon', { deviceId: 'anon', country: 'BR' });
  res.status(200).json({ photonJwt: ph, PhotonToken: ph, token: ph, PhotonJwt: ph });
});

app.post(['/economy/purchase/:itemId', '/economy/purchaseskinv2/:id', '/economy/purchaserandomskinv4/:minTier', '/economy/skindrop/:category/:count', '/economy/rewardpack/claim/:name', '/economy/luckyspin/:id'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.get(['/economy/rewardpack/give/:name', '/economy/purchases/:id'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.post(['/round/check'], (_req, res) => res.status(200).json({ Valid: true, valid: true, success: true }));
app.get(['/round/finish/:round', '/round/finishv2/:round', '/round/finish', '/round/finish/v3/:round', '/round/finish/v3', '/round/eventfinish/v3/:round', '/round/eventfinish/v3', '/round/customroundfinish/:round', '/round/customroundfinish', '/round/tournament/finish/v2'], (_req, res) => res.status(200).json({ success: true, Success: true, Rewards: [], rewards: [] }));

// ===== INVENTORY / EQUIP =====
app.all(['/user/inventory/selection', '/user/inventory/selection/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || req.query.deviceId || req.query.id || 'unknown-device';
  const u = await getUser(deviceId);
  if (req.method !== 'GET') {
    const itemType = b.itemType || b.ItemType || b.type || b.Type || '';
    const itemId = b.itemId || b.ItemId || b.item || b.Item || b.id || '';
    if (itemType && itemId) {
      u.equippedItems = u.equippedItems || {};
      u.equippedItems[itemType] = itemId;
      if (dbReady) { try { await UserModel.updateOne({ deviceId }, { $set: { equippedItems: u.equippedItems, updatedAt: new Date() } }); } catch {} }
    }
  }
  const eq = u.equipped || defaultEquipped();
  res.status(200).json({ success: true, Success: true, equipped: eq, Equipped: eq, EquippedCosmetics: eq, equippedCosmetics: eq, items: u.equippedItems || {} });
});

// ===== USER EXTRA =====
app.post(['/user/update', '/user/update/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  if (b.name || b.Name || b.Username || b.username) u.name = b.name || b.Name || b.Username || b.username;
  if (dbReady) { try { await UserModel.updateOne({ deviceId }, { $set: { name: u.name, updatedAt: new Date() } }); } catch {} }
  res.status(200).json({ success: true, Success: true, User: buildUserPayload(u, deviceId, u.stumbleId), user: buildUserPayload(u, deviceId, u.stumbleId) });
});
app.post(['/user/age', '/user/age/'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.get(['/user/news', '/user/news/'], (_req, res) => res.status(200).json({ News: [], news: [], LatestNewsId: 0, success: true }));
app.get(['/usersettings', '/usersettings/'], (_req, res) => res.status(200).json({ FriendIsOnlinePush: false, InvitedToPartyPush: false, PartyInviteToastNotification: true, PartyInviteInGameToastNotification: true, PhotonServerRegion: '', success: true }));
app.post(['/usersettings', '/usersettings/', '/usersettings/photonregion', '/usersettings/photonregion/'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.post(['/user/refresheconomy', '/user/refresheconomy/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || 'unknown-device';
  const u = await getUser(deviceId);
  res.status(200).json({ success: true, Success: true, User: buildUserPayload(u, deviceId, u.stumbleId), user: buildUserPayload(u, deviceId, u.stumbleId), Balances: buildBalancesList() });
});
app.get(['/cosmetic-sources-config', '/cosmetic-sources-config/'], (_req, res) => res.status(200).json({ sources: [], Sources: [], success: true }));
app.get(['/me/permissions', '/me/permissions/'], (_req, res) => res.status(200).json({ permissions: [], Permissions: [], success: true }));
app.post(['/user/terms-of-service', '/user/terms-of-service/'], (_req, res) => res.status(200).json({ success: true, Success: true, TermsOfServiceAccepted: true }));
app.post(['/user/check-campaign-was-claimed/:id', '/user/check-campaign-was-claimed'], (_req, res) => res.status(200).json({ claimed: false, Claimed: false, success: true }));
app.get(['/user/claim-signed-content', '/user/claim-signed-content/'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.get(['/user/creator-codes', '/user/creator-codes/', '/user/creator-codes/:code'], (_req, res) => res.status(200).json({ Code: '', code: '', ExpirationDate: null, success: true }));
app.post(['/user/creator-codes', '/user/creator-codes/', '/user/creator-codes/:code'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.post(['/user/deleteaccount', '/user/deleteaccount/'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.post(['/user/linkapple', '/user/linkfacebook', '/user/linkgoogle', '/user/linkscopely', '/user/linksocial', '/user/unlinkapple', '/user/unlinkscopely'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.post(['/social-consoles/native-user-profiles'], (_req, res) => res.status(200).json({ profiles: [], Profiles: [], success: true }));
app.get(['/user/steampricesv2', '/user/steampricesv2/'], (_req, res) => res.status(200).json({ prices: [], Prices: [], success: true }));

// ===== GAME EVENTS / COLLECTION EVENTS =====
app.all(['/game-events/', '/game-events', '/game-events/me/', '/game-events/me', '/game-events/join/', '/game-events/join', '/game-events/me/:id', '/game-events/:id'], async (req, res) => {
  const events = sharedData.GameEvents || [];
  const progressions = sharedData.GameEventProgressions || [];
  const xpTypes = sharedData.GameEventXPTypes || [];
  const lbRewards = sharedData.GameEventsLeaderboardRewards || [];
  if (req.method === 'GET' && /\/me/.test(req.path)) {
    return res.status(200).json({ PlayerEventData: [], playerEventData: [], Events: events, events: events, success: true });
  }
  res.status(200).json({ Events: events, events: events, GameEvents: events, GameEventProgressions: progressions, GameEventXPTypes: xpTypes, GameEventsLeaderboardRewards: lbRewards, success: true });
});
app.all(['/collection-events/', '/collection-events', '/collection-events/me', '/collection-events/me/'], (_req, res) => res.status(200).json({ Events: [], events: [], CollectionEvents: [], success: true }));

// ===== MISSIONS =====
app.post(['/missions/buy', '/missions/buy/'], (_req, res) => res.status(200).json({ success: true, Success: true, MissionsProgressionsUpdated: [], Balances: [] }));
app.all(['/missions/objective/', '/missions/objective', '/missions/objective/:id'], (_req, res) => res.status(200).json({ MissionObjectiveProgression: null, missionObjectiveProgression: null, success: true }));

// ===== TOURNAMENTX =====
function txData() {
  const cfg = sharedData.TournamentXConfig || {};
  return { tournaments: cfg.Tournaments || [], seasons: cfg.Seasons || [], config: cfg };
}
app.get(['/tournamentx/active/v2', '/tournamentx/active/v2/'], (_req, res) => {
  const tx = txData();
  res.status(200).json({
    AreAdditionalTournamentsVersionRestricted: false,
    UserActiveTournaments: tx.tournaments,
    tournaments: tx.tournaments, Tournaments: tx.tournaments,
    active: tx.tournaments, Active: tx.tournaments, success: true
  });
});
app.get(['/tournamentx/seasons', '/tournamentx/seasons/'], (_req, res) => {
  const tx = txData();
  res.status(200).json({ Seasons: tx.seasons, seasons: tx.seasons, TournamentSeasons: tx.seasons, success: true });
});
app.get(['/tournamentx/season/:season/progress', '/tournamentx/season/:season/progress/'], (req, res) => {
  res.status(200).json({ SeasonId: parseInt(req.params.season) || 0, UserId: 0, Xp: 0, ClaimedAwards: [], success: true });
});
app.all(['/tournamentx/:id/join/v2', '/tournamentx/:id/join/v2/', '/tournamentx/:id/join', '/tournamentx/:id/join/'], (req, res) => {
  const tx = txData();
  const t = (tx.tournaments || []).find(x => String(x.Id) === String(req.params.id)) || (tx.tournaments || [])[0] || null;
  res.status(200).json({ success: true, Success: true, tournament: t, Tournament: t, TournamentX: t, JoinedTournament: t });
});
app.all(['/tournamentx/:id/leave', '/tournamentx/:id/leave/'], (_req, res) => res.status(200).json({ success: true, Success: true }));
app.all(['/tournamentx/season/:season/claim/:reward', '/tournamentx/season/:season/claim/:reward/', '/tournamentx/:id'], (_req, res) => {
  const tx = txData();
  res.status(200).json({ tournaments: tx.tournaments, Tournaments: tx.tournaments, seasons: tx.seasons, Seasons: tx.seasons, success: true });
});

// ===== BATTLEPASS EXTRA =====
app.post(['/battlepass/purchase', '/battlepass/purchase/', '/battlepass/purchasetier', '/battlepass/purchasetier/', '/battlepass/purchasev2', '/battlepass/purchasev2/', '/battlepass/purchasetier', '/battlepass/purchasetier/', '/battlepass/purchasetier/v2', '/battlepass/purchasetier/v2/', '/battlepass/purchasetierv2', '/battlepass/purchasetierv2/'], (_req, res) => res.status(200).json({ success: true, Success: true, HasPremiumPass: true, IsPremiumPass: true, Claimed: true, claimed: true }));

// ===== ECONOMY EXTRA =====
app.post(['/economy/purchasedrop/:id/:count', '/economy/purchasedrop/:id', '/economy/purchasegacha/:id/:count', '/economy/purchasegacha/:id', '/economy/purchaseiapv2/', '/economy/purchaseiapv2', '/economy/offers/purchasedV2/:id', '/economy/offers/purchasedV2', '/economy/purchase/endofmatchreward/', '/economy/purchase/endofmatchreward', '/economy/purchaseluckyspinwheel', '/economy/purchaseluckyspinwheel/'], (_req, res) => res.status(200).json({ success: true, Success: true, Rewards: [], rewards: [], User: null }));

app.use((req, res, next) => {
  const u = req.originalUrl.toLowerCase();
  if (u.includes('friend')) return res.status(200).json(friendsEmpty);
  if (u.includes('mission')) return res.status(200).json({ MissionsProgressionsUpdated: [], MissionsAutoClaimedData: [], SegmentedMissions: [], MilestonesAutoClaimedData: [], missions: sharedData.Missions || [], Missions: sharedData.Missions || [] });
  if (u.includes('battlepass') || u.includes('pass')) return res.status(200).json({ BattlePassesV3: sharedData.BattlePassesV3 || [], Stars: 75, Tier: 1, IsPremium: true });
  if (u.includes('event')) return res.status(200).json({ events: sharedData.GameEvents || [], Events: sharedData.GameEvents || [] });
  if (u.includes('tournament')) return res.status(200).json({ tournaments: (sharedData.TournamentXConfig && sharedData.TournamentXConfig.Tournaments) || [], Tournaments: (sharedData.TournamentXConfig && sharedData.TournamentXConfig.Tournaments) || [] });
  next();
});

app.get('/bots', (_req, res) => res.status(200).json({ bots: [] }));
app.get('/health', (_req, res) => res.status(200).json({ ok: true, db: dbReady, shared: sharedHash }));
app.use((err, _req, res, _next) => { console.error('[ERR]', err); res.status(200).json({ success: false, error: err.message }); });
app.use((_req, res) => res.status(200).json({}));

const PORT = process.env.PORT || 8080;
app.listen(PORT, '0.0.0.0', () => console.log(`Backend rodando na porta ${PORT}`));
