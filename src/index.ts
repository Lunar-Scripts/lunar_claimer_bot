import {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
  Events,
  type ChatInputCommandInteraction,
  type ButtonInteraction,
} from "discord.js";
import mongoose, { Schema, model } from "mongoose";
import { config } from "dotenv";

config();

// Role IDs for "all packages" purchase
const ALL_PACKAGE_ROLE_IDS: string[] = [
  // Add role IDs here
  // "1234567890123456789",
];

// MongoDB Schema
const roleClaimSchema = new Schema({
  transactionId: { type: String, required: true },
  userId: { type: String, required: true },
});

const RoleClaim = model("RoleClaim", roleClaimSchema);

// Discord Client
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

// Register slash command
const sendClaimerCommand = new SlashCommandBuilder()
  .setName("sendclaimer")
  .setDescription("Send the role claimer embed with button")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user?.tag}`);

  const guild = client.guilds.cache.get(process.env.GUILD_ID!);
  if (guild) {
    await guild.commands.create(sendClaimerCommand);
    console.log("Slash command registered");
  }
});

// Handle slash command
client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === "sendclaimer") {
    await handleSendClaimer(interaction);
  }

  if (interaction.isButton() && interaction.customId === "claim_role") {
    await handleClaimButton(interaction);
  }
});

async function handleSendClaimer(interaction: ChatInputCommandInteraction) {
  const embed = new EmbedBuilder()
    .setTitle("Purchased a script?")
    .setDescription("Click the button and enter your transaction ID to claim the customer role.")
    .setColor(0x5865f2);

  const button = new ButtonBuilder()
    .setCustomId("claim_role")
    .setLabel("Claim role")
    .setEmoji("🎟️")
    .setStyle(ButtonStyle.Secondary);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

  if (interaction.channel && "send" in interaction.channel) {
    await interaction.channel.send({ embeds: [embed], components: [row] });
  }
  await interaction.reply({ content: "Claimer sent!", ephemeral: true });
}

async function handleClaimButton(interaction: ButtonInteraction) {
  const modal = new ModalBuilder()
    .setCustomId("claim_role_modal")
    .setTitle("Claim Your Role");

  const transactionInput = new TextInputBuilder()
    .setCustomId("transaction_id")
    .setLabel("Transaction ID")
    .setPlaceholder("tbx-xxxxxxxxxxxxx-xxxxxx")
    .setStyle(TextInputStyle.Short)
    .setRequired(true);

  const row = new ActionRowBuilder<TextInputBuilder>().addComponents(transactionInput);
  modal.addComponents(row);

  await interaction.showModal(modal);

  try {
    const modalSubmit = await interaction.awaitModalSubmit({
      time: 60_000,
      filter: (i) => i.customId === "claim_role_modal" && i.user.id === interaction.user.id,
    });

    await modalSubmit.deferReply({ ephemeral: true });

    const transactionId = modalSubmit.fields.getTextInputValue("transaction_id").trim();
    const userId = interaction.user.id;

    // Verify with Tebex API
    const response = await fetch(`https://plugin.tebex.io/payments/${transactionId}`, {
      headers: {
        "X-Tebex-Secret": process.env.TEBEX_API_KEY!,
      },
    });

    if (!response.ok) {
      await modalSubmit.editReply({ content: "Invalid transaction ID" });
      return;
    }

    // Check if already claimed by different user
    const existingClaim = await RoleClaim.findOne({ transactionId });
    if (existingClaim && existingClaim.userId !== userId) {
      await modalSubmit.editReply({ content: "This transaction has already been claimed by another user." });
      return;
    }

    // Save claim if new
    if (!existingClaim) {
      await RoleClaim.create({ transactionId, userId });
    }

    const payment = await response.json();
    const packages = payment.packages || [];
    const guild = interaction.guild;
    const member = await guild?.members.fetch(userId);

    if (!member || !guild) {
      await modalSubmit.editReply({ content: "Could not find member or guild." });
      return;
    }

    const assignedRoles: string[] = [];

    for (const pkg of packages) {
      const pkgId = pkg.id;
      const pkgName = pkg.name as string;

      // Subscription package
      if (pkgId === 6125405) {
        const subscriptionRole = guild.roles.cache.find((r) =>
          r.name.toLowerCase().includes("subscription")
        );
        if (subscriptionRole) {
          await member.roles.add(subscriptionRole);
          assignedRoles.push(subscriptionRole.name);
        }
        continue;
      }

      // All packages
      if (pkgName.toLowerCase() === "all packages") {
        for (const roleId of ALL_PACKAGE_ROLE_IDS) {
          const role = guild.roles.cache.get(roleId);
          if (role) {
            await member.roles.add(role);
            assignedRoles.push(role.name);
          }
        }
        continue;
      }

      // Match by package name
      const cleanName = pkgName.replace(/\[OPEN SOURCE\]/gi, "").trim().toLowerCase();
      const matchingRole = guild.roles.cache.find((r) =>
        r.name.toLowerCase().includes(cleanName)
      );
      if (matchingRole) {
        await member.roles.add(matchingRole);
        assignedRoles.push(matchingRole.name);
      }
    }

    // Assign customer role
    const customerRole = guild.roles.cache.find((r) =>
      r.name.toLowerCase().includes("customer")
    );
    if (customerRole) {
      await member.roles.add(customerRole);
      if (!assignedRoles.includes(customerRole.name)) {
        assignedRoles.push(customerRole.name);
      }
    }

    if (assignedRoles.length > 0) {
      await modalSubmit.editReply({
        content: `Successfully assigned roles: ${assignedRoles.join(", ")}`,
      });
    } else {
      await modalSubmit.editReply({
        content: "Transaction verified but no matching roles found.",
      });
    }
  } catch (error) {
    if ((error as Error).message?.includes("time")) {
      return; // Modal timed out
    }
    console.error("Error handling claim:", error);
  }
}

// Connect to MongoDB and start bot
async function start() {
  try {
    await mongoose.connect(process.env.DB_CONNECTION_STRING!);
    console.log("Connected to MongoDB");

    await client.login(process.env.CLIENT_TOKEN);
  } catch (error) {
    console.error("Failed to start bot:", error);
    process.exit(1);
  }
}

start();

