// Amigos do Discord que aparecem sozinhos no Blink.
//
// A lista de amigos de verdade do Discord (escopo `relationships.read`) só é
// liberada com aprovação deles, pelo Social SDK:
// https://docs.discord.com/developers/platform/oauth2-and-permissions
// O que dá sem aprovação: duas pessoas que conectaram o Discord ao Blink e
// estão no MESMO servidor do bot viram amigas, sem pedido. Quem desfizer a
// amizade não volta sozinho (friends.js, status 'removed').
//
// Sem banco nem Discord aqui: tudo entra por parâmetro (testado em
// tests/unit/discord-friends.test.js).

const RESYNC_MS = 5 * 60_000;     // a mesma pessoa, no máximo uma vez a cada 5 min
const MEMBER_TTL_MS = 10 * 60_000; // "está no servidor?" vale por 10 min
const MAX_PEOPLE = 100;           // cada checagem nova é uma chamada ao Discord

export function createDiscordFriends({
  linkedAccounts,           // async () => [{ userId, discordId }]
  getBot,                   // () => bot com isReady() e isMember(discordId)
  befriend,                 // async (a, b) => virou amigo agora?
  onFriends = () => {},     // (userId, [ids novos])
  waitMs = 60_000, pollMs = 2_000,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => Date.now(),
}) {
  const members = new Map(); // discordId → { in, at }
  const synced = new Map();  // userId → quando
  const running = new Map(); // userId → promessa em andamento

  // true / false, ou null quando o Discord não respondeu (não guarda).
  async function isMember(discordId) {
    const hit = members.get(discordId);
    if (hit && now() - hit.at < MEMBER_TTL_MS) return hit.in;
    const r = await getBot()?.isMember(discordId) ?? null;
    if (r !== null) members.set(discordId, { in: r, at: now() });
    return r;
  }

  async function run(userId) {
    const all = await linkedAccounts();
    const me = all.find((a) => a.userId === userId);
    if (!me) return [];
    // No Render grátis o bot loga segundos depois de a página abrir.
    for (let waited = 0; !getBot()?.isReady() && waited < waitMs; waited += pollMs) await sleep(pollMs);
    if (!getBot()?.isReady()) return [];

    const mine = await isMember(me.discordId);
    if (mine === null) return [];
    synced.set(userId, now());
    if (!mine) return [];

    const added = [];
    for (const other of all.filter((a) => a.userId !== userId).slice(0, MAX_PEOPLE)) {
      if (await isMember(other.discordId) && await befriend(userId, other.userId)) added.push(other.userId);
    }
    if (added.length) onFriends(userId, added);
    return added;
  }

  return function sync(userId) {
    if (running.has(userId)) return running.get(userId);
    if (now() - (synced.get(userId) ?? -Infinity) < RESYNC_MS) return Promise.resolve([]);
    const p = run(userId).finally(() => running.delete(userId));
    running.set(userId, p);
    return p;
  };
}
