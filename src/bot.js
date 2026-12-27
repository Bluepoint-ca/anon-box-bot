// 匿名質問箱 Bot 本体
// 実行: DISCORD_TOKEN=... node src/bot.js
// 依存: discord.js
import fs from "node:fs";
import path from "node:path";
import {
  Client, GatewayIntentBits, SlashCommandBuilder, PermissionFlagsBits,
  MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle,
  ActionRowBuilder, EmbedBuilder,
} from "discord.js";
import * as L from "./logic.js";

const DATA = process.env.DATA_FILE ? path.resolve(process.env.DATA_FILE) : path.resolve("data/state.json");
function load() {
  try { return JSON.parse(fs.readFileSync(DATA, "utf8")); }
  catch { return L.createState(); }
}
function save() {
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  fs.writeFileSync(DATA, JSON.stringify(state, null, 2));
}
let state = load();

// 新着質問をメール通知（RESEND_API_KEY と REPORT_EMAIL が設定されている場合のみ）
async function notifyEmail(guildName, number, text, url) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.REPORT_EMAIL;
  if (!key || !to) return;
  const { subject, body } = L.buildQuestionEmail({ guildName, number, text, url });
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "onboarding@resend.dev", to, subject, text: body }),
    });
    if (!res.ok) console.error("email notify failed", res.status, await res.text());
  } catch (e) { console.error("email notify failed", e.message); }
}

const commands = [
  new SlashCommandBuilder().setName("匿名質問").setDescription("名前を出さずに質問を投稿"),
  new SlashCommandBuilder().setName("質問箱設定").setDescription("【管理者】匿名質問の投稿先チャンネルを設定")
    .addChannelOption(o => o.setName("チャンネル").setDescription("投稿先チャンネル").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName("質問者確認").setDescription("【管理者】匿名質問の質問者を確認")
    .addIntegerOption(o => o.setName("番号").setDescription("質問番号").setRequired(true).setMinValue(1))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName("案内文投稿").setDescription("【管理者】匿名質問箱の案内文を投稿してピン留め")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName("質問削除").setDescription("【管理者】匿名質問を削除")
    .addIntegerOption(o => o.setName("番号").setDescription("質問番号").setRequired(true).setMinValue(1))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

async function registerCommands(guild) {
  try { await guild.commands.set(commands); }
  catch (e) { console.error("command register failed", guild.id, e.message); }
}

client.once("ready", async () => {
  console.log(`logged in as ${client.user.tag}`);
  for (const guild of client.guilds.cache.values()) await registerCommands(guild);
});
client.on("guildCreate", registerCommands);

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (!interaction.inGuild()) {
        await interaction.reply({ content: "サーバー内で使ってください。", flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.commandName === "匿名質問") {
        const modal = new ModalBuilder()
          .setCustomId("anon-question")
          .setTitle("匿名質問");
        const input = new TextInputBuilder()
          .setCustomId("question")
          .setLabel("質問内容（名前は表示されません）")
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(1500)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
        return;
      }
      if (interaction.commandName === "質問箱設定") {
        const ch = interaction.options.getChannel("チャンネル", true);
        if (!ch.isTextBased() || ch.isThread()) {
          await interaction.reply({ content: "テキストチャンネルを指定してください。", flags: MessageFlags.Ephemeral });
          return;
        }
        L.setChannel(state, interaction.guildId, ch.id);
        save();
        await interaction.reply({ content: `投稿先を <#${ch.id}> に設定しました。`, flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.commandName === "質問者確認") {
        const n = interaction.options.getInteger("番号", true);
        const q = L.getQuestion(state, interaction.guildId, n);
        const content = q
          ? `匿名質問 #${n} の質問者: <@${q.userId}>（${new Date(q.createdAt).toISOString()}）`
          : `匿名質問 #${n} は見つかりません。`;
        await interaction.reply({ content, flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.commandName === "案内文投稿") {
        const channelId = L.getChannel(state, interaction.guildId) ?? interaction.channelId;
        const ch = await client.channels.fetch(channelId).catch(() => null);
        if (!ch?.isTextBased()) {
          await interaction.reply({ content: "投稿先チャンネルが見つかりません。", flags: MessageFlags.Ephemeral });
          return;
        }
        const msg = await ch.send({ content: L.ANNOUNCEMENT, allowedMentions: { parse: [] } });
        await msg.pin().catch(() => {});
        await interaction.reply({ content: "案内文を投稿してピン留めしました。", flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.commandName === "質問削除") {
        const n = interaction.options.getInteger("番号", true);
        const r = L.markDeleted(state, interaction.guildId, n);
        if (!r.ok) {
          await interaction.reply({ content: `匿名質問 #${n} は見つかりません。`, flags: MessageFlags.Ephemeral });
          return;
        }
        save();
        const channelId = L.getChannel(state, interaction.guildId);
        try {
          const ch = channelId ? await client.channels.fetch(channelId) : interaction.channel;
          if (r.threadId) {
            const thread = await client.channels.fetch(r.threadId).catch(() => null);
            if (thread) await thread.delete().catch(() => {});
          }
          if (r.messageId && ch?.isTextBased()) {
            const msg = await ch.messages.fetch(r.messageId).catch(() => null);
            if (msg) await msg.delete().catch(() => {});
          }
        } catch (e) { console.error("delete failed", e.message); }
        await interaction.reply({ content: `匿名質問 #${n} を削除しました。`, flags: MessageFlags.Ephemeral });
        return;
      }
    }

    if (interaction.isModalSubmit() && interaction.customId === "anon-question") {
      const text = interaction.fields.getTextInputValue("question");
      const r = L.addQuestion(state, interaction.guildId, interaction.user.id, text);
      if (!r.ok) {
        await interaction.reply({ content: r.error, flags: MessageFlags.Ephemeral });
        return;
      }
      const channelId = L.getChannel(state, interaction.guildId) ?? interaction.channelId;
      const ch = await client.channels.fetch(channelId).catch(() => null);
      if (!ch?.isTextBased()) {
        await interaction.reply({ content: "投稿先チャンネルが見つかりません。管理者に /質問箱設定 を依頼してください。", flags: MessageFlags.Ephemeral });
        return;
      }
      const embed = new EmbedBuilder()
        .setTitle(`匿名質問 #${r.number}`)
        .setDescription(r.text)
        .setFooter({ text: "返信はこの投稿のスレッドへどうぞ" })
        .setColor(0x5865f2);
      const msg = await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
      let threadId = null;
      try {
        const thread = await msg.startThread({ name: `匿名質問 #${r.number} への回答`, autoArchiveDuration: 10080 });
        threadId = thread.id;
      } catch (e) { console.error("thread failed", e.message); }
      L.attachMessage(state, interaction.guildId, r.number, msg.id, threadId);
      save();
      notifyEmail(interaction.guild?.name ?? "Discordサーバー", r.number, r.text, msg.url);
      await interaction.reply({
        content: `匿名質問 #${r.number} を投稿しました。返信が付いたらDMでお知らせします。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  } catch (e) {
    console.error(e);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "エラーが発生しました。時間をおいて試してください。", flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

// スレッドに返信が付いたら質問者へDM通知
client.on("messageCreate", async (message) => {
  try {
    if (!message.inGuild() || !message.channel.isThread()) return;
    const q = L.shouldNotify(state, message.guildId, message.channel.id, message.author.id, message.author.bot);
    if (!q) return;
    save();
    const user = await client.users.fetch(q.userId).catch(() => null);
    if (!user) return;
    await user.send(
      `あなたの匿名質問 #${q.number} に返信がありました。\n${message.url}`
    ).catch(() => {}); // DM拒否設定の場合は無言で諦める
  } catch (e) { console.error(e); }
});

client.login(process.env.DISCORD_TOKEN);
