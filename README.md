# App do Consultor — módulo de Visitas Técnicas

Versão do app: **3.5.0** (offline) · versão da API: **2.0.0**.

A visita técnica agora é feita inteira sem conexão: fica guardada no aparelho, cifrada, e sobe sozinha quando a rede volta, sem nunca duplicar.

## Documentos da entrega

| Item | Onde |
|---|---|
| A. Diagnóstico do código herdado | [docs/A-diagnostico.md](docs/A-diagnostico.md) |
| B. Dimensionamento com os dados | [docs/B-dimensionamento.md](docs/B-dimensionamento.md) · script [analise/analise.mjs](analise/analise.mjs) · saída [analise/resultado.md](analise/resultado.md) |
| C. Arquitetura offline | [docs/C-arquitetura-offline.md](docs/C-arquitetura-offline.md) |
| D. Implementação | este README, `api/` e `mobile/` |
| E. Plano de 90 dias | [docs/E-plano-90-dias.md](docs/E-plano-90-dias.md) |

## Estrutura

```
app-consultor/
├── api/                    API Node.js (Express + TypeScript)
│   ├── src/routes/visitasV2.ts   PUT idempotente da visita e das fotos
│   ├── src/routes/visitasV1.ts   rotas antigas, corrigidas, para apps 3.4
│   ├── src/db.ts                 banco em memória (dev/testes)
│   ├── db/schema.sql             esquema PostgreSQL de produção (UNIQUE = idempotência)
│   └── test/                     testes (vitest), incluindo ponta a ponta com o motor do app
├── mobile/                 App React Native (Expo SDK 58)
│   ├── src/nucleo/               regras, contrato e motor de sincronização (TypeScript puro, testado em Node)
│   ├── src/armazenamento/        SQLite cifrado, arquivos de foto, sessão no Keychain/Keystore
│   ├── src/sync/                 envio HTTP, gatilhos e tarefa em segundo plano
│   └── src/screens/              login, lista com pendências, fluxo da visita em 6 etapas
├── analise/                Script do dimensionamento (lê ../dados/dados/*.csv)
└── docs/                   Documentos A, B, C e E; capturas da demonstração em docs/demo/
```

## Pré-requisitos

- **Node.js 22 ou mais recente** (testado com Node 26).
- Para o app, um destes:
  - **Android**: emulador do Android Studio (API 34+) ou celular Android com o app **Expo Go** para o SDK 58;
  - **iOS**: iPhone com **Expo Go** para o SDK 58, ou simulador do Xcode (só no macOS).

## 1. API

```powershell
cd api
npm install
npm run dev
```

Sobe em `http://localhost:3333` com banco em memória e dados de exemplo. Usuário de teste: `ana.souza@exemplo.com` / `campo123` (o segundo, `bruno.lima@exemplo.com`, tem a mesma senha).

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` | `3333` | Porta |
| `TOKEN_SECRET` | aleatório a cada início | Segredo que assina os tokens. **Obrigatório em produção**; sem ele, reiniciar a API invalida os logins |
| `CORS_ORIGENS` | `http://localhost:8081,http://localhost:19006` | Origens web permitidas (o app nativo não usa CORS) |
| `VERSAO_MINIMA_APP` | `3.3.0` | Versão mínima informada em `GET /config/app`; abaixo dela o app 3.5+ mostra "atualize" |
| `NODE_ENV` | — | `production` exige `TOKEN_SECRET` |

Outros comandos: `npm test` (testes), `npm run typecheck`, `npm run build` e `npm start` (versão compilada).

## 2. Testes

```powershell
cd api
npm test
```

```powershell
cd mobile
npm test
```

Na API (vitest, servidor HTTP real em porta aleatória):

- `v2-visitas.test.ts`: reenvio da mesma visita 5 vezes → 1 registro; **10 envios simultâneos** → um 201 e nove 200; conteúdo diferente com o mesmo id → 409; regras RN01–RN08 e sinalizações; RN08 com dois consultores, nas duas ordens de chegada, dá o mesmo resultado.
- `v2-fotos.test.ts`: **conexão derrubada no meio do envio de uma foto** → nada gravado e o reenvio completa sem duplicar; resposta perdida → reenvio devolve 200; corpo truncado → 422; 10 envios simultâneos da mesma foto → 1 foto; limite de 5 MB.
- `e2e-sincronizacao.test.ts`: o **motor de sincronização do app** contra a API real: visita registrada em "modo avião" e enviada quando a rede volta; queda na 2ª de 4 fotos; resposta da visita perdida e 3 reenvios forçados; 3 visitas na fila.
- `seguranca.test.ts` e `v1-legado.test.ts`: dono da visita conferido, CPF fora das respostas, limite de tentativas de login, sem stack nas respostas, deduplicação das rotas antigas.

No app (vitest, sem emulador): motor de sincronização (espera exponencial, classificação de respostas, retomada de fotos, execução única), regras da visita e versão mínima.

## 3. App

```powershell
cd mobile
npm install
npx expo start
```

- **Emulador Android**: com a API rodando, pressione `a`. O emulador enxerga o computador em `10.0.2.2:3333`, já configurado.
- **Celular físico** (Android ou iPhone, na mesma rede Wi-Fi do computador): copie `mobile/.env.example` para `mobile/.env`, troque pelo IP do computador e leia o QR code com o Expo Go.

  ```
  EXPO_PUBLIC_API_URL=http://192.168.0.10:3333
  ```

  No Windows, libere a porta 3333 no firewall para a rede privada.

Rode o `expo start` num terminal comum. Com `CI=1` o Metro não observa os arquivos e o app continua com o código antigo depois de uma alteração.

O primeiro login precisa de rede: é quando o app baixa a carteira de produtores e o catálogo de produtos, que ficam guardados para trabalhar sem sinal.

## 4. Roteiro de demonstração (modo avião)

1. Com a API rodando e o app aberto, entre com `ana.souza@exemplo.com` / `campo123`.
2. **Desligue a rede.** No celular, ative o modo avião. No emulador Android, use o painel rápido ou:

   ```powershell
   adb shell cmd connectivity airplane-mode enable
   ```

   O topo da lista mostra **● Sem conexão**.

   Para simular **servidor fora do ar** com o aparelho conectado, bloqueie a porta da API dentro do emulador (imagens "Google APIs", que aceitam `adb root`) e desbloqueie depois trocando `-I` por `-D`:

   ```powershell
   adb root
   adb shell "iptables -I OUTPUT -d 10.0.2.2 -p tcp --dport 3333 -j REJECT --reject-with tcp-reset"
   ```

   Parar a API com Ctrl+C também serve, desde que ela tenha subido com `TOKEN_SECRET` definido; sem ele, ao reiniciar a API o login do app deixa de valer e a visita fica esperando um novo login. Nos dois casos o topo continua "Conectado" e as tentativas falham com espera crescente.
3. Toque em **+ Nova visita técnica** e faça as 6 etapas:
   - **Check-in**: escolha "Fazenda Boa Vista". Para cair dentro do raio no emulador, defina a localização em *Extended controls → Location* como `-17.7923, -50.9192`; fora do raio a visita é aceita e marcada para o gestor (RN03).
   - **Checklist**: cultura, estádio e uma ocorrência; se for de nível **alto**, o app exige 2 fotos dela (RN04).
   - **Fotos**: de 1 a 10 (no emulador, a câmera virtual serve).
   - **Recomendações**, **Confirmação** (nome de quem acompanhou) e **Retorno** (atalhos de +7 a +60 dias).
   - **Concluir**. Nada espera a rede.
4. Na lista, a visita aparece como **Aguardando envio**, com "0/N fotos enviadas". Feche o app à força e abra de novo: a visita continua lá. Uma visita interrompida no meio volta como **Em preenchimento**, na etapa em que parou, com o que já foi digitado.

   No Expo Go o código do app vem do computador (Metro) a cada abertura: em modo avião, o app fechado à força só abre de novo quando a rede volta. Para testar o fechamento forçado sem rede, use um build próprio (`npx expo run:android`) ou o bloqueio da porta da API descrito no passo 2, que deixa o Metro acessível.
5. **Religue a rede** (`adb shell cmd connectivity airplane-mode disable`). A volta da rede dispara o envio na hora: a visita passa por **Enviando…** e fica **Sincronizada**, e aparece em "Histórico no servidor". Se a simulação foi parar a API, suba-a de novo e toque em **Sincronizar agora** (ou espere a próxima tentativa automática, cujo horário aparece ao tocar na visita).
6. Para conferir no servidor:

   ```powershell
   $token = (Invoke-RestMethod -Method Post http://localhost:3333/auth/login -ContentType "application/json" -Body '{"email":"ana.souza@exemplo.com","senha":"campo123"}').token
   Invoke-RestMethod http://localhost:3333/v2/visitas -Headers @{ Authorization = "Bearer $token" } | Format-Table checkinEm, status, qtdFotos, qtdRecomendacoes
   ```

   Uma linha por visita, com status `concluida` e o número certo de fotos, mesmo que a rede tenha caído e voltado várias vezes.

### Resultado no emulador (02/12/2026)

Android 15 (API 35, imagem Google APIs x86_64) no Windows 11, Expo Go para o SDK 58, API local com os dados de exemplo. Capturas em [docs/demo/](docs/demo/).

| Teste | O que aconteceu |
|---|---|
| Visita inteira em **modo avião** (Fazenda Boa Vista: ocorrência de nível alto com 2 fotos dela, 3 fotos, 1 recomendação, confirmação, retorno em +15 dias) | Concluída sem rede. A lista mostrou **Aguardando envio · 0/3 fotos enviadas**; o servidor continuava só com as 2 visitas de exemplo |
| Modo avião desligado, sem tocar em nada | **Sincronizada em 6 s**. Servidor com 3 visitas: a nova `concluida`, 3 fotos, 1 recomendação, check-in com a hora do aparelho (12:40:18) e o retorno do produtor atualizado para 17/12 |
| Check-in a 84,8 km da sede (Sítio Esperança) | Aviso na tela e visita aceita; chegou ao servidor com a sinalização `checkin_fora_do_raio` (RN03) |
| Servidor inacessível (porta bloqueada) e app **fechado à força na etapa 2** | Reabriu sem pedir login, com o rascunho **Em preenchimento · etapa 2 de 6**, cultura e ocorrência preservadas. **O estádio digitado se perdeu**: texto só era gravado no "Avançar". Corrigido (ver abaixo) |
| Mesmo teste depois da correção | "V8" no banco do aparelho menos de 1 s depois de digitado e de volta na tela após o fechamento forçado; o mesmo com o nome de quem acompanhou (etapa 5) |
| Visita concluída com o servidor inacessível e app **fechado à força** | Reabriu com a visita **Aguardando envio** e tentou de novo sozinho ao abrir |
| Porta liberada, sem tocar em nada | **Sincronizada em 51 s** (próxima tentativa da espera crescente). Servidor com 4 visitas, **nenhuma duplicada** depois de 2 tentativas falhas e 2 fechamentos forçados. O retorno da produtora ficou em 10/12, o mais próximo (RN08) |
| Fotos no aparelho depois da confirmação do servidor | Pasta de fotos vazia (RN11) |

**Corrigido durante a demonstração:** estádio, nome de quem acompanhou e data do retorno ficavam só na memória da tela até o "Avançar". Agora vão para o SQLite 0,4 s depois da última tecla, e na hora se o app for para segundo plano ([VisitFlowScreen.tsx](mobile/src/screens/VisitFlowScreen.tsx)), por um UPDATE que só age enquanto a visita é rascunho (`salvarRascunho` em [repositorioSqlite.ts](mobile/src/armazenamento/repositorioSqlite.ts)). A mensagem de falha de rede passou a ser "Sem conexão com o servidor. Nova tentativa automática.", que vale também para servidor fora do ar; as capturas mostram o texto anterior.

**Não coberto no emulador:** iPhone; a cifra SQLCipher (não existe no Expo Go); a tarefa em segundo plano (os envios aconteceram com o app aberto); a queda no meio do upload de uma foto, coberta só pelos testes automatizados.

## 5. Android e iOS: o que muda

A demonstração foi executada em **Android** (emulador com Expo Go, resultado na seção 4). No **iOS** o mesmo código roda, com estas diferenças:

| Assunto | Android | iOS |
|---|---|---|
| Rodar | Emulador no Windows, macOS ou Linux, ou aparelho | Simulador só no macOS (`i` no `expo start`); no Windows, iPhone físico com Expo Go e `mobile/.env` |
| Câmera | Câmera virtual no emulador | O simulador não tem câmera: em desenvolvimento o app abre a galeria no lugar |
| App morto com a câmera aberta | Acontece no Android; a foto é recuperada ao reabrir (`getPendingResultAsync`) | A câmera abre dentro do app, sem esse caso; em compensação o iOS encerra apps em segundo plano com mais frequência (o rascunho é gravado a cada alteração) |
| Sincronização em segundo plano | WorkManager: a cada 15 min no mínimo, quando há rede; funciona no Expo Go | BGTaskScheduler: quando o sistema decidir. **Não roda no Expo Go**; exige build de desenvolvimento (`npx expo run:ios`) ou de loja. Com o app aberto, a sincronização funciona igual |
| Upload das fotos | Com o app aberto ou na janela da tarefa | URLSession em segundo plano: continua se o consultor bloquear a tela |
| Cifra do banco (SQLCipher) | Só em build de desenvolvimento ou de loja; no Expo Go vale a criptografia do sistema | Igual |
| Textos de permissão | Diálogos do sistema | Os textos do `app.json` só aparecem em build próprio; o Expo Go usa os dele |
| HTTP para o computador | Liberado | Liberado só para rede local (ATS com `NSAllowsLocalNetworking`); produção usa HTTPS |

## 6. Dimensionamento (item B)

```powershell
node analise/analise.mjs > analise/resultado.md
```

Lê os CSVs de `../dados/dados` (a pasta `dados` ao lado de `app-consultor`). Para outra pasta: `node analise/analise.mjs C:\caminho\dos\csv`.

## 7. Produção

- Banco: PostgreSQL com [api/db/schema.sql](api/db/schema.sql). Em banco já existente, rodar antes [api/db/saneamento-legado.sql](api/db/saneamento-legado.sql), que marca as cópias criadas pela v1 e cria a view do relatório sem elas.
- `TOKEN_SECRET` obrigatório; HTTPS na frente da API.
- Builds de loja pela EAS (`eas build`), a configurar conforme o [plano de 90 dias](docs/E-plano-90-dias.md).
