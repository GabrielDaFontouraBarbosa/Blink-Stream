# Blink na Hetzner · passo a passo

Muda o Blink do Render para um servidor da Hetzner (Alemanha). O banco
continua no **Neon**: nada muda nele.

**O que fica no servidor:** o app (site + bot) e o **Caddy**, que cuida do
HTTPS sozinho. Os arquivos estão em `deploy/hetzner/`.

**Custo** (dezembro/2026, valores de busca, não da página oficial):
CX23 € 5,49 + IPv4 € 0,50 = **€ 5,99/mês**, sem imposto europeu para quem
mora no Brasil. Com euro a ~R$ 6,05 e IOF de 3,5% no cartão: **cerca de
R$ 38 a R$ 40 por mês**. Inclui 20 TB de tráfego, muito mais do que o Blink
usa. Confira o preço na tela de criação do servidor antes de confirmar.

O que foi testado: o `Caddyfile` e o `compose.yml` são válidos. O app atrás
do Caddy abriu WebSocket e manteve o limite de login. Com IP falso a cada
tentativa, o login bloqueou na 11ª; direto no app, sem Caddy, não bloqueou
(controle). Os pacotes do `cloud-init.yml` existem no Ubuntu 24.04.

O que não foi testado: criar o servidor de verdade, o certificado HTTPS
com `sslip.io` e o build da imagem (falha no ambiente do Claude por causa do
proxy, não por causa do Blink).

---

## 0. Antes de começar

No Render: abra o serviço → **Environment**. Copie os valores de todas as
variáveis para um bloco de notas: você vai colar no servidor novo.
Não feche o Render: o site antigo continua no ar até o fim.

## 1. Chave SSH (no seu Windows)

Abra o **PowerShell** e rode:

```bash
ssh-keygen -t ed25519
```

Aperte Enter em tudo. Depois mostre a chave pública e copie a linha inteira
(começa com `ssh-ed25519`):

```bash
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

## 2. Criar o servidor

1. Crie a conta em `hetzner.com/cloud`. A Hetzner pode pedir documento ou
   PayPal para liberar a conta.
2. Crie um projeto chamado **Blink** e clique em **Add Server**. Os nomes dos
   botões podem variar um pouco.
3. Preencha:
   - **Location:** Nuremberg ou Falkenstein (Alemanha).
   - **Image:** Ubuntu 24.04.
   - **Type:** Shared vCPU → **CX23**.
   - **Networking:** deixe **IPv4** e **IPv6** marcados. O IPv4 é preciso,
     porque muita gente no Brasil ainda não tem IPv6.
   - **SSH keys:** cole a chave do passo 1.
   - **Firewalls:** crie um chamado `blink` com estas entradas:
     - TCP 22
     - TCP 80
     - TCP 443
     - UDP 443
   - **Cloud config:** cole o conteúdo de `deploy/hetzner/cloud-init.yml`.
     Ele instala o Docker e baixa o Blink.
   - **Name:** `blink`.
4. Clique em **Create & Buy now**. Espere uns 3 minutos e copie o **IP**
   (ex.: `5.75.12.34`).

## 3. Entrar no servidor

No PowerShell:

```bash
ssh root@5.75.12.34
```

Na primeira vez ele pergunta se confia: digite `yes`. Confira se o Blink
foi baixado:

```bash
ls /opt/blink
```

**Se a pasta estiver vazia ou não existir**, o repositório é privado. Crie
uma chave só de leitura para o servidor:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github -N ""
```

```bash
cat ~/.ssh/github.pub
```

No GitHub, abra o repositório → **Settings** → **Deploy keys** → **Add
deploy key**. Cole a chave e deixe "Allow write access" **desmarcado**.
Depois, no servidor:

```bash
GIT_SSH_COMMAND="ssh -i ~/.ssh/github" git clone git@github.com:GabrielDaFontouraBarbosa/STREAMA-AI-MANO.git /opt/blink
```

```bash
git -C /opt/blink config core.sshCommand "ssh -i ~/.ssh/github"
```

## 4. Configurar e subir

```bash
cd /opt/blink/deploy/hetzner && cp .env.example .env && nano .env
```

Preencha:

- **`BLINK_HOST`:** sem domínio, use o IP com traços + `.sslip.io`, por
  exemplo `5-75-12-34.sslip.io`. É grátis e aponta para o seu IP.
- **As variáveis do Render**, menos `PUBLIC_URL`, que o compose monta
  sozinho a partir do `BLINK_HOST`.
- **`DISCORD_TOKEN`:** deixe **vazio** por enquanto. O bot ainda está no
  Render, e dois bots com o mesmo token respondem tudo em dobro.

Salve com `Ctrl+O`, Enter e `Ctrl+X`. Depois suba:

```bash
docker compose up -d --build
```

Para acompanhar o log (saia com `Ctrl+C`):

```bash
docker compose logs -f app
```

Abra `https://5-75-12-34.sslip.io` no navegador. Teste:

- entrar na conta;
- abrir uma sala;
- assistir pelo celular **no 4G** (fora do Wi-Fi).

Se o HTTPS não abrir, o `docker compose logs caddy` mostra o motivo. Se o
problema for o `sslip.io`, troque por um subdomínio grátis do DuckDNS ou por
um domínio seu.

## 5. Discord: apontar para o servidor novo

No portal do Discord (app `1557862811047165992`):

1. **OAuth2 → Redirects:** adicione
   `https://5-75-12-34.sslip.io/api/auth/callback/discord`.
2. **Activities → URL Mappings:** troque o alvo do `/` para
   `5-75-12-34.sslip.io`.

## 6. Mudar o bot de lugar

1. No **Render** → **Environment**: apague o `DISCORD_TOKEN` e salve. Isso
   desliga o bot de lá.
2. No servidor: `nano .env`, cole o `DISCORD_TOKEN` e depois rode:

```bash
docker compose up -d
```

3. No Discord: teste o `/live` e o botão "Assistir aqui no Discord".

## 7. Desligar o Render

Quando tudo funcionar por alguns dias: no Render → **Settings** →
**Suspend Web Service**.

Os links antigos `streama-ai-mano.onrender.com` param de funcionar, e quem
usava o site precisa entrar de novo (o login fica preso ao endereço).

---

## Atualizar depois de um merge no `master`

```bash
sh /opt/blink/deploy/hetzner/atualizar.sh
```

Ele puxa o código, refaz a imagem e sobe a versão nova. A live que estiver
rolando cai por alguns segundos.

## O que muda em relação ao Render

- **O servidor não dorme.** O "se cutucar a cada 10 min" desliga sozinho,
  porque só liga quando há a variável `RENDER`.
- **O bot não esquece os anúncios:** o `lives.json` fica num volume que
  sobrevive a redeploy.
- **IP do visitante:** vem do Caddy pelo `X-Forwarded-For`. Por isso o app
  **não pode** ter porta aberta para fora. Não adicione `ports:` no `app`.
- **Atraso:** o servidor fica na Alemanha (~200 ms ida e volta do Brasil).
  Quem assiste pelo navegador não sente, porque o vídeo vai direto do host.
  Quem assiste pelo Discord recebe o vídeo uns 0,1 s mais tarde.
- **Banco:** se o projeto do Neon estiver nos EUA, cada consulta atravessa o
  oceano. Para 4 pessoas é aceitável. Dá para recriar o Neon em Frankfurt
  depois, se incomodar.
- **Manutenção:** o Ubuntu instala as atualizações de segurança sozinho. De
  vez em quando, rode `reboot`: o Docker e o Blink voltam sozinhos.
