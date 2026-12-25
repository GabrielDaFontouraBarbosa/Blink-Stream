# Blink · Contexto de trabalho (leia antes de qualquer tarefa)

Memória do projeto entre sessões. O `CLAUDE.md` da raiz carrega este
arquivo em toda sessão, na nuvem ou local. **Atualize a seção "Estado" ao
fim de cada entrega** (o que mudou, PR, pendências). Os outros documentos de
`docs/blink/` (01–08, `ARQUITETURA.md`, `MELHORIAS.md`) são o plano
detalhado; este é o resumo operacional.

---

## 1. Estado (atualizado em 25/12/2026)

**O que é:** Blink, live de tela/câmera para um grupo pequeno de amigos.
Mídia por WebRTC (mesh P2P) no navegador; relay WebCodecs por WebSocket para
quem assiste dentro do Discord (Activity). O bot "Mini Blink" roda dentro do
mesmo processo Node.

**Uso real:** 1 servidor do Discord, ~4 pessoas, menos de 3 h por dia.
**Decisão do Gabriel: tudo gratuito.** Não implementar cobrança (o caderno
08 é só plano futuro).

**No ar:**
| Peça | Onde |
|---|---|
| App + bot | Render (web service grátis, Docker), branch `master`, `https://streama-ai-mano.onrender.com` |
| Repositório | `GabrielDaFontouraBarbosa/Blink-Stream` (renomeado de STREAMA-AI-MANO; o nome antigo redireciona) |
| Banco | Neon (Postgres) |
| Discord | App `1557862811047165992`, Activity com URL mapping `/` → host do Render, OAuth redirect `…/api/auth/callback/discord` |
| Variáveis no Render | `DATABASE_URL`, `BETTER_AUTH_SECRET`, `PUBLIC_URL` (sem barra final), `MINI_BLINK_SECRET`, `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_GUILD_ID`, `DISCORD_LIVE_CHANNEL_ID`, opcionais `SUPPORT_URL` e `DISCORD_AUTO_FRIENDS` (`0` desliga) |

**Entregue (mergeado):**
- **PR #2:**
  - Mini Blink: `/live`, Activity com relay WebCodecs;
  - bot 24 h dentro do Blink, com o processo se acessando pelo `/version`
    para não dormir;
  - entrar/vincular com Discord, sem vínculo implícito;
  - "Mandar no Discord";
  - avisos de áudio no navegador ("Toque pra ouvir", "Live sem som").
- **PR #3:**
  - IP do cliente vindo só do proxy (limite de login);
  - botão do Discord com status atual.
- **PR #5** (outra sessão): "Apoiar o Blink" abre uma janela com QR PIX
  (`public/apoio-qr.png`, conferido: PIX válido, CRC ok, sem valor fixo).
  No merge com o PR #4 ficou a janela + o rodapé novo, com ícone em vez de
  emoji; E2E da janela em `tests/e2e/front.e2e.js`.

**PR #4** (mergeado, commit `5ccd8f9`), melhorias pontuais do caderno 01:
- player da Activity: config por trilha, recuperação finita, avisos de
  "não suportado";
- relay com histerese;
- sala resolvida só pela instância;
- `rate-limiter-flexible` (descoberta: 20/min por IP);
- Helmet/CSP;
- testes unitários e E2E;
- CI no GitHub Actions;
- front (MELHORIAS §1–2, caderno 05): textos sem promessa falsa, rodapé com
  versão (`/version`), Open Graph absoluto e título de convite em `/?sala=`
  (`server/src/page-meta.js`), "Entre para transmitir" antes das opções,
  menu de conta no avatar, ícones SVG no lugar de emoji, "Sem sala/offline"
  escondidos, cor `--live` só para "ao vivo", capa em 2 linhas no celular e
  escondida para quem está logado.

O CI do PR #4 achou um bug real: no Chromium 153, o som da Activity sumia
porque o decoder Opus era configurado a 44,1 kHz. Corrigido (`audioDecoderConfig`
em `player-logic.js`); os contadores por etapa do áudio ficaram no código.

**Fila (adiado, com motivo em `MELHORIAS.md` §6):**
- resto do visual do caderno 05: prévia em vídeo na capa, QR, textura no
  fundo, estados vazios, "Navegador · N / Discord · N" na lista do host,
  reações, aviso de "sem áudio" antes de publicar;
- tickets/`run_id`;
- fila do bot no Postgres (o volume da Hetzner resolve só o disco efêmero);
- recuperar senha (Resend; o Render grátis bloqueia SMTP);
- editar `@` e excluir conta;
- orçamento de upload;
- build com hash/PWA;
- observabilidade.

**Auditoria externa (02/12/2026)** — **PR #6, mergeado** (squash `99d56b0`).
Pedido em `docs/blink/AUDITORIA_GPT.md`. A resposta do GPT
rodou o app no commit `5ccd8f9`. Cada achado foi conferido aqui com teste
antes de corrigir:

| Achado | O que foi feito | Prova |
|---|---|---|
| `ws` 8.21.3 com aviso alto (GHSA-37g9) | `npm audit fix` sem `--force`: ws 8.23.1, better-auth 1.7.29, body-parser, zod, qs | audit do servidor sem alto/crítico; sobra esbuild do drizzle-kit (dev) e zod 3 no SDK da Activity (sem correção) |
| Activity: imagem não volta depois de queda | vídeo aparece no 1º quadro de cada conexão (`viewer.js`) | E2E derruba o WS: antes, canvas escondido; depois, visível |
| Fonte 5.1 muda no relay | downmix pela spec Web Audio (`public/audio-mix.js`) | E2E com 6 canais: antes 0 pacotes; 5 unitários da mistura |
| Bot esquece o anúncio em qualquer erro de edição | `mini-blink/src/end-live.js`: só esquece com 10008/10003 ou depois de 10 tentativas | 4 testes; com a regra antiga, 2 falham |
| Contraste e leitor de tela | `--live` #d13438 (4,93:1), `aria-pressed`, chat com nome e `role="log"` | unitário de contraste com controle de 3,91:1; E2E por `getByRole` |

**Pedido do Gabriel, feito:** "Avisar no Discord" (marcado por padrão, só
com Discord vinculado). Ao abrir a sala, o bot posta sozinho
(`server/src/auto-announce.js`, gancho `onRoomCreated` da sinalização).
Testado com navegador e sinalização reais; o bot real postando no Discord
não foi testado.

**PR #7** (mergeado, `fda316e`; branch `claude/compassionate-ride-4m7z72`; os itens
"efeitos de movimento" e "`/live` só a própria sala" abaixo. O resto desta
lista já entrou no PR #6). O conflito com o `master` veio do squash do
PR #6: resolvido com merge `-s ours`, porque o `master` era igual ao
`ed06b6b` do branch.

**Também neste branch:**
- README de portfólio e `docs/blink/demo.gif`;
- a suíte do relay usa uma conta só (o 6º cadastro batia no limite de 5
  por minuto);
- efeitos de movimento (pedido do Gabriel): fundo que se mexe devagar, capa
  e console entrando, logo piscando, luz que segue o mouse no console
  (`public/motion.js`, só com mouse), brilho no botão principal, pulso no
  "ao vivo", contador de quem assiste pulando e mensagem do chat entrando.
  Tudo some com "reduzir movimento" do sistema. E2E confere as animações
  rodando, a luz, o pulo e zero violação de CSP; o controle com
  `reducedMotion: 'reduce'` não tem nenhuma. `sw.js` agora guarda
  `relay-host.js`, `audio-mix.js` e `motion.js` (faltavam: offline quebrava).
  Não testado: celular fraco (desempenho) e aparelho de verdade;
- `/live` só anuncia a própria sala (decisão do Gabriel, 03/12/2026): o bot
  pergunta ao Blink (`/api/discord/owner/:code`, só com `MINI_BLINK_SECRET`)
  qual Discord está vinculado a quem abriu a sala e recusa se não for quem
  mandou o comando, se o dono não vinculou o Discord ou se o Blink não
  respondeu (`mini-blink/src/live-owner.js`). E2E com servidor e Postgres
  reais: dono passa, outra pessoa não, sem segredo dá 401. Controles: com a
  regra antiga e sem checar o segredo, o teste falha. O bot real no Discord
  não foi testado.

**Atualização de dezembro** (PR #8, branch `claude/affectionate-gates-31tlf4`;
detalhe, fontes e prompt da próxima sessão em `ATUALIZACAO_2026-12.md`):
- Discord: o aviso automático não saía porque a caixa dependia do bot já
  pronto na carga da página (no Render ele loga segundos depois de
  acordar). A caixa agora depende do bot existir; o servidor espera até
  60 s. O link vai no texto da mensagem também;
- volume igual ao Discord (0–200%; reforço por `GainNode` acima de 100%,
  `public/volume-plan.js`); janela flutuante com o player inteiro
  (Document PiP) em vez do PiP sem volume; a live volta a tocar quando o
  navegador pausa;
- Activity: volume 0–200%, janelinha interativa (`use_interactive_pip`),
  "Religar o som" quando o Discord suspende o áudio, Recarregar;
- "Reiniciar live" (host) e "Recarregar" (quem assiste), tecla R;
- relay pro Discord sem `MediaStreamTrackProcessor` (Firefox/Safari):
  `VideoFrame` de `<video>` + Worker de relógio; áudio por AudioWorklet;
- bibliotecas Motion e AutoAnimate em `public/vendor/`, geradas por
  `npm run vendor` (o CI confere); controles por cima do vídeo.
Não testado: Discord real, Firefox/Safari reais, iPhone.

Totais: unitários 51 + 12 e E2E 33/33, aqui (Chromium do Playwright 1.63,
Node 22).

**Transmissão, amigos e visual** (PR #9, mergeado e no ar em
25/12/2026, commit `1e41df5`; pedido do Gabriel):
- **Discord sem imagem.** A captura de tela só entrega quadro quando algo
  muda. Com a tela parada, o keyframe pedido por quem entrava nunca saía. O
  `relay-host.js` agora repete o último quadro (2 por segundo) e atende o
  pedido na hora. Encoder que dá erro, ou fica 3 s sem devolver nada, é
  trocado pelo próximo codec (H.264 da placa, H.264 do processador, VP8, VP9).
  Os 3 s só contam com a página rodando: PC travado não derruba encoder bom;
- **vários espectadores no navegador.** O host codifica uma vez por pessoa.
  `public/send-plan.js` baixa resolução e quadros conforme a sala enche. Os
  degraus são um chute inicial (há um `TODO(human)` lá), não uma medição;
- **som sem a voz da call.** Desde o Chrome 141, compartilhar uma janela manda
  o som do PC inteiro. Padrão novo: só o som da aba; som de janela ou tela é
  descartado, a não ser que a pessoa escolha "PC inteiro"
  (`public/capture-plan.js`). A câmera não manda o microfone sem marcar a
  caixa. O navegador não separa "jogo com som, sem a call": é um ou outro;
- **mudo** agora vale também pra quem está no Discord (o relay usa um clone da
  trilha, e o clone não seguia o `enabled` da original);
- **conta** é uma tela no lugar do painel, só por clique; nada abre sozinho,
  nem pelo link `/@fulano`. O "voltar" do navegador fecha;
- **link** aparece pronto e já copiado quando a sala abre; o botão copia na
  hora. A demora era o `navigator.share`, que abria a janela do Windows antes;
- **amigos do Discord.** A lista de amigos real (`relationships.read`) só é
  liberada com aprovação do Discord. No lugar: quem conectou o Discord e está
  no mesmo servidor do bot vira amigo sem pedido
  (`server/src/discord-friends.js`). Desfazer ou recusar grava `removed`
  (migration `0001_amizade_desfeita`) e o vínculo automático não refaz;
- **visual.** Entrou um olho animado na capa, que o Gabriel não gostou e já
  saiu (item seguinte). Na sala não roda nenhuma animação de fundo. A lista de
  amigos não usa mais o AutoAnimate: ele devolvia a linha antiga quando o
  status mudava duas vezes seguidas.

Os testes novos (`tests/e2e/share.e2e.js`, `friends.e2e.js` e dois em
`relay.e2e.js`) falham no código anterior nos bugs de imagem, som, mudo, link e
conta. Não testado: Discord real (bot, Activity e amizade automática),
Firefox/Safari reais, celular e PC de verdade com vários espectadores.

Totais em 25/12/2026, no Windows com o Edge instalado: unitários 63 + 12 e E2E
45/45. Um unitário falha só no Windows, desde antes (`docs-contracts`, por
causa do CRLF do caderno 07). Numa das execuções completas o relay criou 2
decoders de vídeo em vez de 1. Não repetiu, e a causa não foi provada; o teste
agora mostra o diagnóstico inteiro se voltar.

**Logo 3D, partículas e fontes** (PR #10, mergeado e no ar em 25/12/2026,
commit `36f8b92`; pedido do Gabriel):
- **logo 3D** no lugar do olho: a adaga da marca em cristal e metal, com o aro
  girando à parte. Segue o mouse, dá para girar arrastando, dá uma volta no
  clique e ao copiar o link, e fica rosa com amigo ao vivo. Geometria feita em
  código a partir do `mark.svg` (`public/hero-scene.js`), sem arquivo de modelo;
- **partículas** no mesmo canvas, atrás da página: abrem caminho para o mouse e
  recebem uma onda quando a logo gira;
- **custo:** three.js 0.188.0 em `public/vendor/three.js` (574 KB, ~150 KB com
  gzip), baixado só depois da página abrir. Medido: 60 quadros por segundo numa
  Intel HD 4600, a 1366×768. Se os quadros ficam lentos, a cena diminui e por
  fim desiste;
- **fica o SVG da marca** sem placa de vídeo, com "reduzir movimento" (nem baixa
  o three.js) ou com economia de dados. Na sala e com a aba escondida a cena
  não desenha nada: a placa é da live;
- **PC sem placa de vídeo** (branch `blink-3d-sem-placa`, PR aberto, sem deploy):
  o navegador simula a placa pelo processador e não se declara lento, mesmo com
  `failIfMajorPerformanceCaveat`. A cena rodava assim mesmo, pesava no PC e
  deixava o CI de 2 a 3 vezes mais lento; no CI do PR #10 o teste de áudio 5.1
  falhou, e a lentidão é a causa provável (não provada). Agora o nome da placa decide, antes de baixar o three.js
  (`isSoftwareGpu`). Quadros acima de 250 ms também passaram a contar como
  lentidão: antes eram ignorados;
- **fontes:** Funnel Display nos títulos e Funnel Sans no texto (OFL), 35 KB as
  duas; antes eram 87 KB. O título não espera mais a fonte para aparecer.
Não testado: celular e Safari reais.
Testes: E2E 46 e unitários 67 (mais o `docs-contracts`, que só falha no
Windows). Com quatro suítes E2E ao mesmo tempo, dois testes do `share` falharam;
com duas, passam. Rodar no máximo duas por vez neste PC.

**Fica com o Gabriel:**
- ligar o TURN: a produção responde `turn: false`;
- hospedagem: fica no Render por enquanto. Se pagar depois, comparar Magalu
  Cloud (citada pelo GPT: R$ 34,99, no Brasil, egress sem cobrança na tabela)
  com Hetzner.

**Adiado da auditoria:**
- fila do relay medida em ms;
- sincronia áudio/vídeo;
- CSP da Activity em modo relatório;
- texto de privacidade/LGPD (o art. 4º, I pode isentar uso particular,
  mas o app é público);
- divisão do `app.js`.

**Hospedagem paga:** o Gabriel escolheu a **Hetzner CX23 na Alemanha**
(~€ 5,99/mês, ≈ R$ 38–40 com IOF, 20 TB; valores de busca, não da página
oficial). Passo a passo em `docs/blink/DEPLOY_HETZNER.md`; arquivos em
`deploy/hetzner/` (compose com app + Caddy, sem porta do app para fora).

Testado aqui:
- o limite de login atrás do Caddy segura IP forjado (bloqueia na 11ª
  tentativa; direto no app, sem Caddy, não bloqueia — controle);
- o WebSocket passa pelo Caddy.

Não testado: o servidor real e o HTTPS com `sslip.io`.

Descartadas:
- Hetzner EUA (subiu para ~US$ 20 em 06/2026);
- Vercel (WebSocket com limite de 5–13 min, sem processo 24 h);
- Discloud (não deu para confirmar WebSocket e banda; site exige plano
  alto).

**Decisão do Gabriel (02/12/2026): a hospedagem fica no Render por enquanto.**
A migração não foi feita. Os arquivos de `deploy/hetzner/` e o guia ficam
prontos para quando ele quiser; servem para qualquer VPS Ubuntu, inclusive a
Magalu Cloud.

**Pendências fora do código:**
- GitGuardian: `liz-massoterapia` tem um `.env` commitado num repositório
  público (senha do Neon já inválida; conferir as outras 6 chaves);
- `projeto-hidra-treino` é de treino: ignorar como credencial de teste.

---

## 2. Quem é o usuário e como trabalhar com ele

- Gabriel fala português informal. Responda em português, simples e direto.
- Usa **Windows**. O WSL/Docker dele quebrou (DISM 0x800706BE), então não
  conte com Docker local; o caminho é Render + Neon.
- Mexe no Render, no Neon e no portal do Discord pela interface e manda
  prints. Dê passo a passo com o nome exato dos botões.
- Quer saber **o que mudou e por quê**, não só "feito". Avise o que não foi
  testado.
- Só pergunte decisões que são dele (produto, dinheiro, o que fica de fora).
  O resto, decida e diga o que decidiu.

---

## 3. Fluxo de análise que funcionou

1. **Ler o código antes de propor.** Usar `grep` e `sed -n` nos pontos
   exatos. Os números citados (bitrates, limites, tempos) vêm do código, não
   da memória.
2. **Verificar a fonte primária.** A documentação oficial é a autoridade:
   - `docs.discord.com` e `onrender.com` são bloqueados nesta sessão;
   - os docs do Discord estão em
     `raw.githubusercontent.com/discord/discord-api-docs/main/developers/…`;
   - foi assim que se descobriu "WebRTC is not supported" nas Activities, o
     que mudou todo o desenho.
   - Busca na web serve para pistas; confirme no oficial antes de afirmar.
3. **Reproduzir o bug com um teste que falha antes da correção.** Exemplo:
   "decoders de vídeo criados: 2 (esperado 1)". Só então corrigir e mostrar
   o mesmo teste passando.
4. **Regras puras em módulos sem DOM/banco** (`player-logic.js`,
   `relay-policy.js`, `client-ip.js`, `activity-links.js`) com testes
   `node:test`. A integração vai para `tests/e2e/`.
5. **Testar como o usuário usa:** servidor real, Postgres real, Chromium com
   fonte sintética (canvas + oscilador). Para regras de navegador que o
   headless não aplica (autoplay do iPhone), simule a regra e diga que é
   simulação.
6. **Revisar a segurança de cada mudança.** Pergunte: "o que um visitante
   consegue forjar aqui?" (veja a seção 5).
7. **Commit pequeno com mensagem que explica o porquê; push; PR; acompanhar
   o CI.** Falha de CI é causa a achar, não "flaky". Sem `--force` e sem
   pular teste.
8. **Fechar com relatório honesto:** o que foi feito, como foi verificado, o
   que não foi testado e o que ficou para depois.

---

## 4. Metodologia anti-slop

"Slop" é saída que parece trabalho mas não aguenta uma pergunta. Regras:

- **Cada afirmação tem prova:** linha de código, teste, doc oficial com
  link, ou "não verificado" escrito. Sem "deve funcionar".
- **Nada de texto de marketing no produto** que o código não cumpre (ex.:
  "sem servidor no meio" virou mentira com TURN e relay). Descreva o que
  acontece.
- **Interface coerente:** ícones do sprite SVG, não emoji. Linguagem de
  gente, não de painel técnico ("Offline", "Sem sala").
- **Sem dependência por moda.** Cada pacote novo precisa de: problema que
  resolve, alternativa considerada e teste que prova (caderno 01).
- **Sem código morto ou comentário órfão.** Removeu um uso? Remova o resto.
- **Teste com controle positivo:** um detector que "não acha nada" precisa
  provar que acharia (ex.: CSP com imagem externa de propósito).
- **Números honestos:** "o teste passou aqui" ≠ "funciona no Discord real".
  Diga onde rodou.
- **Prosa curta:** resultado primeiro, depois detalhes. Tabelas só quando há
  comparação de verdade.

---

## 5. Erros já cometidos (não repetir)

| Erro | Lição |
|---|---|
| Discord em `trustedProviders` com vínculo implícito | Um Discord com e-mail não verificado podia tomar a conta de outra pessoa. Use `disableImplicitLinking: true`. |
| IP do primeiro cabeçalho/começo do `X-Forwarded-For` | É forjável. Use o cabeçalho do proxy (`cf-connecting-ip` no Render) ou o **último** salto. |
| Cota de descoberta depois do 404 | Revelava se a sala existe de graça. A cota vem **antes** da checagem. |
| Canal do Discord como chave para achar a sala | O ID do canal é público. Use só a instância da Activity. |
| Senha no `docker-compose.yml`, inclusive `${VAR:?mensagem}` | O GitGuardian acusa. Use `${VAR}` puro; no CI, `POSTGRES_HOST_AUTH_METHOD: trust`. |
| `node --test` dentro de `node --test` | Remova `NODE_TEST_CONTEXT` do ambiente do filho. |
| Ler o código da sala durante a animação "scramble" | Leia `#room-tag`, que recebe o valor final. |
| Playwright `evaluate`/`fill` contam como gesto do usuário | Para simular "sem gesto", dispare a ação pela própria página (`addInitScript`). |
| Testar WebCodecs em `about:blank` | Não é contexto seguro; teste em `http://localhost`. |
| Cookie jar que sobrescreve em vez de somar | Acumule os cookies por nome. |
| `AudioDecoder` Opus pedido a 44,1 kHz | O `isConfigSupported()` diz "sim" e o `configure()` falha no Chromium 153 (som some calado). Opus decodifica sempre numa taxa nativa (48 kHz). Achado no CI, não aqui (Chromium 157): por isso o CI é obrigatório. |
| Controle positivo que não controla nada (rodapé "abaixo da dobra" que cabia na tela) | O controle tem de usar a mesma medida num caso que sabidamente falha (ex.: a mesma tela com 480 px de altura). |
| Prometer "tarefa agendada" para o início de sessão | Agendamento é por horário. Para "toda sessão", use o `CLAUDE.md`. |
| Esconder uma opção enquanto um serviço ainda liga (caixa "Avisar no Discord" só com o bot pronto) | No Render grátis o serviço acorda com a visita: a página carrega antes do bot. Mostre pela configuração (o bot existe) e espere no servidor. |
| esbuild nas devDependencies da raiz | Quebra o `npm ci --prefix server --omit=dev` (o install do esbuild do servidor acha o binário da raiz e recusa a versão). Ferramentas de build do front ficam em `scripts/vendor/`, com lock próprio. Achado no CI, não aqui (aqui o servidor foi instalado sem `--omit=dev`). |
| Overlay novo por cima de botão antigo (barra do player cobriu "Toque pra ouvir") | O E2E que clica de verdade pegou. Ao pôr camada nova, rode os testes que clicam. |

---

## 6. Inovar com ambição (sem perder o pé no chão)

Antes de resolver do jeito óbvio, gaste 5 minutos procurando um caminho
melhor:

1. **Mapear as opções:** a solução padrão, uma biblioteca/framework mais
   moderna, um servidor MCP ou integração que já faz isso, e uma ideia fora
   da caixa.
2. **Ler a fonte primária de cada uma** (doc oficial, repositório, versão
   atual). Desconfie da memória: APIs mudam.
3. **Escolher pelo problema real:** ~4 usuários, grátis, Render + Neon.
   Ambicioso não é pesado: o relay WebCodecs foi uma ideia fora da caixa que
   coube no plano grátis.
4. **Fazer um spike curto** com critério de sucesso e de abandono. Se
   passar, vira PR; se não, registra o que se aprendeu aqui.

Ideias em aberto para o Blink, com o gatilho que justifica cada uma:

| Ideia | Quando vale |
|---|---|
| WebTransport no relay do Discord | Quando o proxy do Discord suportar (a doc diz "em breve") |
| Codificação do relay num Worker (`MediaStreamTrackProcessor` em worker) | Se o host travar ao transmitir para o Discord |
| SFU (LiveKit/Cloudflare Realtime) | Se aparecer sala com 5+ viewers no navegador com frequência |
| Servidores MCP (Neon, GitHub, Playwright) nas sessões de desenvolvimento | Para inspecionar o banco, o CI e o navegador sem sair do Claude Code |
| Prévia real da live na capa (vídeo de demonstração leve) | No PR do visual (caderno 05) |
| Reações rápidas na live pela sinalização | Barato e dá vida à live; depois do visual |

---

## 7. Ambiente da sessão na nuvem (pegadinhas)

- **Docker:** o daemon não sobe sozinho. Rode `dockerd &` e espere o
  `docker info` responder.
- **Postgres de teste:**

  ```bash
  docker run -d --name ci-pg -e POSTGRES_DB=blink_test -e POSTGRES_USER=blink -e POSTGRES_HOST_AUTH_METHOD=trust -p 5433:5432 postgres:16-alpine
  ```

- **Build da imagem Docker falha aqui** (proxy TLS no `npm ci`). Valide com
  `npm ci --omit=dev` numa cópia limpa.
- **Playwright:** 1.63.0 na raiz, navegador em `PLAYWRIGHT_BROWSERS_PATH`
  (`/opt/pw-browsers`). Não rode `playwright install` localmente.
- **Bloqueados:** `onrender.com`, `docs.discord.com` e `robojs.dev`. Peça
  print ao Gabriel ou use o raw do GitHub.
- **Escopo do GitHub:** só `STREAMA-AI-MANO`. Adicionar outro repositório
  exige o OK dele (já foi bloqueado uma vez).

---

## 8. Comandos

```bash
npm install && npm ci --prefix server && npm ci --prefix mini-blink
npm test                                                   # unitários + contratos dos docs + bot
npm run vendor                                             # regera public/vendor/ (Motion, AutoAnimate)
DATABASE_URL=postgres://blink@localhost:5433/blink_test npm run test:e2e
```
