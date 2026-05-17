const { Shoukaku, Connectors } = require("shoukaku");
const logger = require("./logger");

let shoukaku;

function init(client, nodes) {
  if (!nodes?.length) return null;
  const parsed = nodes.map((n) => ({
    name: n.name || "main",
    url: n.url || "localhost:2333",
    auth: n.auth || "youshallnotpass",
  }));
  shoukaku = new Shoukaku(new Connectors.DiscordJS(client), parsed, {
    moveOnDisconnect: false,
    resume: false,
    reconnectInterval: 30,
    restTimeout: 60,
  });
  shoukaku.on("ready", (name) => logger.info(`Lavalink node ready: ${name}`));
  shoukaku.on("error", (name, err) => logger.error(`Lavalink ${name}`, { err: err.message }));
  return shoukaku;
}

function getShoukaku() {
  return shoukaku;
}

async function search(query) {
  const node = shoukaku?.nodes?.values()?.next()?.value;
  if (!node) return null;
  const identifier = query.startsWith("http") ? query : `ytsearch:${query}`;
  const result = await node.rest.resolve(identifier);
  if (!result?.data) return null;
  const tracks = result.data?.tracks || (Array.isArray(result.data) ? result.data : [result.data]);
  const track = tracks?.[0];
  if (!track) return null;
  return { encoded: track.encoded, info: track.info };
}

module.exports = { init, getShoukaku, search };
