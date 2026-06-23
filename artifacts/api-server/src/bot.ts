import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Interaction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { logger } from "./lib/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CONFIG_FILE = path.join(__dirname, "bot_config.json");

interface BotConfig {
  stock: number;
  bannerPath: string;
  headerText: string;
  subText: string;
  button1Label: string;
  button2Label: string;
  button2Url: string;
  separator1: string;
  separator2: string;
}

function loadConfig(): BotConfig {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
    } catch {
      // fall through to defaults
    }
  }
  return {
    stock: 0,
    bannerPath: path.join(__dirname, "stock_banner.png"),
    headerText: "frost bots Stock",
    subText: "",
    button1Label: "refresh",
    button2Label: "buy",
    button2Url: "",
    separator1: "━━━━━━━━━━━━━━━━━━━━━━━━━",
    separator2: "━━━━━━━━━━━━━━━━━━━━━━━━━",
  };
}

function saveConfig(cfg: BotConfig): void {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf-8");
}

function buildStockEmbed(cfg: BotConfig): { embed: EmbedBuilder; files: AttachmentBuilder[]; row: ActionRowBuilder<ButtonBuilder> } {
  const files: AttachmentBuilder[] = [];
  let imageUrl: string | null = null;

  if (cfg.bannerPath && fs.existsSync(cfg.bannerPath)) {
    const attachment = new AttachmentBuilder(cfg.bannerPath, { name: "banner.png" });
    files.push(attachment);
    imageUrl = "attachment://banner.png";
  }

  const stockLine = `**${cfg.headerText}: \`${cfg.stock}\` !**`;
  const description = [
    cfg.separator1,
    stockLine,
    cfg.separator2,
  ].join("\n");

  const embed = new EmbedBuilder()
    .setColor(0xFFD700)
    .setDescription(description);

  if (imageUrl) {
    embed.setImage(imageUrl);
  }

  if (cfg.subText) {
    embed.setFooter({ text: cfg.subText });
  }

  const refreshBtn = new ButtonBuilder()
    .setCustomId("refresh_stock")
    .setLabel(cfg.button1Label)
    .setEmoji("🔄")
    .setStyle(ButtonStyle.Secondary);

  const buyBtn = new ButtonBuilder()
    .setLabel(cfg.button2Label)
    .setEmoji("🛒")
    .setStyle(ButtonStyle.Secondary);

  if (cfg.button2Url && cfg.button2Url.startsWith("http")) {
    buyBtn.setURL(cfg.button2Url).setStyle(ButtonStyle.Link);
  } else {
    buyBtn.setCustomId("buy_btn").setStyle(ButtonStyle.Secondary);
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(refreshBtn, buyBtn);

  return { embed, files, row };
}

const commands = [
  new SlashCommandBuilder()
    .setName("dragon")
    .setDescription("تحديث رقم الستوك")
    .addIntegerOption((opt) =>
      opt.setName("amount").setDescription("الرقم الجديد للستوك").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("setstock")
    .setDescription("تغيير صورة الستوك والنص الرئيسي")
    .addAttachmentOption((opt) =>
      opt.setName("image").setDescription("صورة البانر").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("text").setDescription("النص الرئيسي (مثال: frost bots Stock)").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("subtext").setDescription("نص إضافي يظهر في الأسفل").setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("setstyle")
    .setDescription("تغيير أسماء الأزرار والخطوط الفاصلة")
    .addStringOption((opt) =>
      opt.setName("button1").setDescription("اسم زر الريفريش").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("button2").setDescription("اسم زر الشراء").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("line1").setDescription("الخط الفاصل الأول").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("line2").setDescription("الخط الفاصل الثاني").setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("setbuyroom")
    .setDescription("تحديد رابط غرفة الشراء للزر الثاني")
    .addStringOption((opt) =>
      opt.setName("url").setDescription("رابط غرفة/قناة الشراء").setRequired(true)
    ),
].map((cmd) => cmd.toJSON());

async function registerCommands(token: string, clientId: string): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(token);
  await rest.put(Routes.applicationCommands(clientId), { body: commands });
  logger.info("Slash commands registered globally");
}

export async function startBot(): Promise<void> {
  const token = process.env.DISCORD_TOKEN;
  if (!token) {
    logger.warn("DISCORD_TOKEN not set — bot will not start");
    return;
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  client.once("ready", async (c) => {
    logger.info(`Bot logged in as ${c.user.tag}`);
    try {
      await registerCommands(token, c.user.id);
    } catch (err) {
      logger.error({ err }, "Failed to register commands");
    }
  });

  client.on("interactionCreate", async (interaction: Interaction) => {
    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
    } else if (interaction.isButton()) {
      await handleButton(interaction);
    }
  });

  await client.login(token);
}

async function handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const cfg = loadConfig();

  if (interaction.commandName === "dragon") {
    const amount = interaction.options.getInteger("amount", true);
    cfg.stock = amount;
    saveConfig(cfg);

    const { embed, files, row } = buildStockEmbed(cfg);
    await interaction.reply({ embeds: [embed], files, components: [row] });
    return;
  }

  if (interaction.commandName === "setstock") {
    const image = interaction.options.getAttachment("image");
    const text = interaction.options.getString("text");
    const subText = interaction.options.getString("subtext");

    if (image) {
      const imgPath = path.join(__dirname, "stock_banner.png");
      const res = await fetch(image.url);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(imgPath, buf);
      cfg.bannerPath = imgPath;
    }

    if (text) cfg.headerText = text;
    if (subText !== null) cfg.subText = subText ?? "";

    saveConfig(cfg);
    await interaction.reply({ content: "✅ تم تحديث إعدادات الستوك!", ephemeral: true });
    return;
  }

  if (interaction.commandName === "setstyle") {
    const b1 = interaction.options.getString("button1");
    const b2 = interaction.options.getString("button2");
    const l1 = interaction.options.getString("line1");
    const l2 = interaction.options.getString("line2");

    if (b1) cfg.button1Label = b1;
    if (b2) cfg.button2Label = b2;
    if (l1) cfg.separator1 = l1;
    if (l2) cfg.separator2 = l2;

    saveConfig(cfg);
    await interaction.reply({ content: "✅ تم تحديث الستايل!", ephemeral: true });
    return;
  }

  if (interaction.commandName === "setbuyroom") {
    const url = interaction.options.getString("url", true);
    cfg.button2Url = url;
    saveConfig(cfg);
    await interaction.reply({ content: "✅ تم تحديث رابط غرفة الشراء!", ephemeral: true });
    return;
  }
}

async function handleButton(interaction: ButtonInteraction): Promise<void> {
  if (interaction.customId === "refresh_stock") {
    const cfg = loadConfig();
    const { embed, files, row } = buildStockEmbed(cfg);
    await interaction.update({ embeds: [embed], files, components: [row] });
    return;
  }

  if (interaction.customId === "buy_btn") {
    const cfg = loadConfig();
    if (cfg.button2Url) {
      await interaction.reply({ content: `🛒 رابط الشراء: ${cfg.button2Url}`, ephemeral: true });
    } else {
      await interaction.reply({ content: "لم يتم تحديد رابط الشراء بعد. استخدم `/setbuyroom`", ephemeral: true });
    }
    return;
  }
}
