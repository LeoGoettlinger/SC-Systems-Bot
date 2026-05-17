const store = new Map();

function set(channelId, data) {
  store.set(channelId, { ...data, at: Date.now() });
}

function get(channelId) {
  return store.get(channelId);
}

module.exports = { set, get };
