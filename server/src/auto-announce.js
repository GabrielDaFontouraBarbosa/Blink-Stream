// Anúncio da live no Discord: pelo botão "Mandar no Discord" e sozinho, quando
// a pessoa abre a sala com "Avisar no Discord" marcado. O bot posta no canal
// de lives (DISCORD_LIVE_CHANNEL_ID) em nome da conta do Discord vinculada.
// Sem DOM nem banco: as dependências entram por parâmetro (testes em
// tests/unit/auto-announce.test.js).

export const ANNOUNCE_ERRORS = {
  not_live: [409, 'Você não está transmitindo agora.'],
  not_linked: [400, 'Conecte sua conta do Discord primeiro.'],
  bot_offline: [503, 'O bot do Discord está desligado agora.'],
  no_channel: [503, 'O canal de lives do Discord não está configurado.'],
  not_member: [403, 'Sua conta do Discord não está no servidor das lives.'],
  no_permission: [503, 'O bot não tem permissão pra postar no canal de lives.'],
};

export function announceMessage(code) {
  return ANNOUNCE_ERRORS[code]?.[1] ?? 'Não deu pra avisar no Discord agora.';
}

// Quanto esperar o bot ficar pronto. No Render grátis o serviço acorda com a
// primeira visita: a página carrega antes de o bot terminar o login no
// Discord. Antes, o anúncio desistia na hora e a live não era avisada.
export const BOT_WAIT_MS = 60_000;
const BOT_POLL_MS = 2_000;

// Sem bot nenhum (DISCORD_TOKEN ausente) ou sem Discord vinculado: não avisa
// nada. Com bot ainda ligando: espera até BOT_WAIT_MS e, se não der, conta
// pro host o motivo. O resultado vai pro host como 'discord-announced'.
export function createAutoAnnounce({
  discordIdOf, getBot, send,
  botEnabled = () => !!getBot(), // DISCORD_TOKEN definido (o bot pode ainda nem ter subido)
  isOpen = () => true,
  waitMs = BOT_WAIT_MS, pollMs = BOT_POLL_MS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  return async function autoAnnounce({ user, code, ws }) {
    if (!botEnabled()) return { skipped: 'bot' };
    const discordUserId = await discordIdOf(user.id);
    if (!discordUserId) return { skipped: 'not_linked' };

    for (let waited = 0; !getBot()?.canAnnounce() && waited < waitMs; waited += pollMs) {
      await sleep(pollMs);
      if (!isOpen(code)) return { skipped: 'closed' }; // a live acabou enquanto esperava
    }
    const bot = getBot();
    if (!bot) {
      send(ws, { type: 'discord-announced', ok: false, error: 'bot_offline', message: announceMessage('bot_offline') });
      return { ok: false, error: 'bot_offline' };
    }

    let r;
    try {
      // Bot ainda fora depois da espera: o announce() diz o motivo exato
      // (bot_offline ou no_channel) em vez de um silêncio.
      r = await bot.announce({ discordUserId, code });
    } catch (err) {
      console.warn('Mini Blink: anúncio automático falhou —', err.message);
      r = { ok: false, error: 'unknown' };
    }
    send(ws, r.ok
      ? { type: 'discord-announced', ok: true, already: !!r.already, channel: r.channel ?? null }
      : { type: 'discord-announced', ok: false, error: r.error, message: announceMessage(r.error) });
    return r;
  };
}
