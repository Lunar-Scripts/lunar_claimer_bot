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
  "1358872323305766952",
  "1073238463232618567",
  "1073238822051131422",
  "1073238949318885468",
  "1073238961528504400",
  "1073238973230612591",
  "1073238976359567371",
  "1120028346542215249",
  "1120363187477413949",
  "1139234302169714698",
  "1160301936860479488",
  "1175809784377790606",
  "1213918404457660466",
  "1236717358098419863",
  "1277364329469182044",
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

// Slash Commands
const sendClaimerCommand = new SlashCommandBuilder()
  .setName("sendclaimer")
  .setDescription("Send the role claimer embed with button")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

const checkTbxCommand = new SlashCommandBuilder()
  .setName("checktbx")
  .setDescription("Check a Tebex transaction ID and view all purchased packages.")
  .addStringOption((option) =>
    option
      .setName("transaction_id")
      .setDescription("The Tebex transaction ID to check (e.g. tbx-xxxxxxxxxxxxx-xxxxxx)")
      .setRequired(true)
  );

const giveTbxRolesCommand = new SlashCommandBuilder()
  .setName("givetbxroles")
  .setDescription("Give Tebex roles to a user based on a transaction ID (bypasses usage limits).")
  .addUserOption((option) =>
    option.setName("user").setDescription("The user to give the roles to").setRequired(true)
  )
  .addStringOption((option) =>
    option
      .setName("transaction_id")
      .setDescription("The Tebex transaction ID (e.g. tbx-xxxxxxxxxxxxx-xxxxxx)")
      .setRequired(true)
  );

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user?.tag}`);

  const guild = client.guilds.cache.get(process.env.GUILD_ID!);
  if (guild) {
    await guild.commands.set([
      sendClaimerCommand.toJSON(),
      checkTbxCommand.toJSON(),
      giveTbxRolesCommand.toJSON(),
    ]);
    console.log("Slash commands registered");
  }
});

// Handle interactions
client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand()) {
    switch (interaction.commandName) {
      case "sendclaimer":
        await handleSendClaimer(interaction);
        break;
      case "checktbx":
        await handleCheckTbx(interaction);
        break;
      case "givetbxroles":
        await handleGiveTbxRoles(interaction);
        break;
    }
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

async function handleCheckTbx(interaction: ChatInputCommandInteraction) {
  const member = interaction.guild?.members.cache.get(interaction.user.id);
  if (!member) {
    await interaction.reply({ content: "Could not verify your roles.", ephemeral: true });
    return;
  }

  // Check if user has support role
  if (!member.roles.cache.has(process.env.SUPPORT_ROLE_ID!)) {
    await interaction.reply({
      content: "This command can only be used by support staff.",
      ephemeral: true,
    });
    return;
  }

  const transactionId = interaction.options.getString("transaction_id", true);
  await interaction.deferReply({ ephemeral: true });

  try {
    const response = await fetch(`https://plugin.tebex.io/payments/${transactionId}`, {
      headers: {
        "X-Tebex-Secret": process.env.TEBEX_API_KEY!,
      },
    });

    if (!response.ok) {
      await interaction.editReply({
        content: "Invalid transaction ID or API error. Please check the transaction ID and try again.",
      });
      return;
    }

    const payment = await response.json();

    let description = `**Transaction ID:** \`${transactionId}\`\n\n`;

    if (payment.packages && payment.packages.length > 0) {
      description += `**Purchased Packages (${payment.packages.length}):**\n`;
      for (const pkg of payment.packages) {
        description += `• ${pkg.name}\n`;
      }
    } else {
      description += "No packages found for this transaction.";
    }

    if (payment.player?.name) {
      description += `\n**Player:** ${payment.player.name}`;
    }
    if (payment.date) {
      description += `\n**Date:** ${payment.date}`;
    }
    if (payment.currency && payment.price) {
      description += `\n**Total:** ${payment.price} ${payment.currency}`;
    }

    const embed = new EmbedBuilder()
      .setTitle("Tebex Transaction Details")
      .setDescription(description)
      .setColor(0x5865f2);

    await interaction.editReply({ embeds: [embed] });
  } catch (error) {
    console.error("Error checking Tebex transaction:", error);
    await interaction.editReply({
      content: "An error occurred while checking the transaction. Please try again later.",
    });
  }
}

async function handleGiveTbxRoles(interaction: ChatInputCommandInteraction) {
  const member = interaction.guild?.members.cache.get(interaction.user.id);
  if (!member) {
    await interaction.reply({ content: "Could not verify your roles.", ephemeral: true });
    return;
  }

  // Check if user has senior support role
  if (!member.roles.cache.has(process.env.SENIOR_SUPPORT_ROLE_ID!)) {
    await interaction.reply({
      content: "This command can only be used by senior support staff.",
      ephemeral: true,
    });
    return;
  }

  const targetUser = interaction.options.getUser("user", true);
  const transactionId = interaction.options.getString("transaction_id", true);
  const guild = interaction.guild;

  if (!guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }

  const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);

  if (!targetMember) {
    await interaction.reply({
      content: "Could not find that user in this server.",
      ephemeral: true,
    });
    return;
  }

  await interaction.deferReply({ ephemeral: true });

  try {
    const response = await fetch(`https://plugin.tebex.io/payments/${transactionId}`, {
      headers: {
        "X-Tebex-Secret": process.env.TEBEX_API_KEY!,
      },
    });

    if (!response.ok) {
      await interaction.editReply({
        content: "Invalid transaction ID or API error. Please check the transaction ID and try again.",
      });
      return;
    }

    const payment = await response.json();
    const assignedRoles: string[] = [];

    for (const pkg of payment.packages || []) {
      const pkgId = pkg.id;
      const pkgName = pkg.name as string;

      // Subscription package
      if (pkgId === 6125405) {
        const subscriptionRole = guild.roles.cache.find((r) =>
          r.name.toLowerCase().includes("subscription")
        );
        if (subscriptionRole) {
          await targetMember.roles.add(subscriptionRole);
          assignedRoles.push(subscriptionRole.name);
        }
        continue;
      }

      // All packages
      if (pkgName.toLowerCase() === "all packages") {
        for (const roleId of ALL_PACKAGE_ROLE_IDS) {
          const role = guild.roles.cache.get(roleId);
          if (role) {
            await targetMember.roles.add(role);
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
        await targetMember.roles.add(matchingRole);
        assignedRoles.push(matchingRole.name);
      }
    }

    // Assign customer role
    const customerRole = guild.roles.cache.find((r) =>
      r.name.toLowerCase().includes("customer")
    );
    if (customerRole && !assignedRoles.includes(customerRole.name)) {
      await targetMember.roles.add(customerRole);
      assignedRoles.push(customerRole.name);
    }

    if (assignedRoles.length > 0) {
      const embed = new EmbedBuilder()
        .setTitle("Tebex Roles Assigned")
        .setDescription(
          `Successfully assigned roles to ${targetUser} based on transaction \`${transactionId}\` by ${interaction.user}.\n\n**Assigned Roles:**\n${assignedRoles.map((r) => `• ${r}`).join("\n")}`
        )
        .setColor(0x5865f2);

      await interaction.editReply({ embeds: [embed] });
    } else {
      await interaction.editReply({
        content: `No matching roles found for the packages in transaction \`${transactionId}\`.`,
      });
    }

    // Note: We intentionally do NOT save to RoleClaim database to bypass usage limits
  } catch (error) {
    console.error("Error giving Tebex roles:", error);
    await interaction.editReply({
      content: "An error occurred while assigning the Tebex roles.",
    });
  }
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

