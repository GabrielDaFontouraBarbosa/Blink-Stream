// Amizade no banco de verdade: amigo pelo servidor do Discord, desfazer que
// não volta sozinho, recusa que vale e pedido novo depois de desfazer.
// O Discord é simulado (um bot que diz quem está no servidor).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { skipReason, uniqueUser } from './helpers.js';

test('amigos do Discord: entram sozinhos, e quem foi removido não volta', { skip: skipReason, timeout: 60000 }, async () => {
  process.env.BETTER_AUTH_SECRET ||= 'e2e-secret-0123456789abcdef0123456789abcdef';
  const { runMigrations, pool, db, schema } = await import('../../server/src/db/index.js');
  const friends = await import('../../server/src/friends.js');
  const { createDiscordFriends } = await import('../../server/src/discord-friends.js');
  const { linkedAccounts } = await import('../../server/src/discord.js');
  await runMigrations();

  async function person(discordId) {
    const username = uniqueUser('frd');
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, name: username, email: `${username}@t.dev`, username });
    if (discordId) await db.insert(schema.account).values({ id: crypto.randomUUID(), accountId: discordId, providerId: 'discord', userId: id });
    return { id, username };
  }
  const guild = new Set();
  const inGuild = async () => { const d = crypto.randomUUID(); guild.add(d); return person(d); };
  // Sem memória entre chamadas: cada sync é uma visita nova.
  const sync = (id) => createDiscordFriends({
    linkedAccounts, befriend: friends.befriend,
    getBot: () => ({ isReady: () => true, isMember: async (d) => guild.has(d) }),
  })(id);

  try {
    const a = await inGuild();
    const b = await inGuild();
    const outsider = await person(crypto.randomUUID());
    const unlinked = await person(null);

    assert.ok((await sync(a.id)).includes(b.id));
    assert.equal(await friends.areFriends(a.id, b.id), true);
    assert.equal(await friends.areFriends(a.id, outsider.id), false);
    assert.equal(await friends.areFriends(a.id, unlinked.id), false);
    assert.equal((await sync(b.id)).includes(a.id), false, 'já eram amigos: nada novo');

    // Desfez: some das duas listas e o Discord não refaz.
    assert.ok(await friends.removeFriend(b.id, a.id));
    await sync(a.id);
    await sync(b.id);
    assert.equal(await friends.areFriends(a.id, b.id), false);
    assert.equal(await friends.getFriendship(a.id, b.id), null);
    assert.equal((await friends.listFor(a.id)).friends.length, 0);

    // Pedido novo depois de desfazer funciona, dos dois lados.
    assert.equal((await friends.requestFriend(b.id, a.username)).code, 'requested');
    const [req] = (await friends.listFor(a.id)).incoming;
    assert.equal(req.user.id, b.id);
    assert.ok(await friends.acceptRequest(a.id, req.requestId));
    assert.equal(await friends.areFriends(a.id, b.id), true);

    // Pedido pendente entre gente do mesmo servidor: aceito sozinho.
    const c = await inGuild();
    await friends.requestFriend(c.id, a.username);
    await sync(a.id);
    assert.equal(await friends.areFriends(a.id, c.id), true);

    // Recusado: continua recusado. Cancelado por quem mandou: some.
    const d = await inGuild();
    await friends.requestFriend(d.id, a.username);
    const pending = (await friends.listFor(a.id)).incoming.find((r) => r.user.id === d.id);
    assert.ok(await friends.dropRequest(a.id, pending.requestId));
    await sync(a.id);
    assert.equal(await friends.areFriends(a.id, d.id), false);
    const out = await friends.requestFriend(unlinked.id, a.username);
    assert.ok(await friends.dropRequest(unlinked.id, out.friendship.id));
    assert.equal(await friends.dropRequest(outsider.id, out.friendship.id), null);
  } finally {
    await pool.end();
  }
});
