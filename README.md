# finanzas

App de finanças pessoais que roda no seu computador. Seus dados ficam num arquivo SQLite seu.

![Visão geral](docs/screenshots/visao-geral.png)

> As telas acima e abaixo usam dados fictícios.

> [!WARNING]
> O app **não tem login**. Publique a porta só em `127.0.0.1` (é o padrão daqui) e nunca o exponha na internet ou numa rede que você não controla.

## O que faz

- Lançamentos, contas, cartões com fatura, categorias e tags
- Parcelamentos, contas fixas e transferências
- Conciliação do que você lançou à mão com o que veio do banco
- Compras divididas: só a sua parte conta como despesa, o resto vira reembolso a receber, com recebimento parcial e a opção de cobrar só parte; quem pagou em dinheiro (inclusive a mais) reajusta a divisão ou inteira a parte de outra pessoa
- Planejamento por salário, agenda, relatórios (com calendário em mapa de calor) e limite de gastos por mês
- Score próprio, capacidade de crédito, previsão de saldo, riscos e oportunidades
- Conexão bancária pela Pluggy (uso pessoal), com sincronização a cada 24 horas
- Categorização pelo seu histórico e, se quiser, por IA (qualquer API compatível com a da OpenAI)
- Servidor MCP para agentes locais, Siri no iPhone, widgets e atalhos no ícone do app
- Exportar e importar todos os dados, ver o espaço ocupado e limpar a conta

| | |
|---|---|
| ![Lançamentos](docs/screenshots/lancamentos.png) | ![Fatura do cartão](docs/screenshots/cartao.png) |
| ![Planejamento](docs/screenshots/planejamento.png) | ![Limite de gastos](docs/screenshots/limites.png) |
| ![Relatórios](docs/screenshots/relatorios.png) | ![Reembolsos](docs/screenshots/reembolsos.png) |
| ![Assistentes](docs/screenshots/configuracoes.png) | ![Backup](docs/screenshots/backup.png) |

## Instalar com Docker (só a imagem)

Precisa apenas do Docker. A imagem é `ghcr.io/jpsdm/finanzas` (amd64 e arm64).

```sh
docker run -d --name finanzas --restart unless-stopped \
  -p 127.0.0.1:3210:3210 \
  -v finanzas-data:/app/data \
  ghcr.io/jpsdm/finanzas:latest
```

Abra http://127.0.0.1:3210.

Enquanto o pacote for privado, é preciso entrar antes, com um token que tenha o escopo `read:packages`:

```sh
docker login ghcr.io -u SEU_USUARIO
```

### Com docker compose

Baixe o [`compose.yaml`](compose.yaml) para uma pasta, crie ao lado um `.env` (opcional, modelo em [`.env.example`](.env.example)) e rode:

```sh
docker compose up -d
```

### Atualizar

```sh
docker compose pull && docker compose up -d
```

As atualizações do banco são aplicadas sozinhas ao abrir. Baixe um backup antes.

### Construir a imagem você mesmo

```sh
docker build -t finanzas .
```

## Configuração

Tudo é opcional. Sem nenhuma variável, o app funciona só com lançamentos manuais. Com Docker, coloque num arquivo `.env` (compose) ou use `--env-file` (docker run).

| Variável | Para quê |
|---|---|
| `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` | Conexão bancária |
| `AI_MODEL` | Modelo de IA; obrigatório para usar IA |
| `AI_API_KEY` | Chave da API (vazia em servidor local) |
| `AI_BASE_URL` | Outro provedor; vazio usa a OpenAI |
| `AI_REASONING_EFFORT` | `none` ou `low`, em modelos com raciocínio |
| `TZ` | Fuso dos horários na tela (na imagem: `America/Sao_Paulo`) |
| `FINANZAS_DB` | Outro arquivo de banco, por exemplo `file:data/teste.db` |
| `PLUGGY_MOCK` | `1` simula um banco com dados fictícios |

### Banco (Pluggy, uso pessoal)

1. Em https://meu.pluggy.ai conecte os bancos e abra “Acesso à API”.
2. Preencha `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` e reinicie.
3. Em “Conexão bancária”, cole o `itemId` de cada banco.

### IA

Cada função pode ser desligada em **Configurações → Assistentes**; desligada, o app usa só o seu histórico.
Com Ollama no computador e o app no Docker, use `AI_BASE_URL=http://host.docker.internal:11434/v1`.

## Score e riscos

Em **Score e riscos** (no celular, **Mais → Score e riscos**) o app dá uma nota de 0 a 1000 a partir de cinco fatores:

| Fator | Peso | Como é medido |
|---|---|---|
| Pagamentos em dia | 35 | juros, multas e faturas pagas com atraso em 12 meses, mais as contas vencidas |
| Renda comprometida com parcelas | 25 | parcelas e empréstimos do mês que vem sobre a renda |
| Uso do limite dos cartões | 15 | limite tomado sobre o limite total |
| Reserva de emergência | 15 | saldo das contas em meses de despesa |
| Sobra no fim do mês | 10 | quanto da renda sobra nos últimos meses |

Precisa de três meses inteiros de histórico (o primeiro não conta) e de renda registrada. Fator sem dados sai da conta.
A previsão soma o que já está marcado ao gasto variável de costume e mostra uma faixa. Riscos e oportunidades são regras
sobre os seus números; não há modelo de machine learning.

**Não é o score da Serasa nem a análise de um banco.** Eles usam modelos próprios e dados que o app não tem; a tela lista
os [fatores publicados pela Serasa](https://www.serasa.com.br/score/blog/como-calculado-score/) e quais o app enxerga.
A referência de 30% da renda é prática de mercado, não uma regra do Banco Central.

Com a IA configurada, o botão **Analisar com IA** envia as notas, os totais e a previsão (sem descrições, nomes ou
categorias) e recebe uma explicação. A IA não calcula nem altera o score.

## Backup

Em **Configurações → Dados e backup** você baixa um arquivo `.db` com tudo e pode importá-lo depois. Antes de importar, o app guarda uma cópia do que existia na pasta de dados.

O arquivo **não é criptografado**. As chaves de API não vão junto.

A mesma tela (no celular, **Ajustes**) mostra o espaço ocupado por tipo de dado e tem o **Limpar conta**, que apaga tudo e
volta às categorias iniciais. No computador, uma cópia `antes-de-limpar-*.db` é salva antes; no celular, exporte o backup antes.
O aparelho limpo sai do pareamento, e o outro continua com os dados dele. **Atenção:** ao parear, o celular passa a ficar
igual ao computador; se você limpou o computador, exporte o backup do celular antes de parear de novo.

## Rodar pelo código

Precisa do Node 24.

```sh
npm ci
cp .env.example .env.local   # opcional
npm run dev                  # web em http://127.0.0.1:3210 e o Expo, juntos (dev:web ou dev:mobile para um só)
```

```sh
npm run typecheck
npm test
npm run db:generate          # depois de mudar o schema
```

- `packages/core` regras compartilhadas entre computador e celular:
  - `src/domain` regras puras (centavos, datas, fatura, parcelas, conciliação)
  - `src/features` casos de uso
  - `src/db` schema Drizzle; as migrations ficam em `packages/core/drizzle/`
  - `src/pluggy` cliente da API e banco simulado; `src/ai` cliente de IA
- `apps/web` o app do computador (Next.js): telas em `src/app` e `src/ui`
- `apps/mobile` o app do celular (Expo): telas em `app/`

## Agentes locais (MCP)

Um agente rodando no mesmo computador pode consultar e lançar no finanzas. Em *Configurações → Agentes (MCP)*, ligue o
servidor e copie o comando (ou o JSON) com o token:

```sh
claude mcp add --transport http finanzas http://127.0.0.1:3210/api/mcp --header "Authorization: Bearer SEU_TOKEN"
```

Ferramentas: resumo do mês (receitas, despesas, saldo, categorias, limites, faturas, contas a pagar e a receber), listar
lançamentos, contas, categorias, tags e pessoas; criar despesa (com divisão, tags, parcelas ou conta fixa), receita,
transferência, tag e categoria; e editar um lançamento. Não há ferramenta de exclusão.

O servidor nasce desligado, só responde a `localhost` ou `127.0.0.1` e exige o token, que não vai para o backup nem para o
celular. Quem tiver o token lê e altera os seus dados.

## App do celular (Android e iPhone)

O mesmo banco e as mesmas regras do computador: **Início**, **Fluxo de caixa** com busca, filtros, períodos, exclusão em
lote e conciliação; lançamento com parcelas, conta fixa, divisão e tags; **Meu salário**, **Agenda**, **Pessoas**,
**Relatórios**, **Limites** (com sugestão por IA), faturas e cadastros. Os lembretes por notificação e a importação de backup
ainda não existem no celular.

**Banco e IA no celular (opcional).** Em *Mais → Ajustes* informe as chaves da Pluggy e da IA. Elas ficam cifradas no
aparelho (Keychain no iPhone, Keystore no Android), fora do banco de dados, do backup e da sincronização. Com elas, os bancos
são buscados em *Mais → Conexões com o banco* e ao abrir o app.

**Instalar.** Cada release traz os arquivos:

- **Android:** baixe o `.apk` no aparelho e permita instalar de fonte desconhecida.
- **iPhone:** o `.ipa` sai sem assinatura. Instale com [AltStore](https://altstore.io) ou [Sideloadly](https://sideloadly.io) usando o seu Apple ID; com conta gratuita é preciso renovar a cada 7 dias.

**Siri (iPhone).** No app instalado (não funciona no Expo Go), sem configurar nada:

- “Registrar despesa no finanzas” / “Registrar receita no finanzas”: a Siri pergunta o valor e a descrição.
- “Qual meu saldo no finanzas”: fala o saldo das contas e o gasto do mês (pede desbloqueio).

A Siri só **anota** o pedido; ele é lançado quando você abrir o app, com a sugestão de categoria de sempre. Sem conta informada,
vale a do seu último lançamento. O saldo falado é o da última vez que o app esteve aberto. As ações também aparecem no app
Atalhos. Em português a Siri pode ouvir “finanças”, por isso o app declara esse nome alternativo. O valor não cabe na frase: diga
a frase e responda às perguntas. Se a Siri falhar, teste a ação tocando nela no app Atalhos.

**Atalhos no ícone.** No iPhone e no Android, segure o ícone para abrir direto uma despesa ou receita nova. No Android,
comando de voz pelo Gemini ainda não é possível: o [AppFunctions](https://developer.android.com/ai/appfunctions) está
restrito a parceiros.

**Widgets.** Há dois: *Saldo* (saldo das contas e gasto do mês, com um olho para ocultar os valores) e *Lançar* (botões de
despesa e receita). Eles mostram os números da última vez que o app esteve aberto.

No iPhone:

- O olho pede iOS 17 ou mais novo.
- Ao instalar, **mantenha a extensão do app** (o AltStore pergunta se deve removê-la); sem ela não há widgets. Ela conta
  como mais um identificador no limite da conta gratuita da Apple.
- Os widgets dependem do *App Group*, que o AltStore registra sozinho. No Sideloadly isso não foi verificado.

**Sincronizar com o computador** (mesma rede Wi-Fi):

1. No computador, abra *Configurações → Celular*, confira o IP e ligue a sincronização.
2. No celular, toque no elo no topo do *Início* e leia o QR code (só há o QR code, não há texto para colar).

Em *Configurações → Celular*, cada aparelho aparece com tipo, modelo, IP e a última sincronização. Ao tocar nele dá para pedir
para **sincronizar novamente** (o celular atende assim que o app estiver aberto) ou **esquecer** o aparelho.

A primeira vez **substitui** os dados do celular pelos do computador. Depois, cada sincronização leva as mudanças nos dois
sentidos; no mesmo campo vale a alteração mais recente. Quem inicia é sempre o celular. O conteúdo vai cifrado com a chave do
QR code, e a porta `3211` só atende a sincronização. Se o Windows perguntar, permita o acesso em redes privadas.

**Chave do Android.** Sem chave própria o APK sai assinado com a de depuração do modelo, que é pública. Antes de distribuir,
crie a sua, guarde o arquivo e a senha (perdê-los obriga a desinstalar o app, apagando os dados do celular) e cadastre os
segredos no GitHub:

```sh
keytool -genkeypair -v -keystore finanzas.keystore -alias finanzas -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 finanzas.keystore | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEY_ALIAS --body finanzas
gh secret set ANDROID_KEYSTORE_PASSWORD
```

**No Expo Go:** se os botões do canto superior direito não responderem, chacoalhe o celular e desligue **Tools button**: o botão
flutuante do Expo Go fica por cima deles. No app instalado ele não existe.

## CI/CD

- **Pull request para a `main`:** tipos, testes, build, `npm audit`, busca de segredos (gitleaks), imagem Docker com teste de
  subida e varredura de CVEs (Grype), mais o build do APK e do IPA. Falha em vulnerabilidade alta ou crítica que já tenha
  correção. O merge fica bloqueado até tudo passar. Push em branch sem PR não roda nada.
- **Merge na `main`:** nada é reconstruído. A release publica a imagem, o APK e o IPA que o PR gerou. Se não houver PR testado
  para aquele código (push direto, fork ou mais de 30 dias), testa e constrói antes de publicar.
- **Toda segunda-feira:** a mesma verificação, para pegar vulnerabilidades novas.
- O Dependabot propõe as atualizações.

Para lançar uma versão, suba o número no PR. Web e celular têm versões separadas. A release reúne tudo (imagem Docker, APK e
IPA) e leva o número da web (`vX.Y.Z`); quando só o celular muda, leva o dele (`mobile-vX.Y.Z`). Sem número novo, o merge não
publica nada.

```sh
npm version patch -w @finanzas/web --no-git-tag-version       # a web mudou
npm version patch -w @finanzas/mobile --no-git-tag-version    # o celular mudou
```

O Android só atualiza o app instalado se a versão do celular subir.

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE). Em resumo (vale o texto da licença): você pode usar, estudar, modificar e compartilhar
o finanzas e as suas alterações para fins **não comerciais**, como o uso pessoal. Uso comercial não é permitido. Contribuições da
comunidade são bem-vindas. As bibliotecas de terceiros seguem as próprias licenças.
