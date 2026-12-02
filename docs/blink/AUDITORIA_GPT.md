# Blink · Pedido de auditoria (para o GPT)

Você vai auditar o **Blink**, um app de live de tela/câmera para um grupo
pequeno de amigos, com um bot do Discord ("Mini Blink"). Este arquivo tem o
contexto, as regras e o formato da resposta. Escrito em 02/12/2026, a partir
do código em `master` (commit `5ccd8f9`, PR #4 mergeado).

**Repositório:** `GabrielDaFontouraBarbosa/STREAMA-AI-MANO` (GitHub). Se você
não tiver acesso ao código, **diga isso e peça os arquivos**. Não invente
linhas, nomes de função ou comportamentos.

---

## 0. Regras para você (leia antes de começar)

1. **Responda em português, simples e direto.** O dono (Gabriel) usa
   Windows, não programa no dia a dia e mexe no Render/Neon/Discord pela
   interface. Ele quer saber **o que está errado, por quê e como corrigir**.
2. **Metodologia anti-slop.** "Slop" é saída que parece trabalho mas não
   aguenta uma pergunta. Então:
   - **Cada achado tem prova:** `arquivo:linha` + trecho, ou link para a
     documentação oficial (MDN, W3C/WCAG, Discord, WebCodecs, OWASP, LGPD).
     Sem prova, escreva **"hipótese, não verificado"**.
   - **Nada de "deve funcionar", "boas práticas" genéricas ou listas de
     checklist copiadas.** Achado que serve para qualquer site não conta.
   - **Diga onde você testou ou se só leu o código.** "Li o código" ≠ "rodei".
   - **Sem dependência por moda.** Cada pacote/serviço novo que você sugerir
     precisa de: problema que resolve, alternativa considerada, custo, e como
     provar que funcionou.
   - **Não proponha o que já foi feito ou recusado** (seções 4 e 5).
   - **Dimensione para o uso real:** 1 servidor do Discord, ~4 pessoas,
     menos de 3 h de live por dia. Ambicioso sim, pesado não.
3. **Prosa curta.** Resultado primeiro, depois detalhe. Tabela só quando há
   comparação de verdade.
4. **Tudo continua gratuito para quem usa.** Não proponha cobrança, plano
   pago, anúncio ou paywall. A doação por PIX que já existe fica.
5. Quando a sua sugestão depender de API de navegador, **diga quais
   navegadores suportam** (Chrome/Edge, Firefox, Safari/iOS) com link.

---

## 1. O que é o Blink

- **Host** abre uma sala no navegador e compartilha tela (com som) ou câmera.
- **Quem assiste no navegador:** WebRTC em **mesh P2P** (o host manda uma
  cópia para cada viewer). STUN da Cloudflare/Google; TURN da Cloudflare
  **só se** `CLOUDFLARE_TURN_KEY_ID` e `CLOUDFLARE_TURN_API_TOKEN` estiverem
  definidas.
- **Quem assiste dentro do Discord (Activity):** o Discord **não suporta
  WebRTC em Activities**, só WebSocket pelo proxy deles. Então o host
  codifica com **WebCodecs** e manda os pedaços por WebSocket para o
  servidor, que repassa para cada viewer; o viewer decodifica com WebCodecs
  num `<canvas>` e toca o som com Web Audio. Só codifica enquanto houver
  alguém assistindo pelo Discord.
- **Bot Mini Blink:** `/live codigo:AB12CD` posta o anúncio com botão
  "Assistir"; `/encerrar`; checa a sala de tempos em tempos e marca "live
  encerrada" sozinho.
- **Contas:** e-mail+senha, login por `@usuario` e Discord OAuth (Better
  Auth). Amizades, presença, Web Push.
- **Tudo num processo Node 22:** Express 5 + `ws` (sinalização e relay) +
  bot (`discord.js` 14). Postgres no **Neon** (Drizzle ORM). Front **sem
  build**: HTML/CSS/JS ES modules em `public/`.
- **No ar:** Render (web service grátis, Docker), `https://streama-ai-mano.onrender.com`.

### Números que estão no código (use estes, não os da memória)

| O quê | Valor | Onde |
|---|---|---|
| WebRTC, perfil "movimento" (jogo) | 60 fps, até 6000 kbps | `public/app.js:678` |
| WebRTC, perfil "detalhe" (texto/código) | 30 fps, até 4000 kbps | `public/app.js:680` |
| WebRTC, câmera | 30 fps, até 2500 kbps, 1280×720 ideal | `public/app.js:682`, `:724` |
| Orçamento de upload do host (mesh) | 12000 kbps divididos entre viewers, mínimo 500 | `public/app.js:686-687`, `:748` |
| Captura de tela | até 1920×1080; áudio com AEC/NS/AGC desligados, `systemAudio: 'include'` | `public/app.js:729-731` |
| Relay (Discord), vídeo | 1280×720, 30 fps, 2 Mbps, keyframe a cada 2 s, H.264 baseline → VP8 → VP9 | `public/relay-host.js:16-31` |
| Relay, áudio | Opus 96 kbps, até 2 canais | `public/relay-host.js:20`, `:216-221` |
| Relay, descarte por fila | acima de 4 MB no `bufferedAmount` | `public/relay-host.js:22` |
| Relay, limites no servidor | 20 viewers/sala, pacote máx. 1 MB | `server/src/relay.js:34-35` |
| Player da Activity, folga de áudio | 80 ms; pula se atrasar 500 ms | `public/discord/viewer.js:21-22` |
| Sala | código de 6 hex, 45 s de tolerância para o host voltar | `server/src/signaling.js` |
| Chat | 300 caracteres | `server/src/signaling.js:24` |
| Descoberta de sala | 20/min por IP, antes do 404 | `server/src/limits.js` |

---

## 2. Mapa dos arquivos

| Arquivo | Papel |
|---|---|
| `server/index.js` | Sobe HTTP, WS, migrations e o bot |
| `server/src/app.js` | Rotas Express, estáticos, Activity em `/?frame_id` |
| `server/src/auth.js` | Better Auth (senha, username, Discord, rate limit) |
| `server/src/signaling.js` | Salas, offer/answer/ICE, chat, presença |
| `server/src/relay.js` + `relay-policy.js` | Relay WebSocket do Discord e regra de descarte/keyframe |
| `server/src/turn.js` | Credencial TURN temporária da Cloudflare |
| `server/src/security-headers.js` | Helmet/CSP (estrita no site; sem CSP na Activity) |
| `server/src/client-ip.js`, `limits.js` | IP do proxy e limites (`rate-limiter-flexible`) |
| `server/src/friends.js`, `push.js`, `page-meta.js` | Amigos, Web Push, Open Graph |
| `server/src/db/schema.js` | Tabelas (`user`, `session`, `account`, `friendships`, `live_streams`, `push_subscriptions`) |
| `server/src/minibot.js` | Liga o bot dentro do processo e o "se cutuca" a cada 10 min |
| `mini-blink/src/*.js` | O bot (`bot.js`, `messages.js`, `store.js`, `blink.js`) |
| `public/index.html`, `styles.css`, `app.js` (1845 linhas) | Site inteiro (host, viewer, chat, conta, amigos) |
| `public/relay-host.js` | Codificação WebCodecs do host para o relay |
| `public/discord/index.html`, `viewer.js`, `player-logic.js` | Player da Activity |
| `public/sw.js`, `manifest.webmanifest` | PWA |
| `tests/unit/*.test.js`, `tests/e2e/*.e2e.js`, `mini-blink/test/` | `node:test` + Playwright (Chromium com fonte sintética) |
| `docs/blink/01…08`, `ARQUITETURA.md`, `MELHORIAS.md`, `CONTEXTO.md` | Plano e memória do projeto |

Restrições técnicas que valem para qualquer sugestão:

- **CSP estrita no site:** `script-src 'self'` + hash do único script
  inline; `style-src 'self'` (nada de `<style>` inline nem atributo
  `style=`); `img-src 'self' data:`; `font-src 'self'`. Fonte ou imagem
  externa **quebra**. Fontes locais: Anybody e Instrument Sans.
- **Sem bundler** (só o SDK do Discord é empacotado com esbuild).
- **Ícones só do sprite SVG** (`#i-mic`, `#i-share`…), nunca emoji.
- **Cor `--live` só para "ao vivo".**

---

## 3. Erros que já cometemos (não repita nem proponha de volta)

| Erro | Lição |
|---|---|
| Discord em `trustedProviders` com vínculo implícito | Um Discord com e-mail não verificado tomava a conta de outra pessoa. Hoje: `disableImplicitLinking: true`. |
| IP do começo do `X-Forwarded-For` | Forjável. Hoje: `cf-connecting-ip` no Render, ou o último salto. |
| Cota de descoberta depois do 404 | Revelava se a sala existe. A cota vem antes. |
| Canal do Discord como chave da sala | ID de canal é público. Hoje: só a instância da Activity. |
| Senha no `docker-compose.yml` | GitGuardian acusa. Use `${VAR}` puro. |
| `AudioDecoder` Opus a 44,1 kHz | `isConfigSupported()` diz sim e `configure()` falha no Chromium 153 (som some calado). Opus decodifica em 48 kHz. |
| Texto de marketing que o código não cumpre ("sem servidor no meio") | Com TURN e relay, passa por servidor. Descreva o que acontece. |
| Controle positivo que não controla nada | Um teste que "não acha nada" tem de provar que acharia. |

---

## 4. O que já existe (não re-proponha como novidade)

- Avisos de áudio no navegador ("Toque pra ouvir", "Live sem som").
- Config por trilha no player da Activity, recuperação finita do decoder,
  avisos de "não suportado", relay com histerese.
- `rate-limiter-flexible`, Helmet/CSP, CI no GitHub Actions, testes
  unitários e E2E.
- Rodapé com versão, Open Graph absoluto, "Entre para transmitir" antes das
  opções, menu de conta no avatar, ícones SVG, capa em 2 linhas no celular.
- Janela "Apoiar o Blink" com QR PIX.

**Fila adiada** (pode opinar sobre a prioridade, mas não trate como achado
novo): prévia em vídeo na capa, QR do convite, textura no fundo, estados
vazios, "Navegador · N / Discord · N" na lista do host, reações, aviso de
"sem áudio" antes de publicar, fila do bot no Postgres, recuperar senha
(Resend), editar `@` e excluir conta, build com hash/PWA, observabilidade.

---

## 5. O que auditar (9 frentes)

Para cada frente, deixei **suspeitas que eu (Claude) levantei lendo o
código, sem rodar**. Confirme ou derrube cada uma com prova, e depois
procure o que eu não vi.

### 5.1 Acessibilidade (WCAG 2.2 AA)

Olhe `public/index.html`, `styles.css`, `app.js` e
`public/discord/index.html`. Já existe: `lang="pt-BR"`, link "pular",
`:focus-visible`, `<dialog>` com `aria-labelledby`, toasts com
`role="status" aria-live="polite"`, `prefers-reduced-motion` em partes.

Verifique: contraste (texto, bordas, foco) com os valores reais das
variáveis CSS; teclado em tudo (player, volume, chat, menu de conta, lista
de amigos, abas); foco preso e devolvido nas `<dialog>`; nome acessível dos
botões só com ícone; anúncio de "ao vivo", novas mensagens do chat e
entradas/saídas de viewer para leitor de tela; animação "scramble" do
título (o leitor de tela lê lixo?); alvo de toque ≥ 24×24 px; zoom 200% e
largura 320 px; o player da Activity (canvas sem alternativa textual?).

### 5.2 Código ruim

Suspeitas:
- `public/app.js` tem 1845 linhas misturando auth, host, viewer, chat e
  amigos. Proponha o corte em módulos ES **sem build**, em que ordem, e como
  testar cada passo.
- **Resto do Railway (código morto):** `RAILWAY_DEPLOY.md`, `railway.json`,
  `railwayUrl` em `server/src/config.js:6`, `isProd` olhando
  `RAILWAY_ENVIRONMENT`, comentário "Railway fica na frente" em
  `server/src/app.js:58`. O deploy é no Render.
- `innerHTML` em `public/app.js:266, 767, 1613, 1634, 1661`: hoje parece só
  limpar ou ícone fixo; confirme que nenhum recebe texto de usuário.
- Estado em `Map` na memória (salas, relay, presença): o que acontece num
  redeploy no meio da live?

### 5.3 Interface e visual: subir de nível de verdade

O Gabriel quer o visual **consideravelmente melhor**. Hoje: fundo quase
preto, teal + lilás, Anybody + Instrument Sans, layout de "landing gerada"
(título grande + cartão). Veja `MELHORIAS.md` §1 e o caderno 05.

Entregue algo concreto, não adjetivo:
- Uma **direção visual** com nome, paleta (hex + contraste medido), escala
  tipográfica, espaçamento, raio, sombra e movimento, como **tokens CSS**
  prontos para `styles.css`.
- A identidade da "piscada" (o nome Blink) como movimento de marca, com
  `prefers-reduced-motion`.
- Telas prioritárias com o antes/depois descrito ou em CSS: capa
  deslogado, painel logado ("Amigos ao vivo agora"), tela de quem assiste
  (player + chat), tela do host durante a live, player da Activity, estados
  vazios e de erro, celular 390 px.
- Respeite a seção 2 (CSP, sem build, sprite SVG, cor `--live`).

### 5.4 Segurança

Pergunta-guia: **"o que um visitante consegue forjar aqui?"**

Suspeitas e pontos:
- **Activity sem CSP** (`server/src/security-headers.js`, de propósito para
  não quebrar o iframe do Discord). Dá para ter uma CSP que funcione lá?
  Cite a doc do Discord.
- `/relay/view?sala=CODE`: **quem tem o código assiste**. 6 hex = ~16,7 mi;
  descoberta 20/min/IP. É suficiente para o modelo de ameaça (grupo de
  amigos)? E o `/relay/host` com HMAC do código (`relay.js:46-55`)?
- WebSocket de sinalização: autenticação no upgrade pelo cookie, checagem
  de `Origin` (CSWSH), limites de tamanho e de frequência de mensagens,
  `join-request`/`join-response`, `chat` (300 chars), `restart-ice`.
- Better Auth: sessão de 30 dias, `cookieCache` de 5 min, `SameSite=Lax`,
  rate limit 10/min sign-in e 5/min sign-up, enumeração de usuário/e-mail.
- `/api/ice` entrega TURN para "espectador sem conta se o código for de uma
  sala aberta": dá para queimar a cota de TURN?
- Web Push (VAPID), `MINI_BLINK_SECRET` entre bot e site, `/api/discord/*`.
- Dependências: rode `npm audit` nas três `package-lock.json` se puder e
  diga onde rodou.

### 5.5 Privacidade (LGPD)

- A tabela `session` guarda **IP e user agent** (`server/src/db/schema.js:35-36`);
  `push_subscriptions` guarda user agent (`:108`). Por quanto tempo? Para quê?
- `live_streams` guarda histórico de lives. `account` guarda o ID do Discord.
- O que `/api/rooms/:code`, a presença e o `og:` de `/?sala=` revelam do host
  para quem não é amigo?
- Logs (`console.*`) gravam IP, nome ou código de sala no Render?
- Não existe "excluir conta" nem política de privacidade. Diga o **mínimo
  legal e honesto** para um app gratuito de amigos, com base na LGPD (link
  da lei), sem juridiquês.
- Pendência fora do código que já sabemos: `liz-massoterapia` tem `.env` num
  repositório público. Não precisa auditar, só lembre se achar relevante.

### 5.6 Som da live (prioridade alta)

Suspeitas, do código, **não testadas em aparelho real**:

1. **Fonte com mais de 2 canais fica muda no Discord.** Em
   `public/relay-host.js`, o encoder é criado com
   `numberOfChannels: Math.min(2, data.numberOfChannels)` (`:220`), mas logo
   depois todo frame com mais de 2 canais é descartado
   (`if (data.numberOfChannels > 2) { data.close(); continue; }`, `:238`).
   Uma fonte 5.1 configura o áudio e nunca manda nada. Confirme e proponha
   o downmix.
2. **Encoder Opus com a taxa da fonte** (`sampleRate: data.sampleRate`,
   `:219`). O decoder já foi corrigido para 48 kHz; o encoder aceita 44,1 kHz
   em todos os Chromium? Cite a spec/registro de codec do WebCodecs.
3. **Fila cheia descarta áudio com o mesmo limite do vídeo** (áudio em
   `:227`, vídeo em `:166`, que só descarta quadro que não é keyframe).
   Áudio é pequeno e picote é pior que um quadro perdido. Faz sentido
   priorizar o áudio (ex.: limite maior para ele)?
4. **Player da Activity sem sincronia áudio/vídeo:** o áudio é agendado num
   `playhead` próprio com 80 ms de folga (`public/discord/viewer.js:147-162`)
   e o vídeo é desenhado quando decodifica. Existe deriva (lip sync)?
   Proponha sincronizar pelos timestamps.
5. **Um `AudioBufferSourceNode` por pedaço de ~20 ms** (`viewer.js:158-161`).
   `AudioWorklet` com buffer circular seria mais estável (menos estalo, menos
   GC)? Considere o custo de complexidade.
6. **WebRTC no navegador:** não achei `stereo=1` nem `maxaveragebitrate` no
   SDP (`grep stereo public/app.js` vazio). O som de jogo/música pode estar
   saindo **mono e com bitrate baixo**. Confirme com `getStats()` /
   `chrome://webrtc-internals` e cite a RFC 7587.
7. Safari/iOS e Firefox: o que acontece com o som do host e de quem assiste
   em cada um (autoplay, `systemAudio`, captura de áudio de aba vs. tela).

### 5.7 Velocidade de transmissão e tecnologias melhores

Dois caminhos diferentes, avalie cada um:

**Navegador (WebRTC mesh):** o host divide 12 Mbps entre os viewers. Avalie:
`setCodecPreferences` (AV1/VP9/H.264 por perfil), `scalabilityMode` (SVC),
`degradationPreference` já usado, simulcast (só faz sentido com SFU), e
quando um **SFU** (LiveKit, Cloudflare Realtime SFU, mediasoup) passa a
valer. Gatilho que já registramos: 5+ viewers no navegador com frequência.

**Discord (relay WebCodecs por WebSocket/TCP):** atraso típico, *head-of-line
blocking*, keyframe a cada 2 s, H.264 baseline 2 Mbps. Avalie:
- codificação num Worker (`MediaStreamTrackProcessor` em worker) — gatilho:
  host travando;
- WebTransport/datagramas — gatilho: proxy do Discord suportar (confirme o
  estado atual na doc oficial
  `raw.githubusercontent.com/discord/discord-api-docs/main/developers/…`);
- bitrate adaptativo pelo `bufferedAmount` em vez de descarte cego;
- AV1/VP9 no relay quando o decoder do viewer suportar.

Para cada tecnologia: ganho esperado **com número**, custo (dinheiro e
complexidade), suporte nos navegadores, e como medir antes/depois.

**Ponto de produção:** a lista de variáveis do Render **não tem**
`CLOUDFLARE_TURN_*`. Se for isso mesmo, produção roda **só com STUN**, e
quem está atrás de CGNAT/NAT simétrico (comum em 4G no Brasil) não conecta.
O TURN da Cloudflare tem 1000 GB/mês grátis (doc:
`developers.cloudflare.com/realtime/turn/`). Avalie se ligar isso é o maior
ganho de "funciona pra todo mundo" por esforço.

### 5.8 Bot do Discord (Mini Blink)

- **Anúncios em arquivo local:** `mini-blink/src/store.js` grava
  `lives.json` no disco. No Render grátis o disco é efêmero: num redeploy o
  bot esquece os anúncios e não marca "encerrada". Confirme e proponha
  (fila no Postgres já está na fila adiada; diga se deve subir de
  prioridade).
- Polling a cada 20 s (`CHECK_INTERVAL`) com 2 checagens para encerrar;
  anúncio some depois de 12 h. Dá para trocar polling por evento do próprio
  processo, já que bot e site rodam juntos?
- Permissões/intents mínimas, comandos por guild (`DISCORD_GUILD_ID`),
  tratamento de erro do gateway e reconexão, `/live` de alguém que não é o
  host da sala (dá para anunciar a live dos outros?).
- Ideias que cabem: botão "Me avisa quando tiver live", cargo para menção,
  contagem de quem está assistindo no anúncio. Diga o custo de cada uma.

### 5.9 Hospedagem paga

O Gabriel vai pagar a hospedagem. Leia a seção 6 e **confirme ou corrija** a
recomendação com os preços atuais das páginas oficiais (o ambiente do Claude
não conseguiu abrir `render.com`, `fly.io` nem `hetzner.com`).

---

## 6. Recomendação de hospedagem (Claude, para você validar)

**O que manda no custo:** banda de saída do servidor. O vídeo do navegador
é P2P (não passa pelo servidor, exceto via TURN, que é da Cloudflare). Mas
**todo o vídeo de quem assiste pelo Discord passa pelo servidor**:
~2,1 Mbps por viewer ≈ **0,94 GB por viewer por hora**. Exemplo: 3 pessoas
no Discord × 3 h/dia × 30 dias ≈ **255 GB/mês** de saída.

| Opção | Preço aproximado | Banda | Prós | Contras |
|---|---|---|---|---|
| Render Starter (onde já está) | US$ 7/mês | Busca indica 5 GB incluídos no workspace Hobby e US$ 0,15/GB extra (≈ US$ 37 a mais no exemplo) | Zero migração; acaba o "se cutucar" | Banda cara; disco efêmero; sem região no Brasil |
| Fly.io em São Paulo (`gru`) | ~US$ 5–11/mês a máquina | US$ 0,04/GB na América do Sul (≈ US$ 10 no exemplo) | Servidor no Brasil (menos atraso no relay); já tem Dockerfile; volume persistente | Cobra por uso; CLI `flyctl` |
| Hetzner Cloud CX23 (VPS, Alemanha) — **escolhida** | € 5,99/mês com IPv4 (≈ R$ 38–40 com IOF) | 20 TB incluídos na Europa | Mais barato e previsível; disco persistente; sem dormir | Você cuida do servidor; ~200 ms até o Brasil (só pesa no relay do Discord) |
| Hetzner nos EUA (Ashburn) | ~US$ 20/mês o menor (CPX11), após o aumento de 15/06/2026 | 1–5 TB | Mais perto do Brasil que a Alemanha | Ficou caro |
| Vercel | — | — | — | Não serve: WebSocket cai no limite da função (5–13 min) e não há processo 24 h para o bot e as salas em memória |
| Discloud | não confirmado | não confirmado | Brasileira, cobra em real, feita para bot | Site exige plano Platinum/Diamond; a doc vista não diz se aceita WebSocket nem o limite de banda |

**Decisão (02/12/2026):** o Gabriel escolheu a **Hetzner CX23 na Alemanha**.
O passo a passo está em `docs/blink/DEPLOY_HETZNER.md` e os arquivos em
`deploy/hetzner/`. A Fly.io em São Paulo fica como alternativa se o atraso do
relay do Discord incomodar. O Neon continua como banco.

**Não verificado:** todos os preços acima vêm de resultados de busca de
dezembro/2026, não das páginas oficiais. **Antes de pagar:** conferir em
`hetzner.com/cloud`, `fly.io/docs/about/pricing`, `render.com/pricing` e no painel do Render
(**Billing → Bandwidth**) quanto o Blink já usa por mês hoje. Esse número
real decide.

Valide: preços atuais, se a Fly ainda oferece `gru`, se o Render mudou a
banda incluída, e se há opção melhor no Brasil (ex.: Magalu Cloud) que
caiba em ~R$ 50/mês.

---

## 7. Formato da sua resposta

1. **Resumo (10 linhas):** os 5 problemas mais graves, em ordem.
2. **Tabela de achados**, uma linha por achado:

   | # | Frente | Severidade (crítico/alto/médio/baixo) | Onde (`arquivo:linha`) | O problema | Prova (trecho, link ou "hipótese") | Correção proposta | Como testar |

3. **Visual:** tokens CSS + descrição das telas (seção 5.3).
4. **Tecnologias:** para cada sugestão, ganho com número, custo, suporte,
   como medir.
5. **Hospedagem:** confirmação ou correção da seção 6, com links.
6. **O que você não conseguiu verificar** e por quê.
7. **Ordem de PRs sugerida:** pequenos, um assunto cada, com o teste que
   prova cada um.

Não escreva o código inteiro agora. Trechos curtos para mostrar a correção
estão ok; a implementação será feita no Claude Code, com teste antes e
depois.
