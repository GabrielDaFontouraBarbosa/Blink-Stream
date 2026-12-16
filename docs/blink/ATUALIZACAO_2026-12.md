# Blink · Atualização de dezembro/2026 (pesquisa, mudanças e próximo passo)

Documento para a próxima sessão do Claude: o Gabriel cola o bloco da seção 5
e a sessão continua daqui. Branch: `claude/affectionate-gates-31tlf4`.

Pedido do Gabriel (16/12/2026): visual mais legal com bibliotecas; consertar
os problemas de navegador; o volume "buga" no modo janela e no aplicativo;
botão de volume na live igual ao Discord; botão de reiniciar a live; o
"Mandar no Discord" não manda o link sozinho.

---

## 1. Pesquisa (fonte primária de cada afirmação)

| Pergunta | Resposta | Fonte |
|---|---|---|
| Por que o volume "some" na janelinha da Activity? | A janelinha (PiP) do Discord é só imagem por padrão: nada recebe clique. `setConfig({ use_interactive_pip: true })` deixa interativa, **só no computador e na web** (não no celular). | `discord-api-docs`, `developers/developer-tools/embedded-app-sdk.mdx`, seção setConfig (lido pelo raw do GitHub) |
| O Discord avisa quando muda de modo? | Sim: evento `ACTIVITY_LAYOUT_MODE_UPDATE` (`0` focado, `1` PiP, `2` grade), sem escopo. | mesmo arquivo, LayoutModeTypeObject |
| O iframe pode ter o áudio suspenso? | Sim: iframe que deixa de ser desenhado pode ter o `AudioContext` suspenso; o `statechange` avisa; retomar pede gesto. | [explicação da Microsoft sobre pausar mídia em iframe](https://github.com/MicrosoftEdge/MSEdgeExplainers/blob/main/IframeMediaPause/iframe_media_pausing.md); [WebKit 281566](https://bugs.webkit.org/show_bug.cgi?id=281566) |
| Janela flutuante com controles próprios | Document Picture-in-Picture: Chrome/Edge 116+, Firefox 151+ no computador; Safari não tem. | [Chrome for Developers](https://developer.chrome.com/docs/web-platform/document-picture-in-picture); [caniuse](https://caniuse.com/mdn-api_documentpictureinpicture); [web.dev, maio/2026](https://web.dev/blog/web-platform-05-2026) |
| PiP comum pausa o vídeo ao fechar? | A especificação deixa o navegador decidir; Firefox pausa. O PiP comum não tem volume. | [W3C Picture-in-Picture](https://www.w3.org/TR/picture-in-picture/); [Mozilla 1667458](https://bugzilla.mozilla.org/show_bug.cgi?id=1667458) |
| `MediaStreamTrackProcessor` (relay pro Discord) | Firefox não tem; Safari 18+ só dentro de Worker; Chrome na página. | [caniuse](https://caniuse.com/mdn-api_mediastreamtrackprocessor); [Mozilla 1749532](https://bugzilla.mozilla.org/show_bug.cgi?id=1749532) |
| Bibliotecas de animação | Motion 15.0.3 (MIT, `animate` + molas via Web Animations) e AutoAnimate 0.11.0 (MIT). Empacotadas com esbuild só o que se usa: 13,5 KB e 10,5 KB. | `npm view`, bundle gerado por `scripts/vendor/build.mjs` |

Não confirmado na doc: se o Discord suspende o áudio ao ir para a
janelinha. O código trata os dois casos (suspende ou não).

---

## 2. O que mudou

**Discord: o aviso automático não saía.** Causa achada no código: a caixa
"Avisar no Discord" só aparecia se o bot já estivesse pronto quando a página
carregava. No Render grátis o serviço acorda com a visita e o bot loga
segundos depois: caixa escondida, sala aberta com `announce: false`.
Correção:
- a caixa depende de o bot existir (`/api/me` → `discord.bot`);
- o servidor espera até 60 s pelo bot (`server/src/auto-announce.js`) e,
  se não der, avisa o host do motivo;
- a mensagem do bot passa a ter o link no texto (`Assistir: <url>`) e no
  título do embed.

**Volume do navegador (igual Discord):**
- botão que abre o slider ao passar o mouse, de 0 a 200%;
- rodinha e setas mudam de 5 em 5;
- até 100% o som sai pelo `<video>`; acima disso, por um `GainNode`
  (`public/volume.js`, regra pura em `public/volume-plan.js`);
- `AudioContext` parado: volta para o `<video>` em vez de ficar mudo;
- iPhone (`video.volume` só leitura): o volume passa pelo ganho.

**Volume "bugando" na janela:**
- a janela flutuante leva o player inteiro (Document PiP), com volume;
- sem a API, cai no PiP comum;
- a live volta a tocar quando o navegador pausa (PiP fechado, tecla de
  mídia);
- "pausar" pela tecla de mídia vira mutar.

**Activity do Discord:**
- volume 0–200% salvo no aparelho;
- janelinha interativa;
- "Religar o som" aparece quando o Discord suspende o áudio, e qualquer
  toque religa;
- botão Recarregar;
- `AudioContext` a 48 kHz.

**Reiniciar:**
- host tem "Reiniciar live" (R): pede a tela de novo e reconecta todo
  mundo, mesma sala;
- quem assiste tem "Recarregar" (R).

**Navegadores:**
- relay pro Discord funciona sem `MediaStreamTrackProcessor`: vídeo por
  `VideoFrame` de um `<video>` escondido, relógio num Worker; áudio por
  AudioWorklet;
- celular sem captura de tela começa em Câmera e explica;
- Safari ganha a dica de áudio certa.

**Visual:**
- controles por cima do vídeo, que somem sozinhos;
- selo "Ao vivo" no player;
- tela cheia do player inteiro;
- AutoAnimate na lista "Assistindo agora" (agora por chave) e nos avisos;
- molas do Motion no selo, no som e nos ícones de recarregar;
- tudo some com "reduzir movimento".

---

## 3. Como foi verificado (aqui, Chromium do Playwright 1.63, Node 22)

- Unitários: `volume-plan` (6), `auto-announce` (7, 3 novos que falham
  com a regra antiga), mensagens do bot (link no texto).
- E2E novos, cada um com controle que falha sem a correção:
  - caixa do Discord com o bot "ligando";
  - volume 150% medido no sinal depois do ganho (0% = silêncio);
  - pausa do navegador;
  - janela flutuante com volume, que volta tocando;
  - recarregar;
  - reiniciar;
  - volume da Activity e áudio suspenso que volta;
  - relay sem `MediaStreamTrackProcessor`;
  - as bibliotecas animam, e com "reduzir movimento" não.
- CI: `npm run vendor -- --check` confere que `public/vendor/` bate com o
  `package.json`.

## 4. Não testado

- Discord de verdade: bot postando, janelinha interativa, suspensão do
  áudio no app desktop e no celular. Os testes simulam a suspensão com
  `ctx.suspend()`.
- Firefox e Safari reais: o relay sem `MediaStreamTrackProcessor` foi
  testado no Chromium com a API apagada. Não se sabe se o Firefox continua
  entregando quadros do `<video>` com a aba em segundo plano.
- iPhone: volume pelo ganho e tela cheia só do `<video>`.
- Celular fraco: desempenho das animações.

## 5. Prompt para a próxima sessão (cole isto)

> Leia `docs/blink/CONTEXTO.md` e `docs/blink/ATUALIZACAO_2026-12.md`.
> Testei a atualização no Render e no Discord. Resultado:
> - Aviso automático no Discord: [saiu / não saiu, print]
> - Link no texto da mensagem: [ok / não]
> - Volume da Activity no app do PC, na janelinha: [funciona / não]
> - Volume no navegador acima de 100%: [ok / estala / não muda]
> - Janela flutuante (botão P): [ok / não]
> - Reiniciar live / Recarregar: [ok / não]
> - Transmitir pelo Firefox para quem está no Discord: [imagem e som /
>   só imagem / nada]
>
> Corrija o que falhou, com teste que reproduz antes. Depois siga a fila do
> `MELHORIAS.md` §6 (reações rápidas na live, prévia em vídeo na capa).
