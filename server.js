require('dotenv').config();

const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Normaliza // nas rotas
app.use((req, _res, next) => {
  req.url = req.url.replace(/\/{2,}/g, '/');
  next();
});

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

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

  if (!mem.has(key)) {
    mem.set(key, defaultUser(key, stumbleId));
  }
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

    if (user) {
      mem.set(key, user);
      return user;
    }
  } catch (e) {
    console.warn('[DB] getUser erro, usando memória:', e.message);
  }
  return memUser;
}

function makeJwt(id, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: String(id),
    iat: now,
    exp: now + 3600,
    iss: 'sg-backend',
    ...extra
  };
  return jwt.sign(
    payload,
    process.env.PHOTON_SECRET || process.env.JWT_SECRET || 'sg-night-secret',
    { algorithm: 'HS256' }
  );
}

function loginResponse(u, deviceId, stumbleId) {
  const id = String(u._id || u.deviceId || deviceId);
  const ph = makeJwt(id, {
    deviceId: deviceId || id,
    stumbleId: stumbleId || id,
    country: u.country || 'BR'
  });
  const bal = u.balances || { coins: 999999, gems: 999999, tokens: 999999 };

  return {
    success: true,
    Success: true,
    id,
    Id: id,
    deviceId: deviceId || id,
    DeviceId: deviceId || id,
    stumbleId: stumbleId || id,
    StumbleId: stumbleId || id,
    name: u.name || 'Player',
    Name: u.name || 'Player',
    country: u.country || 'BR',
    Country: u.country || 'BR',
    balances: bal,
    Balances: bal,
    user: {
      id,
      Id: id,
      deviceId: deviceId || id,
      DeviceId: deviceId || id,
      stumbleId: stumbleId || id,
      StumbleId: stumbleId || id,
      name: u.name || 'Player',
      Name: u.name || 'Player',
      country: u.country || 'BR',
      Country: u.country || 'BR',
      balances: bal,
      Balances: bal
    },
    User: {
      Id: id,
      DeviceId: deviceId || id,
      StumbleId: stumbleId || id,
      Name: u.name || 'Player',
      Country: u.country || 'BR',
      Balances: bal
    },
    RewardHash: 'sha256:placeholder-reward',
    SharedHash: 'sha256:placeholder-shared',
    photonJwt: ph,
    PhotonToken: ph,
    token: ph,
    Token: ph,
    SessionToken: ph
  };
}

// ---------- ENDPOINTS ----------

// Login
app.post(['/user/login/', '/user/login'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || b.id || 'unknown-device';
  const stumbleId = b.stumbleId || b.StumbleId || null;
  const country = b.country || b.Country || 'BR';

  const u = await getUser(deviceId, stumbleId);
  u.country = country;

  res.status(200).json(loginResponse(u, deviceId, stumbleId));
});

// Cosméticos equipados
app.post(['/user-equipped-cosmetics/update', '/user-equipped-cosmetics/update/'], async (req, res) => {
  const b = req.body || {};
  const deviceId = b.deviceId || b.DeviceId || b.Id || 'unknown-device';
  const u = await getUser(deviceId);
  u.equipped = b.equipped || b.Equipped || {};

  if (dbReady) {
    try {
      await UserModel.updateOne({ deviceId }, { $set: { equipped: u.equipped, updatedAt: new Date() } });
    } catch (e) {
      console.warn('[DB] update equipped erro:', e.message);
    }
  }

  res.status(200).json({
    success: true,
    Success: true,
    equipped: u.equipped,
    Equipped: u.equipped
  });
});

// Config do usuário
app.get(['/user/config', '/user/config/', '/user/configuration', '/user/configuration/'], (_req, res) => {
  res.status(200).json({
    success: true,
    flags: {
      enableUpdateCheck: false,
      enableConsentFlow: false,
      enableAddressables: false,
      enableDownloader: false
    },
    configuration: {}
  });
});

// Shared
app.get('/shared/:version/:type', (req, res) => {
  res.status(200).json({
    version: req.params.version,
    type: req.params.type,
    items: [],
    cosmetics: []
  });
});

app.get('/shared/*', (_req, res) => {
  res.status(200).json({ cosmetics: [] });
});

// Photon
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

// Bots
app.get('/bots', (_req, res) => res.status(200).json({ bots: [] }));

// Healthcheck
app.get('/health', (_req, res) => res.status(200).json({ ok: true, db: dbReady }));

// Erro interno nunca devolve 500 pro Unity
app.use((err, _req, res, _next) => {
  console.error('[ERR]', err);
  res.status(200).json({ success: false, error: err.message });
});

// Fallback: qualquer rota desconhecida devolve 200 {}
app.use((_req, res) => res.status(200).json({}));

const PORT = process.env.PORT || 8080;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Backend rodando na porta ${PORT}`);
});