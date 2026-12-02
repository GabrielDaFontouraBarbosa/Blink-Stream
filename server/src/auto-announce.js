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

// Quem não vinculou o Discord, ou bot sem canal: não avisa nada (a caixa nem
// aparece pra essa pessoa). O resultado vai pro host como 'discord-announced'.
export function createAutoAnnounce({ discordIdOf, getBot, send }) {
  return async function autoAnnounce({ user, code, ws }) {
    const bot = getBot();
    if (!bot?.canAnnounce()) return { skipped: 'bot' };
    const discordUserId = await discordIdOf(user.id);
    if (!discordUserId) return { skipped: 'not_linked' };
    let r;
    try {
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
