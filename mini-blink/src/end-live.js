// Encerrar o anúncio de uma live: trocar a mensagem para "live encerrada" e
// parar de acompanhar a sala.
//
// Só esquece o anúncio quando a edição deu certo, quando a mensagem ou o
// canal não existem mais, ou depois de MAX_END_ATTEMPTS tentativas. Um erro
// passageiro (rede, Discord fora do ar) deixa o anúncio marcado `ending` para
// a próxima checagem tentar de novo, em vez de ficar "ao vivo" para sempre.

// Códigos da API do Discord: 10003 Unknown Channel, 10008 Unknown Message.
const GONE = new Set([10003, 10008]);
export const MAX_END_ATTEMPTS = 10;

export function createEndLive({ store, editEnded, log = console.warn }) {
  return async function endLive(live) {
    try {
      await editEnded(live);
    } catch (err) {
      const attempts = (live.endAttempts || 0) + 1;
      if (!GONE.has(err?.code) && attempts < MAX_END_ATTEMPTS) {
        log(`Não consegui atualizar o anúncio ${live.messageId} (tentativa ${attempts}/${MAX_END_ATTEMPTS}), tento de novo: ${err.message}`);
        store.update(live.messageId, { ending: true, endAttempts: attempts });
        return false;
      }
      log(`Anúncio ${live.messageId} esquecido: ${err.message}`);
    }
    store.remove(live.messageId);
    return true;
  };
}
