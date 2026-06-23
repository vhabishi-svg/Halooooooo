import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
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
  button1Label: string;
  button2Label: string;
  button2Url: string;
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
    button1Label: "🔄 refresh",
    button2Label: "🛒 buy",
    button2Url: "",
  };
}

function saveConfig(cfg: BotConfig): void {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf-8");
}

interface StockMessage {
  files: AttachmentBuilder[];
  components: ContainerBuilder[];
  flags: number;
}

function buildStockMessage(cfg: BotConfig): StockMessage {
  const files: AttachmentBuilder[] = [];

  const container = new ContainerBuilder();

  // Image at the TOP via MediaGallery
  if (cfg.bannerPath && fs.existsSync(cfg.bannerPath)) {
    const attachment = new AttachmentBuilder(cfg.bannerPath, { name: "banner.png" });
    files.push(attachment);

    const gallery = new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL("attachment://banner.png")
    );
    container.addMediaGalleryComponents(gallery);
  }

  // Thin separator
  container.addSeparatorComponents(
    new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
  );

  // Stock text
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`**${cfg.headerText} :: \`${cfg.stock}\` !**`)
  );

  // Thin separator
  container.addSeparatorComponents(
    new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
  );

  // Buttons INSIDE the container
  const refreshBtn = new ButtonBuilder()
    .setCustomId("refresh_stock")
    .setLabel(cfg.button1Label)
    .setStyle(ButtonStyle.Secondary);

  const buyBtn = new ButtonBuilder().setLabel(cfg.button2Label).setStyle(ButtonStyle.Secondary);

  if (cfg.button2Url && cfg.button2Url.startsWith("http")) {
    buyBtn.setURL(cfg.button2Url).setStyle(ButtonStyle.Link);
  } else {
    buyBtn.setCustomId("buy_btn").setStyle(ButtonStyle.Secondary);
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(refreshBtn, buyBtn);
  container.addActionRowComponents(row);

  return {
    files,
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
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
    ),

  new SlashCommandBuilder()
    .setName("setstyle")
    .setDescription("تغيير أسماء الأزرار — تقدر تحط إيموجي في الاسم")
    .addStringOption((opt) =>
      opt.setName("button1").setDescription("اسم زر الريفريش (مثال: 🔄 تحديث)").setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName("button2").setDescription("اسم زر الشراء (مثال: 🛒 اشتري)").setRequired(false)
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

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  client.once("clientReady", async (c) => {
    logger.info(`Bot logged in as ${c.user.tag}`);
    try {
      await registerCommands(token, c.user.id);
    } catch (err) {
      logger.error({ err }, "Failed to register commands");
    }
  });

  client.on("interactionCreate", async (interaction: Interaction) => {
    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction).catch((err) => logger.error({ err }, "Command error"));
    } else if (interaction.isButton()) {
      await handleButton(interaction).catch((err) => logger.error({ err }, "Button error"));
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

    const { files, components, flags } = buildStockMessage(cfg);
    await interaction.reply({ files, components, flags } as Parameters<typeof interaction.reply>[0]);
    return;
  }

  if (interaction.commandName === "setstock") {
    const image = interaction.options.getAttachment("image");
    const text = interaction.options.getString("text");

    if (image) {
      const imgPath = path.join(__dirname, "stock_banner.png");
      const res = await fetch(image.url);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(imgPath, buf);
      cfg.bannerPath = imgPath;
    }

    if (text) cfg.headerText = text;

    saveConfig(cfg);
    await interaction.reply({ content: "✅ تم تحديث إعدادات الستوك!", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === "setstyle") {
    const b1 = interaction.options.getString("button1");
    const b2 = interaction.options.getString("button2");

    if (b1) cfg.button1Label = b1;
    if (b2) cfg.button2Label = b2;

    saveConfig(cfg);
    await interaction.reply({ content: "✅ تم تحديث الستايل!", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === "setbuyroom") {
    const url = interaction.options.getString("url", true);
    cfg.button2Url = url;
    saveConfig(cfg);
    await interaction.reply({ content: "✅ تم تحديث رابط غرفة الشراء!", flags: MessageFlags.Ephemeral });
    return;
  }
}

async function handleButton(interaction: ButtonInteraction): Promise<void> {
  if (interaction.customId === "refresh_stock") {
    const cfg = loadConfig();
    const { files, components, flags } = buildStockMessage(cfg);
    await interaction.update({ files, components, flags } as Parameters<typeof interaction.update>[0]);
    return;
  }

  if (interaction.customId === "buy_btn") {
    const cfg = loadConfig();
    if (cfg.button2Url) {
      await interaction.reply({ content: `🛒 رابط الشراء: ${cfg.button2Url}`, flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply({
        content: "لم يتم تحديد رابط الشراء. استخدم `/setbuyroom`",
        flags: MessageFlags.Ephemeral,
      });
    }
    return;
  }
}
