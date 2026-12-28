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

app.use((req, _res, next) => {
  console.log(`[REQ] ${req.method} ${req.originalUrl}`);
  next();
});

app.use((req, _res, next) => {
  req.url = req.url.replace(/\/{2,}/g, '/');
  next();
});

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

let sharedData = {};
let sharedHash = '';
try {
  const p = path.join(__dirname, 'shared.json');
  sharedData = JSON.parse(fs.readFileSync(p, 'utf8'));
  sharedHash = 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(sharedData)).digest('hex');
  console.log('[SHARED] OK', sharedHash);
} catch (e) {
  console.error('[SHARED] erro:', e.message);
  sharedData = {};
  sharedHash = 'sha256:empty';
}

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
    coins: 50000, gems: 50000, tokens: 50000, stumbleTokens: 50000,
    shards: 50000, keys: 50, dust: 50000
  };
}

// ✅ CORREÇÃO CRÍTICA: adicionado "id" em cada item do equipped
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
    id: key,
    deviceId: key,
    stumbleId: stumbleId || key,
    country: 'BR',
    name: 'Player' + short,
    level: 4,
    xp: 200,
    trophies: 1000,
    crowns: 10,
    passStars: 75,
    battlePassTier: 1,
    isPremiumPass: true,
    balances: defaultBalances(),
    equipped: defaultEquipped()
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
          deviceId: key,
          stumbleId: stumbleId || key,
          country: 'BR',
          name: memUser.name,
          level: 4,
          xp: 200,
          trophies: 1000,
          crowns: 10,
          passStars: 75,
          battlePassTier: 1,
          isPremiumPass: true,
          balances: defaultBalances(),
          equipped: defaultEquipped()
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

// ✅ CORREÇÃO: Skins/Footsteps/Emotes/Animations batem com o shared.json
function buildUserPayload(u, deviceId, stumbleId) {
  const id = String(u.id || u.deviceId || deviceId);
  const bal = Object.assign(defaultBalances(), u.balances || {});
  const eq = Object.assign(defaultEquipped(), u.equipped || {});
  const lvl = u.level || 4;
  const xp = u.xp || 200;
  const trophies = u.trophies != null ? u.trophies : 1000;
  const crowns = u.crowns != null ? u.crowns : 10;
  const passStars = u.passStars != null ? u.passStars : 75;
  const passTier = u.battlePassTier || 1;
  const isPremium = u.isPremiumPass !== false;
  const name = u.name || ('Player' + id.slice(0, 6));

  return {
    id, Id: id,
    deviceId: deviceId || id, DeviceId: deviceId || id,
    stumbleId: stumbleId || id, StumbleId: stumbleId || id,
    name, Name: name,
    country: u.country || 'BR', Country: u.country || 'BR',
    level: lvl, Level: lvl,
    xp, Xp: xp, XP: xp,
    trophies, Trophies: trophies,
    crowns, Crowns: crowns,
    balances: bal, Balances: bal,
    equipped: eq, Equipped: eq,
    EquippedCosmetics: eq,
    Skins: ['SKIN1', 'SKIN2'],
    Footsteps: [],
    Animations: [],
    Emotes: [],
    PassStars: passStars, BattlePassStars: passStars,
    BattlePassLevel: passTier, BattlePassTier: passTier,
    IsPremiumPass: isPremium, HasPremiumPass: isPremium
  };
}

function loginResponse(u, deviceId, stumbleId) {
  const userObj = buildUserPayload(u, deviceId, stumbleId);
  const id = userObj.Id;
  const ph = makeJwt(id, { deviceId: userObj.DeviceId, stumbleId: userObj.StumbleId, country: userObj.Country });
  const rewardHash = 'sha256:' + crypto.createHash('sha256').update(`reward-${id}`).digest('hex');
  return {
    success: true, Success: true,
    User: userObj,
    user: userObj,
    TermsOfServiceAccepted: true,
    PhotonJwt: ph,
    photonJwt: ph,
    PhotonToken: ph,
    ScopelyId: id,
    FeatureFlags: {},
    EquippedCosmetics: userObj.EquippedCosmetics,
    HelpshiftUserIdentity: null,
    RewardHash: rewardHash,
    SharedHash: sharedHash,
    Balances: userObj.Balances,
    balances: userObj.Balances,
    Id: id,
    id: id,
    DeviceId: userObj.DeviceId,
    StumbleId: userObj.StumbleId,
    Name: userObj.Name,
    Country: userObj.Country
  };
}

app.get('/debug/shared', (_req, res) => res.status(200).json({ sharedHash, sharedData }));

app.get(['/user/config', '/user/config/', '/user/configuration', '/user/configuration/'], (_req, res) => {
  res.status(200).json(sharedData);
});

app.get('/shared/:version/:type', (_req, res) => res.status(200).json(sharedData));
app.get('/shared/*', (_req, res) => res.status
