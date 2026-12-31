const {
    Client,
    GatewayIntentBits,
    EmbedBuilder,
    PermissionsBitField,
    ChannelType,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    SlashCommandBuilder
} = require('discord.js');
const { MongoClient } = require('mongodb');
const express = require('express');

// =========================================================
// CONFIGURATION KAYO
// =========================================================
const BOOST_CHANNEL_ID = '1554966441462337608';
const WELCOME_CHANNEL_NAME = '💬chat';
const TON_ID_DISCORD = '1095675404859215902';
const ROLE_MOD_ID = '1554974958692859956';
const SALON_PIEGE_ID = '1555614017668775976';

// --- SERVEUR WEB POUR RENDER ---
const app = express();
const port = process.env.PORT || 3000;

app.get('/', (req, res) => {
    res.send('Kayo Bot est en ligne et actif 24/7 !');
});

app.listen(port, '0.0.0.0', () => {
    console.log(`⚡ Serveur web Kayo prêt sur le port ${port}`);
});

// --- CONFIGURATION MONGODB ---
const uri = process.env.MONGO_URI;
const mongoClient = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
    tls: true,
    tlsAllowInvalidCertificates: true
});

let db, statsCollection, warnsCollection;

async function connectDB() {
    try {
        await mongoClient.connect();
        db = mongoClient.db('KayoBot');
        statsCollection = db.collection('stats');
        warnsCollection = db.collection('warns');
        console.log('🟢 Connecté à MongoDB avec succès !');
    } catch (error) {
        console.error('🛑 Erreur de connexion à MongoDB :', error);
    }
}
connectDB();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers
    ]
});

const voiceJoinTimes = {};
const userSpamLog = {};

function canUseModCommands(member) {
    if (member.id === TON_ID_DISCORD) return true;
    if (member.permissions.has(PermissionsBitField.Flags.Administrator)) return true;
    const modRole = member.guild.roles.cache.get(ROLE_MOD_ID);
    if (!modRole) return false;
    return member.roles.highest.position >= modRole.position;
}

async function getUserData(userId) {
    if (!statsCollection) {
        return { userId, messages: 0, voiceTime: 0, xp: 0, level: 1, points: 0 };
    }
    let userDoc = await statsCollection.findOne({ userId });
    if (!userDoc) {
        userDoc = { userId, messages: 0, voiceTime: 0, xp: 0, level: 1, points: 0 };
        await statsCollection.insertOne(userDoc);
    }
    return userDoc;
}

async function updateLevelRole(member, level) {
    const gradeRoles = ['Fer', 'Bronze', 'Argent', 'Or', 'Platine', 'Diamant', 'La Fosse', 'Élite', 'Kayo'];

    let targetRoleName = 'Fer';
    if (level >= 150) targetRoleName = 'Kayo';
    else if (level >= 120) targetRoleName = 'Élite';
    else if (level >= 100) targetRoleName = 'La Fosse';
    else if (level >= 80) targetRoleName = 'Diamant';
    else if (level >= 60) targetRoleName = 'Platine';
    else if (level >= 40) targetRoleName = 'Or';
    else if (level >= 30) targetRoleName = 'Argent';
    else if (level >= 10) targetRoleName = 'Bronze';

    const roleToGive = member.guild.roles.cache.find(r => r.name === targetRoleName);
    if (!roleToGive) return;

    try {
        const rolesToRemove = member.roles.cache.filter(r => gradeRoles.includes(r.name) && r.name !== targetRoleName);
        if (rolesToRemove.size > 0) await member.roles.remove(rolesToRemove);
        if (!member.roles.cache.has(roleToGive.id)) await member.roles.add(roleToGive);
    } catch (error) {
        console.log('🛑 ERREUR DISCORD lors de l\'attribution du rôle :', error);
    }
}

// =========================================================
// ENREGISTREMENT DES SLASH COMMANDS AU DÉMARRAGE
// =========================================================
client.on('ready', async () => {
    console.log(`🎮 Bot Kayo connecté en tant que ${client.user.tag}`);

    const guild = client.guilds.cache.first();
    if (guild) {
        try {
            const commands = [
                new SlashCommandBuilder().setName('help').setDescription('Affiche la liste de toutes les commandes du bot'),
                new SlashCommandBuilder().setName('sync').setDescription('Synchronise l\'historique des messages (Staff)'),
                new SlashCommandBuilder().setName('syncvoc').setDescription('Démarre le chrono vocal des membres présents (Staff)'),
                new SlashCommandBuilder().setName('ticket-setup').setDescription('Affiche le panneau des tickets (Admin)'),
                new SlashCommandBuilder().setName('roles-setup').setDescription('Affiche le menu des rôles de couleur (Admin)'),
                new SlashCommandBuilder()
                    .setName('level')
                    .setDescription('Affiche ton niveau ou celui d\'un membre')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(false)),
                new SlashCommandBuilder()
                    .setName('setlevel')
                    .setDescription('Définit le niveau d\'un membre (Créateur)')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(true))
                    .addIntegerOption(o => o.setName('niveau').setDescription('Nouveau niveau').setRequired(true)),
                new SlashCommandBuilder()
                    .setName('addonepoint')
                    .setDescription('Ajoute 1 point à un membre (Créateur)')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(true)),
                new SlashCommandBuilder()
                    .setName('point')
                    .setDescription('Affiche tes points ou ceux d\'un membre')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(false)),
                new SlashCommandBuilder()
                    .setName('clear')
                    .setDescription('Supprime entre 1 et 100 messages (Staff)')
                    .addIntegerOption(o => o.setName('nombre').setDescription('Nombre de messages').setRequired(true)),
                new SlashCommandBuilder()
                    .setName('ban')
                    .setDescription('Bannit un membre (Staff)')
                    .addUserOption(o => o.setName('membre').setDescription('Membre à bannir').setRequired(true))
                    .addStringOption(o => o.setName('raison').setDescription('Raison').setRequired(false)),
                new SlashCommandBuilder()
                    .setName('warn')
                    .setDescription('Avertit un membre (Staff)')
                    .addUserOption(o => o.setName('membre').setDescription('Membre à avertir').setRequired(true))
                    .addStringOption(o => o.setName('raison').setDescription('Raison').setRequired(false)),
                new SlashCommandBuilder()
                    .setName('listwarns')
                    .setDescription('Liste les avertissements d\'un membre (Staff)')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(false)),
                new SlashCommandBuilder()
                    .setName('delwarn')
                    .setDescription('Supprime un avertissement (Staff)')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(true))
                    .addIntegerOption(o => o.setName('numero').setDescription('Numéro du warn').setRequired(true)),
                new SlashCommandBuilder()
                    .setName('dire')
                    .setDescription('Fait parler Kayo de manière invisible')
                    .addStringOption(o => o.setName('texte').setDescription('Texte à envoyer').setRequired(true)),
                new SlashCommandBuilder()
                    .setName('stats')
                    .setDescription('Affiche tes statistiques ou celles d\'un membre')
                    .addUserOption(o => o.setName('membre').setDescription('Membre ciblé').setRequired(false)),
                new SlashCommandBuilder().setName('topmsg').setDescription('Top 10 des messages'),
                new SlashCommandBuilder().setName('topvoc').setDescription('Top 10 du temps vocal')
            ];

            await guild.commands.set(commands);
            console.log('🕹️ Slash Commands Kayo enregistrées !');
        } catch (e) {
            console.error('Erreur enregistrement slash commands :', e);
        }
    }

    client.guilds.cache.forEach(g => {
        g.channels.cache.forEach(channel => {
            if (channel.type === ChannelType.GuildVoice) {
                channel.members.forEach(member => {
                    if (!member.user.bot && !voiceJoinTimes[member.id]) {
                        voiceJoinTimes[member.id] = Date.now();
                    }
                });
            }
        });
    });
    console.log('🎧 Synchronisation vocale automatique effectuée !');
});

// =========================================================
// MESSAGES TEXTUELS : ANTI-SPAM, PIÈGE ANTI-BOT, XP & PRÉFIXE !
// =========================================================
client.on('messageCreate', async message => {
    if (!message.guild || message.author.bot) return;

    // Anti-spam
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
        const userId = message.author.id;
        const now = Date.now();
        if (!userSpamLog[userId]) userSpamLog[userId] = [];
        userSpamLog[userId].push(now);
        userSpamLog[userId] = userSpamLog[userId].filter(ts => now - ts < 4000);

        if (userSpamLog[userId].length >= 5) {
            userSpamLog[userId] = [];
            await message.delete().catch(() => {});
            const warningMsg = await message.channel.send(`🚨 ${message.author}, calme-toi sur le spam !`);
            setTimeout(() => warningMsg.delete().catch(() => {}), 5000);
            return;
        }
    }

    // Piège anti-bot
    if (message.channel.id === SALON_PIEGE_ID && message.author.id !== TON_ID_DISCORD) {
        try {
            await message.delete().catch(() => {});
            await message.guild.members.ban(message.author.id, { reason: 'Piège anti-bot déclenché.' });
        } catch (error) {
            console.error('Erreur ban anti-bot :', error);
        }
        return;
    }

    // XP & messages
    const userData = await getUserData(message.author.id);
    let newMessages = (userData.messages || 0) + 1;
    let newXp = (userData.xp || 0) + (Math.floor(Math.random() * 3) + 2);
    let newLevel = userData.level || 1;
    const xpNeeded = newLevel * newLevel * 50;

    if (newXp >= xpNeeded) {
        newXp -= xpNeeded;
        newLevel += 1;
        await updateLevelRole(message.member, newLevel);
        message.channel.send(`🏆 GG ${message.author}, tu passes au **niveau ${newLevel}** ! ⚡`).catch(() => {});
    }

    if (statsCollection) {
        await statsCollection.updateOne(
            { userId: message.author.id },
            { $set: { messages: newMessages, xp: newXp, level: newLevel } },
            { upsert: true }
        );
    }

    // Compatibilité commandes préfixées rapides (!addonepoint, !point, !dire, s?u, s?topmsg, s?topvoc)
    const args = message.content.trim().split(/ +/);
    const cmd = args[0].toLowerCase();

    if (cmd === '!addonepoint') {
        if (message.author.id !== TON_ID_DISCORD) return message.reply('⛔ Réservé au créateur.');
        const target = message.mentions.members.first();
        if (!target) return message.reply('Utilisation : `!addonepoint @membre`');
        const targetData = await getUserData(target.id);
        const nextPoints = (targetData.points || 0) + 1;
        if (statsCollection) {
            await statsCollection.updateOne({ userId: target.id }, { $set: { points: nextPoints } }, { upsert: true });
        }
        return message.channel.send(`⭐ +1 point ajouté à **${target.user.username}** (Total : **${nextPoints}**).`);
    }

    if (cmd === '!point') {
        const target = message.mentions.members.first() || message.member;
        const targetData = await getUserData(target.id);
        return message.channel.send(`⭐ **${target.user.username}** possède **${targetData.points || 0}** point(s).`);
    }

    if (cmd === '!dire') {
        const text = args.slice(1).join(' ');
        if (!text) return;
        await message.delete().catch(() => {});
        return message.channel.send(text);
    }

    if (cmd === 's?u') {
        const target = message.mentions.members.first() || message.member;
        const stats = await getUserData(target.id);
        let totalMinutes = stats.voiceTime || 0;
        if (voiceJoinTimes[target.id]) totalMinutes += Math.floor((Date.now() - voiceJoinTimes[target.id]) / 60000);
        const embed = new EmbedBuilder()
            .setTitle(`👾 Statistiques de ${target.user.username}`)
            .setColor('#00FF7F')
            .addFields(
                { name: '💬 Messages', value: `${stats.messages || 0}`, inline: true },
                { name: '🎙️ Temps vocal', value: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`, inline: true }
            )
            .setThumbnail(target.user.displayAvatarURL());
        return message.channel.send({ embeds: [embed] });
    }

    if (cmd === 's?topmsg' && statsCollection) {
        const rows = await statsCollection.find().sort({ messages: -1 }).limit(10).toArray();
        if (!rows.length) return message.channel.send('Aucune donnée.');
        const desc = rows.map((d, i) => `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`} <@${d.userId}> — **${d.messages || 0}** messages`).join('\n');
        return message.channel.send({ embeds: [new EmbedBuilder().setTitle('🏆 Top 10 — Messages').setColor('#F1C40F').setDescription(desc)] });
    }

    if (cmd === 's?topvoc' && statsCollection) {
        const rows = await statsCollection.find().sort({ voiceTime: -1 }).limit(10).toArray();
        if (!rows.length) return message.channel.send('Aucune donnée.');
        const desc = rows.map((d, i) => `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`} <@${d.userId}> — **${Math.floor((d.voiceTime || 0) / 60)}h ${(d.voiceTime || 0) % 60}m**`).join('\n');
        return message.channel.send({ embeds: [new EmbedBuilder().setTitle('🎙️ Top 10 — Temps Vocal').setColor('#9B59B6').setDescription(desc)] });
    }
});

// =========================================================
// INTERACTIONS : SLASH COMMANDS, BOUTONS & MENUS
// =========================================================
client.on('interactionCreate', async interaction => {
    if (interaction.isChatInputCommand()) {
        const { commandName, options, member, guild, channel } = interaction;

        if (commandName === 'help') {
            const embedHelp = new EmbedBuilder()
                .setTitle('🎮 Liste des commandes — Kayo')
                .setDescription('Commandes disponibles en Slash Commands `/` (et raccourcis `!point`, `!addonepoint`, `s?u`) :')
                .setColor('#FF4500')
                .addFields(
                    { name: '👑 Créateur', value: '`/setlevel` • `/addonepoint`' },
                    { name: '🛡️ Modération', value: '`/clear` • `/ban` • `/warn` • `/listwarns` • `/delwarn` • `/sync` • `/syncvoc`' },
                    { name: '⚙️ Setup', value: '`/ticket-setup` • `/roles-setup`' },
                    { name: '💬 Général', value: '`/help` • `/level` • `/point` • `/dire` • `/stats` • `/topmsg` • `/topvoc`' }
                )
                .setFooter({ text: 'Bot Kayo ⚡' });
            return interaction.reply({ embeds: [embedHelp], flags: 64 });
        }

        if (commandName === 'dire') {
            const texte = options.getString('texte');
            await interaction.reply({ content: 'Message envoyé !', flags: 64 });
            await interaction.deleteReply().catch(() => {});
            return channel.send(texte);
        }

        if (commandName === 'sync') {
            if (!canUseModCommands(member)) return interaction.reply({ content: 'Tu n\'as pas la permission !', flags: 64 });
            await interaction.reply({ content: '⏳ Synchronisation des messages en cours...' });
            try {
                const textChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildText);
                const messageCounts = {};
                for (const [, ch] of textChannels) {
                    let lastId = null;
                    let fetched;
                    do {
                        const opts = { limit: 100 };
                        if (lastId) opts.before = lastId;
                        fetched = await ch.messages.fetch(opts).catch(() => null);
                        if (!fetched || fetched.size === 0) break;
                        fetched.forEach(msg => {
                            if (!msg.author.bot) messageCounts[msg.author.id] = (messageCounts[msg.author.id] || 0) + 1;
                        });
                        lastId = fetched.last().id;
                    } while (fetched.size >= 100);
                }
                for (const [userId, count] of Object.entries(messageCounts)) {
                    if (statsCollection) await statsCollection.updateOne({ userId }, { $set: { messages: count } }, { upsert: true });
                }
                return interaction.editReply('🟢 Synchronisation terminée !');
            } catch (e) {
                console.error(e);
                return interaction.editReply('🛑 Erreur lors de la synchronisation.');
            }
        }

        if (commandName === 'syncvoc') {
            if (!canUseModCommands(member)) return interaction.reply({ content: 'Tu n\'as pas la permission !', flags: 64 });
            let count = 0;
            guild.channels.cache.forEach(ch => {
                if (ch.type === ChannelType.GuildVoice) {
                    ch.members.forEach(m => {
                        if (!m.user.bot) {
                            voiceJoinTimes[m.id] = Date.now();
                            count++;
                        }
                    });
                }
            });
            return interaction.reply({ content: `🟢 **${count}** membre(s) synchronisé(s) en vocal.`, flags: 64 });
        }

        if (commandName === 'ticket-setup') {
            if (!member.permissions.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({ content: 'Permissions insuffisantes.', flags: 64 });
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('create_ticket').setLabel('🎫 Créer un ticket').setStyle(ButtonStyle.Primary)
            );
            const embed = new EmbedBuilder().setTitle('🎫 Support & Tickets Kayo').setDescription('Clique sur le bouton pour ouvrir un ticket privé.').setColor('#FF4500');
            await channel.send({ embeds: [embed], components: [row] });
            return interaction.reply({ content: 'Panneau créé !', flags: 64 });
        }

        if (commandName === 'roles-setup') {
            if (!member.permissions.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({ content: 'Permissions insuffisantes.', flags: 64 });
            const row = new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('select_color_role')
                    .setPlaceholder('🎯 Choisis ta couleur...')
                    .addOptions([
                        { label: 'Bleu', value: 'Bleu', description: 'Rôle couleur Bleu' },
                        { label: 'Rouge', value: 'Rouge', description: 'Rôle couleur Rouge' },
                        { label: 'Vert', value: 'Vert', description: 'Rôle couleur Vert' },
                        { label: 'Violet', value: 'Violet', description: 'Rôle couleur Violet' },
                        { label: 'Rose', value: 'Rose', description: 'Rôle couleur Rose' }
                    ])
            );
            const embed = new EmbedBuilder().setTitle('🎯 Rôles de couleur Kayo').setDescription('Sélectionne une couleur dans le menu.').setColor('#FF4500');
            await channel.send({ embeds: [embed], components: [row] });
            return interaction.reply({ content: 'Menu créé !', flags: 64 });
        }

        if (commandName === 'level') {
            const target = options.getMember('membre') || member;
            const data = await getUserData(target.id);
            const needed = (data.level || 1) * (data.level || 1) * 50;
            const embed = new EmbedBuilder()
                .setTitle(`⚡ Niveau de ${target.user.username}`)
                .setColor('#FF4500')
                .addFields(
                    { name: '📈 Niveau', value: `${data.level || 1}`, inline: true },
                    { name: '✨ XP', value: `${data.xp || 0} / ${needed}`, inline: true }
                )
                .setThumbnail(target.user.displayAvatarURL());
            return interaction.reply({ embeds: [embed] });
        }

        if (commandName === 'setlevel') {
            if (member.id !== TON_ID_DISCORD) return interaction.reply({ content: 'Réservé au créateur !', flags: 64 });
            const target = options.getMember('membre');
            const newLevel = options.getInteger('niveau');
            if (statsCollection) await statsCollection.updateOne({ userId: target.id }, { $set: { level: newLevel, xp: 0 } }, { upsert: true });
            await updateLevelRole(target, newLevel);
            return interaction.reply({ content: `⚡ Niveau de ${target} défini à **${newLevel}** !` });
        }

        if (commandName === 'addonepoint') {
            if (member.id !== TON_ID_DISCORD) return interaction.reply({ content: 'Réservé au créateur !', flags: 64 });
            const target = options.getMember('membre');
            const data = await getUserData(target.id);
            const nextPoints = (data.points || 0) + 1;
            if (statsCollection) await statsCollection.updateOne({ userId: target.id }, { $set: { points: nextPoints } }, { upsert: true });
            return interaction.reply({ content: `⭐ +1 point pour ${target} (Total : **${nextPoints}**).` });
        }

        if (commandName === 'point') {
            const target = options.getMember('membre') || member;
            const data = await getUserData(target.id);
            return interaction.reply({ content: `⭐ **${target.user.username}** a **${data.points || 0}** point(s).` });
        }

        if (commandName === 'clear') {
            if (!canUseModCommands(member)) return interaction.reply({ content: 'Tu n\'as pas la permission !', flags: 64 });
            const count = options.getInteger('nombre');
            try {
                const deleted = await channel.bulkDelete(count, true);
                return interaction.reply({ content: `🧼 **${deleted.size}** messages supprimés !`, flags: 64 });
            } catch {
                return interaction.reply({ content: 'Erreur : messages de plus de 14 jours impossibles à supprimer.', flags: 64 });
            }
        }

        if (commandName === 'ban') {
            if (!member.permissions.has(PermissionsBitField.Flags.BanMembers)) return interaction.reply({ content: 'Permissions insuffisantes.', flags: 64 });
            const target = options.getMember('membre');
            const reason = options.getString('raison') || 'Aucune raison';
            try {
                await target.ban({ reason });
                return interaction.reply({ content: `⚔️ **${target.user.tag}** banni. Raison : *${reason}*` });
            } catch {
                return interaction.reply({ content: 'Impossible de bannir ce membre.', flags: 64 });
            }
        }

        if (commandName === 'warn') {
            if (!canUseModCommands(member)) return interaction.reply({ content: 'Tu n\'as pas la permission !', flags: 64 });
            const target = options.getMember('membre');
            const reason = options.getString('raison') || 'Aucune raison';
            let totalWarns = 1;
            if (warnsCollection) {
                await warnsCollection.insertOne({ userId: target.id, reason, moderator: member.user.tag, date: new Date() });
                totalWarns = await warnsCollection.countDocuments({ userId: target.id });
            }
            await interaction.reply({ content: `🔥 **${target}** averti (**${totalWarns}/3**). Raison : *${reason}*` });

            if (totalWarns >= 3) {
                const rowAction = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`ban_yes_${target.id}`).setLabel('⚔️ Oui, bannir').setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId(`ban_no_${target.id}`).setLabel('🛑 Ignorer').setStyle(ButtonStyle.Secondary)
                );
                await channel.send({ content: `<@${TON_ID_DISCORD}> 🚨 **Alerte** : ${target.user.tag} a atteint 3 warns !`, components: [rowAction] });
            }
            return;
        }

        if (commandName === 'listwarns') {
            if (!canUseModCommands(member)) return interaction.reply({ content: 'Tu n\'as pas la permission !', flags: 64 });
            const target = options.getMember('membre') || member;
            const rows = warnsCollection ? await warnsCollection.find({ userId: target.id }).toArray() : [];
            if (!rows.length) return interaction.reply({ content: `🟢 **${target.user.username}** a un casier vierge.`, flags: 64 });
            const list = rows.map((w, i) => `**#${i + 1}** — *${w.reason}*`).join('\n');
            return interaction.reply({ embeds: [new EmbedBuilder().setTitle(`📜 Warns de ${target.user.username}`).setDescription(list).setColor('#FFA500')] });
        }

        if (commandName === 'delwarn') {
            if (!canUseModCommands(member)) return interaction.reply({ content: 'Tu n\'as pas la permission !', flags: 64 });
            const target = options.getMember('membre');
            const warnIndex = options.getInteger('numero');
            const rows = warnsCollection ? await warnsCollection.find({ userId: target.id }).toArray() : [];
            if (!rows[warnIndex - 1]) return interaction.reply({ content: 'Avertissement introuvable.', flags: 64 });
            await warnsCollection.deleteOne({ _id: rows[warnIndex - 1]._id });
            return interaction.reply({ content: `🟢 Warn n°${warnIndex} supprimé pour **${target.user.username}**.` });
        }

        if (commandName === 'stats') {
            const target = options.getMember('membre') || member;
            const stats = await getUserData(target.id);
            let totalMinutes = stats.voiceTime || 0;
            if (voiceJoinTimes[target.id]) totalMinutes += Math.floor((Date.now() - voiceJoinTimes[target.id]) / 60000);
            const embed = new EmbedBuilder()
                .setTitle(`👾 Statistiques de ${target.user.username}`)
                .setColor('#00FF7F')
                .addFields(
                    { name: '💬 Messages', value: `${stats.messages || 0}`, inline: true },
                    { name: '🎙️ Temps vocal', value: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`, inline: true }
                )
                .setThumbnail(target.user.displayAvatarURL());
            return interaction.reply({ embeds: [embed] });
        }

        if (commandName === 'topmsg' && statsCollection) {
            const rows = await statsCollection.find().sort({ messages: -1 }).limit(10).toArray();
            if (!rows.length) return interaction.reply({ content: 'Aucune donnée.', flags: 64 });
            const desc = rows.map((d, i) => `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`} <@${d.userId}> — **${d.messages || 0}** messages`).join('\n');
            return interaction.reply({ embeds: [new EmbedBuilder().setTitle('🏆 Top 10 — Messages').setColor('#F1C40F').setDescription(desc)] });
        }

        if (commandName === 'topvoc' && statsCollection) {
            const rows = await statsCollection.find().sort({ voiceTime: -1 }).limit(10).toArray();
            if (!rows.length) return interaction.reply({ content: 'Aucune donnée.', flags: 64 });
            const desc = rows.map((d, i) => `${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`} <@${d.userId}> — **${Math.floor((d.voiceTime || 0) / 60)}h ${(d.voiceTime || 0) % 60}m**`).join('\n');
            return interaction.reply({ embeds: [new EmbedBuilder().setTitle('🎙️ Top 10 — Temps Vocal').setColor('#9B59B6').setDescription(desc)] });
        }
    }

    // Boutons ban 3 warns
    if (interaction.isButton() && (interaction.customId.startsWith('ban_yes_') || interaction.customId.startsWith('ban_no_'))) {
        if (interaction.user.id !== TON_ID_DISCORD) return interaction.reply({ content: 'Réservé au créateur !', flags: 64 });
        const targetId = interaction.customId.split('_')[2];
        if (interaction.customId.startsWith('ban_yes_')) {
            try {
                await interaction.guild.members.ban(targetId, { reason: 'Atteint 3 avertissements.' });
                await interaction.update({ content: '⚔️ Membre banni.', components: [] });
            } catch {
                await interaction.reply({ content: 'Erreur de bannissement.', flags: 64 });
            }
        } else {
            await interaction.update({ content: '🛑 Alerte ignorée.', components: [] });
        }
        return;
    }

    // Ticket
    if (interaction.isButton() && interaction.customId === 'create_ticket') {
        const guild = interaction.guild;
        const channelName = `ticket-${interaction.user.username}`.toLowerCase();
        if (guild.channels.cache.find(c => c.name === channelName)) {
            return interaction.reply({ content: 'Tu as déjà un ticket ouvert !', flags: 64 });
        }
        const channel = await guild.channels.create({
            name: channelName,
            type: ChannelType.GuildText,
            permissionOverwrites: [
                { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
                { id: interaction.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages] },
                { id: ROLE_MOD_ID, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ManageChannels] }
            ]
        });
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('close_ticket').setLabel('🔒 Fermer le ticket').setStyle(ButtonStyle.Danger)
        );
        await channel.send({ content: `🎮 Bonjour ${interaction.user}, un modérateur de **Kayo** va t'aider.`, components: [row] });
        return interaction.reply({ content: `🎫 Ticket créé : ${channel}`, flags: 64 });
    }

    if (interaction.isButton() && interaction.customId === 'close_ticket') {
        const isOwner = interaction.user.id === TON_ID_DISCORD;
        const isMod = interaction.member.roles.cache.has(ROLE_MOD_ID);
        if (!isOwner && !isMod) return interaction.reply({ content: 'Pas la permission !', flags: 64 });
        await interaction.reply({ content: 'Fermeture du ticket dans 3 secondes...' });
        setTimeout(() => interaction.channel.delete().catch(() => {}), 3000);
        return;
    }

    // Rôles couleur
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_color_role') {
        await interaction.deferReply({ flags: 64 });
        const selectedRoleName = interaction.values[0];
        const role = interaction.guild.roles.cache.find(r => r.name === selectedRoleName);
        if (!role) return interaction.editReply({ content: `Le rôle **${selectedRoleName}** n'existe pas.` });

        const colorRoles = ['Rose', 'Bleu', 'Rouge', 'Vert', 'Violet'];
        const rolesToRemove = interaction.member.roles.cache.filter(r => colorRoles.includes(r.name));
        if (rolesToRemove.size > 0) await interaction.member.roles.remove(rolesToRemove).catch(() => {});

        try {
            await interaction.member.roles.add(role);
            return interaction.editReply({ content: `⚡ Rôle **${role.name}** attribué !` });
        } catch {
            return interaction.editReply({ content: 'Erreur : vérifie la hiérarchie des rôles de **Kayo**.' });
        }
    }
});

// =========================================================
// SUIVI VOCAL, BIENVENUE & BOOSTS
// =========================================================
client.on('voiceStateUpdate', async (oldState, newState) => {
    const member = newState.member || oldState.member;
    if (!member || member.user.bot) return;
    const userId = member.id;
    const now = Date.now();

    if (!oldState.channelId && newState.channelId) {
        voiceJoinTimes[userId] = now;
    } else if (oldState.channelId && !newState.channelId && voiceJoinTimes[userId]) {
        const minutes = Math.floor((now - voiceJoinTimes[userId]) / 60000);
        delete voiceJoinTimes[userId];
        if (minutes > 0 && statsCollection) {
            await statsCollection.updateOne({ userId }, { $inc: { voiceTime: minutes } }, { upsert: true }).catch(() => {});
        }
    }
});

client.on('guildMemberAdd', async member => {
    const welcomeChannel = member.guild.channels.cache.find(c => c.name === WELCOME_CHANNEL_NAME);
    if (!welcomeChannel) return;
    const embed = new EmbedBuilder()
        .setTitle('👾 Nouveau joueur dans l\'arène !')
        .setDescription(`🎮 Bienvenue sur **IXY CORP**, ${member} !`)
        .setColor('#FF4500')
        .setThumbnail(member.user.displayAvatarURL())
        .setTimestamp();
    await welcomeChannel.send({ embeds: [embed] }).catch(() => {});
});

client.on('guildMemberUpdate', async (oldMember, newMember) => {
    if (!oldMember.premiumSince && newMember.premiumSince) {
        const boostChannel = newMember.guild.channels.cache.get(BOOST_CHANNEL_ID);
        if (!boostChannel) return;
        const embed = new EmbedBuilder()
            .setTitle('🚀 Boost sur Kayo !')
            .setDescription(`⚡ Merci ${newMember} pour le boost sur **Kayo** !`)
            .setColor('#FF4500')
            .setTimestamp();
        await boostChannel.send({ embeds: [embed] }).catch(() => {});
    }
});

client.login(process.env.DISCORD_TOKEN);
