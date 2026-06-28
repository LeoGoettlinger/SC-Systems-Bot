/** Normalize emoji for reaction-role map keys (unicode or custom). */
function parseEmojiInput(raw) {
  const s = String(raw).trim();
  const custom = s.match(/^<a?:(\w+):(\d+)>$/);
  if (custom) return { key: custom[2], display: s };
  return { key: s, display: s };
}

function reactionKey(messageId, emoji) {
  if (emoji.id) return `${messageId}:${emoji.id}`;
  return `${messageId}:${emoji.name}`;
}

module.exports = { parseEmojiInput, reactionKey };
