function loginResponse(u, deviceId, stumbleId) {
  const id = String(u._id || u.deviceId || deviceId);
  const ph = makeJwt(id, { deviceId: deviceId || id, stumbleId: stumbleId || id, country: u.country || 'BR' });
  const bal = {
    Coins: 999999, Gems: 999999, Tokens: 999999, Dust: 999999, Keys: 999,
    coins: 999999, gems: 999999, tokens: 999999
  };

  return {
    User: {
      Id: id,
      DeviceId: deviceId || id,
      StumbleId: stumbleId || id,
      Name: u.name || 'Player',
      Country: u.country || 'BR',
      Level: u.level || 1,
      Xp: u.xp || 0,
      Balances: bal,
      BalancesArray: []
    },
    RewardHash: 'sha256:' + crypto.createHash('sha256').update(`reward-${id}`).digest('hex'),
    SharedHash: sharedHash,
    PhotonToken: ph
  };
}
