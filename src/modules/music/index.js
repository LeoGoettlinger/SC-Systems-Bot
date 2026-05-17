const { SlashCommandBuilder } = require("discord.js");
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior,
} = require("@discordjs/voice");
const play = require("play-dl");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const lavalink = require("../../core/lavalink");

const playdlQueues = new Map();
let shoukakuReady = false;

function getPlayDlQueue(guildId) {
  if (!playdlQueues.has(guildId)) {
    playdlQueues.set(guildId, {
      songs: [],
      player: createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } }),
      connection: null,
    });
  }
  return playdlQueues.get(guildId);
}

async function playDlNext(guild) {
  const q = getPlayDlQueue(guild.id);
  const next = q.songs.shift();
  if (!next) {
    q.connection?.destroy();
    q.connection = null;
    return;
  }
  const stream = await play.stream(next.url);
  const resource = createAudioResource(stream.stream, { inputType: stream.type });
  q.player.play(resource);
  q.player.once(AudioPlayerStatus.Idle, () => playDlNext(guild));
}

async function llPlay(interaction, query) {
  const sh = lavalink.getShoukaku();
  if (!sh) throw new Error("Lavalink not connected");
  const track = await lavalink.search(query);
  if (!track?.encoded) throw new Error("No results");
  let player = sh.players.get(interaction.guildId);
  if (!player) {
    player = await sh.joinVoiceChannel({
      guildId: interaction.guildId,
      channelId: interaction.member.voice.channel.id,
      shardId: interaction.guild.shardId ?? 0,
    });
  }
  await player.playTrack({ track: { encoded: track.encoded } });
  return track.info?.title || query;
}

function onLoad(client) {
  const tryInit = () => {
    const cfg = configManager.cache.moduleDefaults?.music?.config?.lavalink;
    if (cfg?.enabled && cfg.nodes?.length) {
      lavalink.init(client, cfg.nodes);
      shoukakuReady = true;
    }
  };
  tryInit();
  client.once("ready", tryInit);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("music")
        .setDescription("Music (Lavalink + play-dl fallback – MusicBot/Red/Multipurpose)")
        .addSubcommand((s) =>
          s.setName("play").addStringOption((o) => o.setName("query").setDescription("URL or search").setRequired(true))
        )
        .addSubcommand((s) => s.setName("skip"))
        .addSubcommand((s) => s.setName("stop"))
        .addSubcommand((s) => s.setName("pause"))
        .addSubcommand((s) => s.setName("resume"))
        .addSubcommand((s) => s.setName("queue"))
        .addSubcommand((s) => s.setName("nowplaying"))
        .addSubcommand((s) =>
          s.setName("volume").addIntegerOption((o) => o.setName("level").setRequired(true).setMinValue(1).setMaxValue(150))
        )
        .addSubcommand((s) => s.setName("shuffle")),
      async execute(interaction, client) {
        const g = moduleGuard(interaction.guildId, "music");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const vc = interaction.member.voice.channel;
        if (!vc && interaction.options.getSubcommand() === "play") {
          return interaction.reply({ content: "Join a voice channel.", ephemeral: true });
        }
        const sub = interaction.options.getSubcommand();
        const mcfg = configManager.getModuleConfig(interaction.guildId, "music");
        const useLl = mcfg.lavalink?.enabled !== false && shoukakuReady && lavalink.getShoukaku();

        if (sub === "play") {
          await interaction.deferReply();
          const query = interaction.options.getString("query");
          try {
            if (useLl) {
              const title = await llPlay(interaction, query);
              return interaction.editReply(`🎵 **${title}** (Lavalink)`);
            }
          } catch (e) {
            /* fallback */
          }
          let url = query;
          if (!query.startsWith("http")) {
            const s = await play.search(query, { limit: 1 });
            if (!s.length) return interaction.editReply("No results.");
            url = s[0].url;
          }
          const q = getPlayDlQueue(interaction.guildId);
          q.songs.push({ url, title: query });
          if (!q.connection) {
            q.connection = joinVoiceChannel({
              channelId: vc.id,
              guildId: interaction.guild.id,
              adapterCreator: interaction.guild.voiceAdapterCreator,
            });
            q.connection.subscribe(q.player);
          }
          if (q.player.state.status === AudioPlayerStatus.Idle) await playDlNext(interaction.guild);
          return interaction.editReply(`Queued: **${query}** (play-dl)`);
        }

        if (useLl) {
          const player = lavalink.getShoukaku()?.players?.get(interaction.guildId);
          if (!player) return interaction.reply({ content: "Not playing.", ephemeral: true });
          if (sub === "skip") {
            await player.stopTrack();
            return interaction.reply({ content: "Skipped." });
          }
          if (sub === "stop") {
            await player.connection.disconnect();
            return interaction.reply({ content: "Stopped." });
          }
          if (sub === "pause") {
            await player.setPaused(true);
            return interaction.reply({ content: "Paused." });
          }
          if (sub === "resume") {
            await player.setPaused(false);
            return interaction.reply({ content: "Resumed." });
          }
          if (sub === "nowplaying") {
            const t = player.track;
            return interaction.reply({ content: t ? `**${t.info?.title}**` : "Nothing." });
          }
          if (sub === "volume") {
            const v = interaction.options.getInteger("level");
            await player.setGlobalVolume(v);
            return interaction.reply({ content: `Volume ${v}%` });
          }
        }

        const q = getPlayDlQueue(interaction.guildId);
        if (sub === "skip") {
          q.player.stop();
          return interaction.reply({ content: "Skipped." });
        }
        if (sub === "stop") {
          q.songs = [];
          q.player.stop();
          q.connection?.destroy();
          return interaction.reply({ content: "Stopped." });
        }
        if (sub === "pause") {
          q.player.pause();
          return interaction.reply({ content: "Paused." });
        }
        if (sub === "resume") {
          q.player.unpause();
          return interaction.reply({ content: "Resumed." });
        }
        if (sub === "queue") {
          const list = q.songs.map((s, i) => `${i + 1}. ${s.title}`).join("\n") || "Empty";
          return interaction.reply({ content: list.slice(0, 1900), ephemeral: true });
        }
        if (sub === "nowplaying") {
          return interaction.reply({ content: q.songs[0] ? `**${q.songs[0].title}**` : "Nothing." });
        }
        if (sub === "shuffle") {
          q.songs.sort(() => Math.random() - 0.5);
          return interaction.reply({ content: "Queue shuffled." });
        }
        return interaction.reply({ content: "Use Lavalink for volume or enable play-dl queue.", ephemeral: true });
      },
    },
  ];
}

function onUnload() {
  playdlQueues.clear();
}

module.exports = { id: "music", onLoad, onUnload, getSlashCommands };
