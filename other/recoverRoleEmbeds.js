const { Client, GatewayIntentBits, EmbedBuilder } = require("discord.js");
const readline = require("node:readline/promises");
const path = require("node:path");
require("dotenv").config({
  path: path.join(__dirname, "../.env"),
  quiet: true
});
const config = require("../config.json");
const utils = require("../utils");

const roleConfigs = {
  magister: {
    key: "magister",
    name: "Magister",
    configKey: "magisterId",
    title: "Gratulacje!",
    descriptionPrefix:
      "Gratulujemy zdania egzaminu magisterskiego! " +
      "Pomyślnie przypisano rolę",
    emojis:
      "<:armata:1423312596999737344>" +
      "<:ez:1380538306672197632>" +
      "<:jarnul:1371903240651935874>" +
      "<:obszar:1346228519700533269>"
  },
  inzynier: {
    key: "inzynier",
    name: "Inżynier",
    configKey: "inzynierId",
    title: "Gratulacje!",
    descriptionPrefix:
      "Gratulujemy zdania egzaminu inżynierskiego! " +
      "Pomyślnie przypisano rolę",
    emojis:
      "<:profesor:1045785569239781437>" +
      "<:konor:1122557089106112675>" +
      "<:kuchta:1229551359473225738>" +
      "<:dziubdziub:1052315768555061279>" +
      "<:profdrhabin:1069695060561629284>" +
      "<:nowicki:1119353299544588318>" +
      "<:daciuk:1060192736533291060>"
  }
};

function print(message = "") {
  process.stdout.write(`${message}\n`);
}

async function createPrompt() {
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    return {
      ask: async (question) => {
        const answer = await rl.question(question);
        return answer.trim();
      },
      close: () => rl.close()
    };
  }
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const lines = Buffer.concat(chunks)
    .toString("utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  let lineIndex = 0;
  return {
    ask: async (question) => {
      process.stdout.write(question);
      const val = lines[lineIndex] || "";
      lineIndex += 1;
      process.stdout.write(`${val}\n`);
      return val;
    },
    close: () => {}
  };
}

function extractUserIds(message) {
  const userIds = new Set();
  if (message.interaction?.user?.id) {
    userIds.add(message.interaction.user.id);
  }
  if (message.interactionMetadata?.user?.id) {
    userIds.add(message.interactionMetadata.user.id);
  }
  if (message.interactionMetadata?.userId) {
    userIds.add(message.interactionMetadata.userId);
  }
  if (message.mentions?.users?.size > 0) {
    for (const [userId] of message.mentions.users) {
      userIds.add(userId);
    }
  }
  const mentionRegex = /<@!?(\d+)>/g;
  let match;
  if (message.content) {
    while ((match = mentionRegex.exec(message.content)) !== null) {
      userIds.add(match[1]);
    }
  }
  if (message.embeds?.length > 0) {
    for (const embed of message.embeds) {
      if (embed.description) {
        while ((match = mentionRegex.exec(embed.description)) !== null) {
          userIds.add(match[1]);
        }
      }
      if (embed.fields) {
        for (const field of embed.fields) {
          if (field.value) {
            while ((match = mentionRegex.exec(field.value)) !== null) {
              userIds.add(match[1]);
            }
          }
        }
      }
    }
  }
  return userIds;
}

async function fetchAllMessages(channel) {
  const messages = [];
  let lastId;
  while (true) {
    const options = { limit: 100 };
    if (lastId) {
      options.before = lastId;
    }
    const batch = await channel.messages.fetch(options);
    if (batch.size === 0) {
      break;
    }
    for (const msg of batch.values()) {
      messages.push(msg);
    }
    lastId = batch.last().id;
    if (batch.size < 100) {
      break;
    }
  }
  return messages;
}

async function processRole(
  guild,
  guildConfig,
  roleConfig,
  prompt,
  autoConfirm
) {
  const channelId = guildConfig[roleConfig.configKey];
  if (!channelId) {
    print(`No channel configured for ${roleConfig.name} in this guild.`);
    return;
  }

  await guild.roles.fetch();
  const role = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === roleConfig.name.toLowerCase()
  );
  if (!role) {
    const availableRoleNames = guild.roles.cache
      .map((r) => `"${r.name}"`)
      .join(", ");
    print(
      `Role "${roleConfig.name}" not found in guild.` +
        ` Available roles: ${availableRoleNames}`
    );
    return;
  }

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    print(`Channel ${channelId} not found or not text-based.`);
    return;
  }

  print(`\n--- Checking role: ${roleConfig.name} in #${channel.name} ---`);
  await guild.members.fetch();
  const membersWithRole = guild.members.cache.filter(
    (m) => !m.user.bot && m.roles.cache.has(role.id)
  );
  print(`Found ${membersWithRole.size} member(s) with role "${role.name}".`);

  print("Fetching channel messages...");
  const messages = await fetchAllMessages(channel);
  print(`Fetched ${messages.length} message(s) from #${channel.name}.`);

  const respondedUserIds = new Set();
  for (const message of messages) {
    const ids = extractUserIds(message);
    for (const id of ids) {
      respondedUserIds.add(id);
    }
  }
  print(`Found ${respondedUserIds.size} user(s) with recorded responses.`);

  const missingMembers = [];
  for (const [, member] of membersWithRole) {
    if (!respondedUserIds.has(member.id)) {
      missingMembers.push(member);
    }
  }

  if (missingMembers.length === 0) {
    print(`All members with "${role.name}" have received their embeds.`);
    return;
  }

  print(`\nMissing response embeds for ${missingMembers.length} member(s):`);
  for (const member of missingMembers) {
    print(` - ${member.user.tag} (${member.id})`);
  }

  let sendConfirm = autoConfirm;
  if (!sendConfirm) {
    const answer = await prompt.ask(
      `\nSend ${missingMembers.length} embed(s) to #${channel.name}? (y/N): `
    );
    sendConfirm =
      answer.toLowerCase() === "y" || answer.toLowerCase() === "yes";
  }

  if (!sendConfirm) {
    print("Aborted sending embeds.");
    return;
  }

  print(`Sending ${missingMembers.length} embed(s)...`);
  for (let i = 0; i < missingMembers.length; i += 1) {
    const member = missingMembers[i];
    const embed = new EmbedBuilder()
      .setColor("Blue")
      .setTitle(roleConfig.title)
      .setDescription(`${roleConfig.descriptionPrefix} <@&${role.id}>.`)
      .setThumbnail(guildConfig.logo)
      .addFields({
        name: " ",
        value: roleConfig.emojis
      });

    try {
      const sent = await channel.send({
        content: `<@${member.id}>`,
        embeds: [embed]
      });
      await sent.react("🎉");
      print(`Successfully sent embed for ${member.user.tag} (${member.id})`);
      utils.logInfo(
        `[${guild.name}] Recovered embed for @${member.user.tag} ` +
          `in #${channel.name}`
      );
    } catch (err) {
      console.error(
        `Failed to send embed for ${member.user.tag} (${member.id}):`,
        err.message
      );
      utils.logInfo(
        `recoverRoleEmbeds: Failed to send for @${member.user.tag}`,
        err
      );
    }

    if (i < missingMembers.length - 1) {
      print("Waiting 5 seconds before next embed...");
      await utils.sleep(5000);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const autoConfirm = args.includes("--yes") || args.includes("-y");
  const isDev = utils.isDev() || args.includes("--dev");
  const token =
    isDev && process.env.TOKEN_DEV ? process.env.TOKEN_DEV : process.env.TOKEN;

  if (!token) {
    console.error("No token available in environment variables.");
    process.exit(1);
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent
    ]
  });

  let prompt;
  try {
    prompt = await createPrompt();
    await client.login(token);
    print(`Logged in to Discord as ${client.user.tag}`);

    const guildEntries = Object.entries(config.guilds);
    if (guildEntries.length === 0) {
      print("No guilds configured in config.json.");
      prompt.close();
      await client.destroy();
      return;
    }

    print("\nAvailable servers from config.json:");
    guildEntries.forEach(([id, gConfig], index) => {
      print(`[${index + 1}] ${gConfig.name} (${id})`);
    });

    let selectedGuildId = args.find((arg) => config.guilds[arg]);
    if (!selectedGuildId) {
      const choice = await prompt.ask(
        `\nSelect server [1-${guildEntries.length}] or enter Guild ID: `
      );
      const parsedIndex = parseInt(choice, 10);
      if (
        !isNaN(parsedIndex) &&
        parsedIndex >= 1 &&
        parsedIndex <= guildEntries.length
      ) {
        selectedGuildId = guildEntries[parsedIndex - 1][0];
      } else if (config.guilds[choice]) {
        selectedGuildId = choice;
      }
    }

    if (!selectedGuildId || !config.guilds[selectedGuildId]) {
      print("Invalid server selection. Exiting.");
      prompt.close();
      await client.destroy();
      return;
    }

    const guildConfig = utils.getGuildConfig(selectedGuildId);
    print(`Selected server: ${guildConfig.name} (${selectedGuildId})`);

    const guild = await client.guilds.fetch(selectedGuildId).catch(() => null);
    if (!guild) {
      print(
        `Bot is not connected to guild ${selectedGuildId}. Check bot token.`
      );
      prompt.close();
      await client.destroy();
      return;
    }

    const availableRoles = [];
    if (guildConfig.magisterId) {
      availableRoles.push(roleConfigs.magister);
    }
    if (guildConfig.inzynierId) {
      availableRoles.push(roleConfigs.inzynier);
    }

    if (availableRoles.length === 0) {
      print("No magisterId or inzynierId configured for this server.");
      prompt.close();
      await client.destroy();
      return;
    }

    let rolesToProcess = [];
    const roleArg = args.find((arg) =>
      ["magister", "inzynier", "all"].includes(arg.toLowerCase())
    );

    if (roleArg) {
      const lower = roleArg.toLowerCase();
      if (lower === "all") {
        rolesToProcess = availableRoles;
      } else {
        rolesToProcess = availableRoles.filter((r) => r.key === lower);
      }
    } else if (availableRoles.length === 1) {
      rolesToProcess = availableRoles;
    } else {
      print("\nAvailable roles to check:");
      availableRoles.forEach((r, idx) => {
        print(`[${idx + 1}] ${r.name}`);
      });
      print(`[${availableRoles.length + 1}] All roles`);
      const roleChoice = await prompt.ask(
        `Select role [1-${availableRoles.length + 1}]: `
      );
      const parsedRole = parseInt(roleChoice, 10);
      if (parsedRole === availableRoles.length + 1) {
        rolesToProcess = availableRoles;
      } else if (
        !isNaN(parsedRole) &&
        parsedRole >= 1 &&
        parsedRole <= availableRoles.length
      ) {
        rolesToProcess = [availableRoles[parsedRole - 1]];
      } else {
        print("Invalid role selection. Exiting.");
        prompt.close();
        await client.destroy();
        return;
      }
    }

    for (const rConfig of rolesToProcess) {
      await processRole(guild, guildConfig, rConfig, prompt, autoConfirm);
    }
  } catch (error) {
    console.error("An error occurred during execution:", error);
  } finally {
    if (prompt) {
      prompt.close();
    }
    await client.destroy();
    print("\nDone.");
  }
}

main();
