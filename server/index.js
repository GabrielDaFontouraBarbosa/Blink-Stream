// Blink — processo único: página (public/), API (/api/*), auth (Better Auth)
// e sinalização WebRTC por WebSocket, tudo na mesma porta.
//
// Rodar local: cp .env.example .env (na raiz), ajuste DATABASE_URL, e
//   cd server && npm install && npm run dev

import http from 'node:http';
import { config } from './src/config.js';
import { runMigrations, pool } from './src/db/index.js';
import { createApp } from './src/app.js';
import { attachSignaling, isRoomOpen, originAllowed } from './src/signaling.js';
import { attachRelay } from './src/relay.js';
import { closeDanglingStreams } from './src/hub.js';
import { getBot, startMiniBot, stopMiniBot } from './src/minibot.js';
import { createAutoAnnounce } from './src/auto-announce.js';
import { createDiscordFriends } from './src/discord-friends.js';
import { autoFriendsEnabled, discordIdOf, linkedAccounts } from './src/discord.js';
import { befriend } from './src/friends.js';
import { friendsChanged, send, sendToUser } from './src/hub.js';

await runMigrations();
await closeDanglingStreams();

const syncDiscordFriends = autoFriendsEnabled()
  ? createDiscordFriends({
    linkedAccounts, getBot, befriend,
    onFriends(userId, ids) {
      friendsChanged(userId, ...ids);
      sendToUser(userId, { type: 'discord-friends', added: ids.length });
    },
  })
  : null;

const server = http.createServer(createApp());
const wss = attachSignaling(server, {
  onRoomCreated: createAutoAnnounce({
    discordIdOf, getBot, send,
    botEnabled: () => !!process.env.DISCORD_TOKEN,
    isOpen: isRoomOpen,
  }),
  onIdentify: syncDiscordFriends && ((user) => syncDiscordFriends(user.id)),
});
const relay = attachRelay(server, { originAllowed });

server.listen(config.port, () => {
  console.log(`⚡ Blink rodando em ${config.publicUrl} (porta ${config.port})`);
  startMiniBot(); // só liga se DISCORD_TOKEN estiver definido
});

// Railway manda SIGTERM no redeploy: fecha tudo com calma.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`${sig} — encerrando…`);
    wss.close();
    relay.close();
    stopMiniBot();
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
