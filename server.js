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
  console.log(`[REQ] ${req.method} ${req.originalUrl} body=${JSON.stringify(req.body || {})}`);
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

// ---------- Carrega shared.json ----------
let sharedData = {};
let sharedHash = '';
try {
  const sharedPath = path.join(__dirname, 'shared.json');
  sharedData = JSON.parse(fs.readFileSync(sharedPath, 'utf8'));
  sharedHash = 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(sharedData)).digest('hex');
  console.log('[SHARED] shared.json carregado, hash =', sharedHash);
} catch (e) {
  console.warn('[SHARED] shared.json não encontrado, usando fallback vazio:', e.message);
  sharedData = { Skins: [], Emotes: [], BattlePassesV3: [], Events: [], Missions: [] };
  sharedHash = 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(sharedData)).digest('hex');
}

const MONGODB_URI = process.env.MONGODB_URI ||
  'mongodb://vazalan720_db_user:kzMdx2AKMktgfPtf@ac-wl0iwws-shard-00-00.qkbdpus.mongodb.net:27017,ac-wl0iwws-shard-00-01.qkbdpus.mongodb.net:27017,ac-wl0iwws-shard-00-02.qkbdpus.mongodb.net:27017/?ssl=true&replicaSet=atlas-l6oo58-shard-0&authSource=admin';

let dbReady = false;
mongoose.connect(MONGODB_URI)
  .then(() => { dbReady = true; console.log('[DB] Mongo conectado'); })
  .catch(e => console.warn('[DB] Usando memória:', e.message));

const UserSchema = new mongoose.Schema({
  deviceId: { type: String, index: true, unique: true },
  stumbleId: String,
  country: { type: String, default: 'BR' },
  balances: { type: Object, default: { coins: 999999, gems: 999999, tokens: 999999 } },
  equipped: { type: Object, default: {} },
  updatedAt: { type: Date, default: Date.now }
}, { collection: 'users' });

const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
const mem = new Map();

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function defaultUser(deviceId, stumbleId) {
  const key = deviceId || stumbleId || 'anon';
  return {
    _id: key,
    deviceId: key,
    stumbleId: stumbleId || key,
    country: 'BR',
    balances: { coins: 999999, gems: 999999, tokens: 999999 },
    equipped: {}
  };
}

async function getUser(deviceId, stumbleId) {
  const key = deviceId || stumbleId || 'anon';
  if (!mem.has(key)) mem.set(key, defaultUser(key, stumbleId));
  const memUser = mem.get(key);
  if (!dbReady) return memUser;

  try {
    const user = await UserModel.findOneAndUpdate(
      { deviceId: key },
      {
        $setOnInsert: {
          deviceId: key,
          stumbleId: stumbleId || key,
          country: 'BR',
          balances: memUser.balances,
          equipped: memUser.equipped
        },
        $set: { updatedAt: new Date() }
      },
      { new: true, upsert: true }
    ).lean();
    if (user) { mem.set(key, user); return user; }
  } catch (e) {
    console.warn('[DB] getUser erro, usando memória:', e.message);
  }
  return memUser;
}

function makeJwt(id, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { sub: String(id), iat: now, exp: now + 3600, iss: 'sg-backend', ...extra },
    process.env.PHOTON_SECRET || process.env.JWT_SECRET || 'sg-night-secret',
    { algorithm: 'HS256' }
  );
}

function loginResponse(u, deviceId, stumbleId) {
  const id = String(u._id || u.deviceId || deviceId);
  const ph = makeJwt(id, { deviceId: deviceId || id, stumbleId: stumbleId || id, country: u.country || 'BR' });
  const bal = u.balances || { coins: 999999, gems: 999999, tokens: 999999 };
  const rewardHash = 'sha256:' + sha256(`reward-${id}`);

  const userObj = {
    id, Id: id,
    deviceId: deviceId || id, DeviceId: deviceId || id,
    stumbleId: stumbleId || id, StumbleId: stumbleId || id,
    name: u.name || 'Player', Name: u.name || 'Player',
    country: u.country || 'BR', Country: u.country || 'BR',
    balances: bal, Balances: bal
  };

  return {
    success: true, Success: true,
    id, Id: id,
    deviceId: deviceId || id, DeviceId: deviceId || id,
    stumbleId: stumbleId || id, StumbleId: stumbleId || id,
    name: u.name || 'Player', Name: u.name || 'Player',
    country: u.country || 'BR', Country: u.country || 'BR',
    balances: bal, Balances: bal,
    user: userObj, User: userObj,
    RewardHash: rewardHash,
    SharedHash: sharedHash,
    photonJwt: ph, PhotonToken: ph, token: ph, Token: ph, SessionToken: ph
  };
}

// ---------- ENDPOINTS ----------

app.post(['/user/login/', '/user/login'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || b.id || 'unknown-device';
  const stumbleId = b.stumbleId || b.StumbleId || null;
  const country = b.country || b.Country || 'BR';
  const u = await getUser(deviceId, stumbleId);
  u.country = country;
  res.status(200).json(loginResponse(u, deviceId, stumbleId));
});

app.post(['/user-equipped-cosmetics/update', '/user-equipped-cosmetics/update/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  u.equipped = b.equipped || b.Equipped || {};
  res.status(200).json({ success: true, Success: true, equipped: u.equipped, Equipped: u.equipped });
});

app.get(['/user/config', '/user/config/', '/user/configuration', '/user/configuration/'], (_req, res) => {
  res.status(200).json({
    success: true, Success: true,
    flags: { enableUpdateCheck: false, enableConsentFlow: false, enableAddressables: false, enableDownloader: false },
    configuration: {}
  });
});

// Shared data completo
app.get('/shared/:version/:type', (req, res) => {
  const { version, type } = req.params;

  // Se pedir um tipo específico, devolve só a chave correspondente
  const map = {
    skins: 'Skins',
    skin: 'Skins',
    emotes: 'Emotes',
    emote: 'Emotes',
    battlepass: 'BattlePassesV3',
    battlepasses: 'BattlePassesV3',
    events: 'Events',
    event: 'Events',
    missions: 'Missions',
    mission: 'Missions'
  };

  const key = map[type.toLowerCase()];
  if (key && sharedData[key]) {
    return res.status(200).json(sharedData[key]);
  }

  res.status(200).json(sharedData);
});

app.get('/shared/*', (_req, res) => res.status(200).json(sharedData));

// Eventos
app.get(['/events', '/events/', '/user/events', '/user/events/'], (_req, res) => {
  res.status(200).json({ events: sharedData.Events || [], Events: sharedData.Events || [] });
});

// Missões
app.get(['/missions', '/missions/', '/user/missions', '/user/missions/'], (_req, res) => {
  res.status(200).json({ missions: sharedData.Missions || [], Missions: sharedData.Missions || [] });
});

// Battle Pass
app.get(['/battlepass', '/battlepass/', '/battlepass/state'], (_req, res) => {
  res.status(200).json({
    battlePasses: sharedData.BattlePassesV3 || [],
    BattlePasses: sharedData.BattlePassesV3 || []
  });
});

app.post(['/battlepass/claim', '/battlepass/claim/', '/battlepass/claimv2'], (_req, res) => {
  res.status(200).json({ success: true, Success: true });
});

app.post(['/photon/auth', '/photon/auth/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  const ph = makeJwt(u.deviceId || deviceId, {
    deviceId: u.deviceId || deviceId,
    stumbleId: u.stumbleId || deviceId,
    country: u.country || 'BR'
  });
  res.status(200).json({ photonJwt: ph, PhotonToken: ph, token: ph });
});

app.get('/photon/get', (_req, res) => {
  const ph = makeJwt('anon', { deviceId: 'anon', country: 'BR' });
  res.status(200).json({ photonJwt: ph, PhotonToken: ph, token: ph });
});

app.get('/bots', (_req, res) => res.status(200).json({ bots: [] }));
app.get('/health', (_req, res) => res.status(200).json({ ok: true, db: dbReady, shared: sharedHash }));

app.use((err, _req, res, _next) => {
  console.error('[ERR]', err);
  res.status(200).json({ success: false, error: err.message });
});

app.use((_req, res) => res.status(200).json({}));

const PORT = process.env.PORT || 8080;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Backend rodando na porta ${PORT}`);
});
