// /live só anuncia a própria sala: quem manda o comando tem de ser a conta do
// Discord vinculada à conta do Blink que abriu a sala.
//
// `owner` vem do Blink (/api/discord/owner/:code): { open, discordId } ou
// null quando não deu para perguntar. Sem resposta, não posta: o anúncio
// sairia em nome de alguém sem prova de que a sala é dele.

export function liveOwnerCheck(owner, discordUserId) {
  if (!owner) return 'unknown';
  if (!owner.open) return 'closed';
  if (!owner.discordId) return 'host_not_linked';
  return owner.discordId === discordUserId ? 'ok' : 'not_yours';
}

export function liveOwnerMessage(result, code) {
  switch (result) {
    case 'closed': return `A sala \`${code}\` não está no ar. Comece a transmitir no Blink e mande o comando de novo.`;
    case 'not_yours': return `A sala \`${code}\` é de outra pessoa. O \`/live\` só anuncia a sua própria live.`;
    case 'host_not_linked': return 'Para anunciar com o `/live`, vincule o Discord no Blink (clique na sua foto → Conectar Discord) e mande de novo.';
    case 'unknown': return 'Não consegui confirmar com o Blink de quem é a sala. Tenta de novo em instantes.';
    default: return null;
  }
}
