// Relógio do relay sem MediaStreamTrackProcessor (Firefox, Safari): o
// navegador segura timers da página com a aba em segundo plano (o host está
// no jogo, não no Blink), mas não os de um Worker. Manda um "tique" por quadro.
let timer = null;
self.onmessage = (e) => {
  clearInterval(timer);
  const fps = Number(e.data?.fps) || 30;
  timer = setInterval(() => self.postMessage(0), Math.round(1000 / fps));
};
