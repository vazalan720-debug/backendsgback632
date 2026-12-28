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

// >>> NOVO: Carrega todos os arquivos JSON modulares <<<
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
  // Carrega o base
  const base = loadJsonFile('shared.json');
  const skins = loadJsonFile('skins.json');
  const missions = loadJsonFile('missions.json');
  const battlepass = loadJsonFile('battlepass.json');
  const events = loadJsonFile('events.json');

  // Combina tudo
  sharedData = {
    ...base,
    ...skins,
    ...missions,
    ...battlepass,
    ...events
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

const ALL_SKINS = (sharedData.Skins_v4 || []).map(s => s.ID);

function defaultBalances() {
  return {
    Coins: 50000, Gems: 50000, Tokens: 50000, StumbleTokens: 50000,
    Shards: 50000, Keys: 50, Dust: 50000, Crowns: 10, Trophies: 1000,
    coins: 50000, gems: 50000, tokens: 50000, stumbleTokens: 50000,
    shards: 50000, keys: 50, dust: 50000
  };
}

function defaultEquipped() {
  return {
    equippedItems: [
      { slot: 'SKIN',      item: { id: 'SKIN1',  flags: [], type: 'SKIN',      modelUrl: '', textureUrl: '' } },
      { slot: 'COLOR',     item: { id: 'COLOR1', flags: [], type: 'COLOR',     modelUrl: '', textureUrl: '' } },
      { slot: 'ANIMATION', item: { id: '',       flags: [], type: 'ANIMATION', modelUrl: '', textureUrl: '' } },
      { slot: 'FOOTSTEPS', item: { id: '',       flags: [], type: 'FOOTSTEPS', modelUrl: '', textureUrl: '' } }
    ],
    hairModelUri: '',
    hairTextureUri: '',
    skinTextureUri: ''
  };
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
  const id = String(u.id || u.deviceId || deviceId);
  const bal = Object.assign(defaultBalances(), u.balances || {});
  const eq = Object.assign(defaultEquipped(), u.equipped || {});
  const name = u.name || ('Player' + id.slice(0, 6));
  return {
    id, Id: id,
    deviceId: deviceId || id, DeviceId: deviceId || id,
    stumbleId: stumbleId || id, StumbleId: stumbleId || id,
    name, Name: name,
    country: u.country || 'BR', Country: u.country || 'BR',
    level: u.level || 4, Level: u.level || 4,
    xp: u.xp || 200, Xp: u.xp || 200, XP: u.xp || 200,
    trophies: u.trophies != null ? u.trophies : 1000,
    Trophies: u.trophies != null ? u.trophies : 1000,
    crowns: u.crowns != null ? u.crowns : 10,
    Crowns: u.crowns != null ? u.crowns : 10,
    balances: bal, Balances: bal,
    equipped: eq, Equipped: eq, EquippedCosmetics: eq,
    Skins: ALL_SKINS,
    Footsteps: [],
    Animations: [],
    Emotes: [],
    PassStars: u.passStars != null ? u.passStars : 75,
    BattlePassStars: u.passStars != null ? u.passStars : 75,
    BattlePassLevel: u.battlePassTier || 1, BattlePassTier: u.battlePassTier || 1,
    IsPremiumPass: u.isPremiumPass !== false, HasPremiumPass: u.isPremiumPass !== false
  };
}

function loginResponse(u, deviceId, stumbleId) {
  const userObj = buildUserPayload(u, deviceId, stumbleId);
  const id = userObj.Id;
  const ph = makeJwt(id, { deviceId: userObj.DeviceId, stumbleId: userObj.StumbleId, country: userObj.Country });
  const rewardHash = 'sha256:' + crypto.createHash('sha256').update(`reward-${id}`).digest('hex');
  return {
    success: true, Success: true, User: userObj, user: userObj,
    TermsOfServiceAccepted: true, PhotonJwt: ph, photonJwt: ph, PhotonToken: ph,
    ScopelyId: id, FeatureFlags: {}, EquippedCosmetics: userObj.EquippedCosmetics,
    HelpshiftUserIdentity: null, RewardHash: rewardHash, SharedHash: sharedHash,
    Balances: userObj.Balances, balances: userObj.Balances,
    Id: id, id: id, DeviceId: userObj.DeviceId, StumbleId: userObj.StumbleId,
    Name: userObj.Name, Country: userObj.Country
  };
}

// >>> NOVO: Endpoint para recarregar os JSONs sem reiniciar o servidor <<<
app.post('/admin/reload', (_req, res) => {
  rebuildSharedData();
  res.status(200).json({ success: true, message: 'Shared data recarregada', hash: sharedHash });
});

app.get('/debug/shared', (_req, res) => res.status(200).json({ sharedHash, sharedData }));
app.get('/debug/login', async (_req, res) => {
  const u = await getUser('debug-device');
  res.status(200).json(loginResponse(u, 'debug-device', null));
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
    success: true,
    Success: true
  });
});

app.get(['/events', '/events/', '/user/events', '/user/events/'], (_req, res) => {
  res.status(200).json({
    events: sharedData.GameEvents || [],
    Events: sharedData.GameEvents || [],
    GameEvents: sharedData.GameEvents || []
  });
});

app.get(['/tournaments', '/tournaments/', '/tournamentx', '/tournamentx/'], (_req, res) => {
  const t = (sharedData.TournamentXConfig && sharedData.TournamentXConfig.Tournaments) || [];
  res.status(200).json({ tournaments: t, Tournaments: t });
});

app.get(['/battlepass', '/battlepass/', '/battlepass/state'], async (req, res) => {
  const deviceId = req.query.deviceId || req.query.id || 'unknown';
  const u = await getUser(deviceId);
  res.status(200).json({
    battlePass: sharedData.BattlePass || {},
    BattlePass: sharedData.BattlePass || {},
    battlePasses: sharedData.BattlePassesV3 || sharedData.BattlePasses || [],
    BattlePasses: sharedData.BattlePassesV3 || sharedData.BattlePasses || [],
    BattlePassesV3: sharedData.BattlePassesV3 || [],
    Stars: u.passStars != null ? u.passStars : 75,
    stars: u.passStars != null ? u.passStars : 75,
    PassStars: u.passStars != null ? u.passStars : 75,
    BattlePassStars: u.passStars != null ? u.passStars : 75,
    Tier: u.battlePassTier || 1,
    tier: u.battlePassTier || 1,
    Level: u.battlePassTier || 1,
    level: u.battlePassTier || 1,
    IsPremium: true,
    IsPremiumPass: true,
    HasPremium: true,
    HasPremiumPass: true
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
app.get(['/round/finish/:round', '/round/finishv2/:round', '/round/finish'], (_req, res) => res.status(200).json({ success: true, Success: true }));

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
