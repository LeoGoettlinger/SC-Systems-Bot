/** True on single-process bots or shard 0 when sharding. */
function isPrimaryShard(client) {
  if (!client?.shard) return true;
  return client.shard.ids[0] === 0;
}

module.exports = { isPrimaryShard };
