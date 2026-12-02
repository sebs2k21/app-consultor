# A. Diagnóstico do código herdado

Código analisado: app 3.4.0 (Expo SDK 51, React Native 0.74) e API 1.8.2 (Express), como chegaram da consultoria. Cada problema foi lido no código e, quando possível, conferido com a telemetria de 01/10 a 14/11 (números em [B-dimensionamento.md](B-dimensionamento.md)).

**Classificação**

- **Corrigir já**: risco ativo hoje (vazamento de dado pessoal, visita perdida ou duplicada, versão que as lojas não aceitam). Entra na próxima versão.
- **Corrigir em 30 dias**: risco real, mas contido, mitigado por outra correção ou dependente de infraestrutura.
- **Dívida aceita**: o custo de corrigir agora é maior que o risco; fica registrada, com o gatilho que a reabre.

A coluna **Situação** diz o que esta entrega já resolveu. ★ marca os **dois problemas mais críticos** escolhidos para o item D, além do que o próprio offline resolve (justificativa no fim).

---

## 1. O que impede o funcionamento offline e faz a visita se perder

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| O1 | A visita só existe na memória da tela (20 `useState`); nada é gravado no aparelho. | `mobile/src/screens/VisitFlowScreen.tsx` (todo o componente) | Se o sistema fecha o app (troca para a câmera, pouca memória), a visita some. 501 visitas perdidas por `app_encerrado`, 12,7% das visitas no iOS. | Corrigir já | Resolvido: visita gravada em SQLite a cada alteração, inclusive o texto digitado (essa parte faltava e foi achada no teste de fechamento forçado no emulador) |
| O2 | Cada etapa precisa da API para avançar; o check-in exige resposta do servidor para criar o id da visita. | `fazerCheckin`, `enviarChecklist`… em `VisitFlowScreen.tsx` | Sem sinal não há visita: 734 perdidas no check-in, 100% das 725 visitas em `sem_sinal`. Fere a RN01. | Corrigir já | Resolvido: as 6 etapas são locais; o envio acontece depois |
| O3 | Falha de rede trava a tela em "Enviando..." para sempre: `enviarComRetry` lança `Error("Sem conexão")` depois de 3 tentativas, ninguém captura, e `setEnviando(false)` nunca roda. Não há tempo-limite nem botão de cancelar. | `enviarComRetry` e `if (enviando) return <ActivityIndicator/>` em `VisitFlowScreen.tsx` | É o "aplicativo fica carregando" da reclamação: o único jeito de sair é matar o app, e a visita vai junto. | Corrigir já | Resolvido: a rede não bloqueia a tela; envio com tempo-limite em segundo plano |
| O4 | Resposta de erro HTTP é tratada como sucesso: `enviarComRetry` devolve `resp.json()` sem olhar `resp.ok`; só o check-in confere `visita.erro`. | `VisitFlowScreen.tsx` | Um 500 ou 422 no checklist, nas fotos ou nas recomendações avança a tela e o dado se perde sem aviso. | Corrigir já | Resolvido: o motor classifica cada status (`motorSincronizacao.ts`) |
| O5 | Fotos em base64 com `quality: 1`, guardadas na memória e enviadas **todas num único POST** JSON. | `tirarFoto` e `enviarFotos` em `VisitFlowScreen.tsx` | Corpo de 11,6 MB na mediana e até 45 MB; em 2G e 3G o envio estoura 60 s (1.195 visitas perdidas). A 3.4.0 quase dobrou o tamanho por foto no Android (2,3 → 4,2 MB) e o abandono subiu de 31,9% para 39,5%. O base64 em memória ainda contribui para o sistema matar o app. | Corrigir já | Resolvido: foto redimensionada (1600 px, JPEG 0,6), gravada em arquivo e enviada uma a uma, em binário |
| O6 | Produtores e produtos são buscados na API a cada visita, sem cache e sem tratamento de erro. | `useEffect` de `VisitFlowScreen.tsx` | Sem rede a lista de produtores fica vazia e o consultor não consegue nem escolher a fazenda. | Corrigir já | Resolvido: catálogo em cache local, atualizado quando há rede |

## 2. Duplicidade

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| D1 | Reenvio automático (3 tentativas, 1 s) de POSTs que não são idempotentes: cada chamada cria registros novos. | `enviarComRetry` (app); `POST /visitas`, `/visitas/:id/fotos`, `/visitas/:id/recomendacoes` (`api/src/routes/visitas.ts`) | O servidor grava, a resposta não chega a tempo, o app reenvia: 187 visitas viraram 384 registros (197 cópias), 72 visitas têm 235 fotos a mais e há forte indício de recomendações dobradas. Fere a RN09. | Corrigir já | Resolvido: API v2 com UUID gerado no aparelho e `PUT` idempotente; v1 com deduplicação |
| D2 | O id da visita nasce no servidor, no check-in. O app depende da resposta para seguir; resposta perdida = registro órfão "em andamento" para sempre. | `POST /visitas` e `db.criarVisita` | 1.916 registros "em andamento" no relatório, que nunca vão concluir. | Corrigir já | Resolvido: id é UUID do aparelho; script de saneamento para o legado (`api/db/saneamento-legado.sql`) |

## 3. Segurança e dados pessoais (LGPD)

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| S1 ★ | Nenhuma rota de visita confere se a visita é do consultor (IDOR). `GET /visitas/:id` devolve o produtor completo, com CPF e coordenadas; `PATCH/POST /visitas/:id/...` alteram visita alheia. Ids sequenciais facilitam varrer tudo. | `api/src/routes/visitas.ts` | Qualquer consultor (ou quem tiver um token) lê os dados pessoais de todos os produtores e adultera visitas de colegas. Incidente de LGPD. | Corrigir já | Corrigido: dono conferido em todas as rotas (v1 e v2); 404 para visita alheia; testes em `api/test/seguranca.test.ts` |
| S2 ★ | "API key" fixa no código do app e da API (`MC-CONSULTORIA-2024-7f3a9c`). | `mobile/src/config.ts`, `api/src/middleware/auth.ts` | Qualquer um extrai do pacote do app; não protege nada e dá falsa sensação de segurança. | Corrigir já | Corrigido: removida; autenticação só por token. Apps antigos que ainda mandam o cabeçalho continuam funcionando (é ignorado) |
| S3 ★ | Senhas em texto puro, comparadas com `!==`; login sem limite de tentativas. | `api/src/db.ts`, `POST /auth/login` em `api/src/server.ts` | Vazamento do banco expõe as senhas; força bruta livre. | Corrigir já | Corrigido: hash scrypt com sal e comparação em tempo constante; 5 falhas em 15 min → 429 |
| S4 ★ | Sessões num `Map` em memória, sem expiração. | `api/src/middleware/auth.ts` | Token vale para sempre; cada reinício da API desloga todos (com a fila offline, isso pararia os envios até um novo login). | Corrigir já | Corrigido: token assinado (HMAC-SHA256) com validade de 30 dias, sobrevive a reinício e a várias instâncias |
| S5 ★ | Log do check-in grava nome, **CPF** e localização. | `console.log("check-in", …, produtor.cpf, lat, lng)` em `routes/visitas.ts` | Dado pessoal espalhado em arquivos e no serviço de logs, sem controle de acesso nem prazo. | Corrigir já | Corrigido: logs só com ids e `requestId` |
| S6 ★ | A lista de produtores manda o CPF para o aparelho. | `GET /catalogo/produtores` → `db.produtoresDoConsultor` | O consultor não precisa do CPF em campo; aparelho perdido expõe o dado (RN11). | Corrigir já | Corrigido: minimização, CPF não sai da API |
| S7 ★ | Erro responde com `err.message` e `err.stack`; registro inexistente vira 500 (ex.: `produtor.nome` de `undefined`, `Object.assign(undefined)`). | handler de erro em `api/src/server.ts`; `db.atualizarVisita` | Expõe caminhos e detalhes internos; qualquer id inválido derruba a requisição com stack. | Corrigir já | Corrigido: 404/400 explícitos e erro 500 genérico com `requestId` |
| S8 | Token e dados do consultor no AsyncStorage (texto puro). | `LoginScreen.tsx`, `App.tsx` | Em aparelho com root ou backup, o token é legível. Com a visita guardada offline, o problema passa a valer para os dados do produtor. | Corrigir já | Corrigido: token no Keychain/Keystore; banco local cifrado (SQLCipher) com chave no cofre do sistema |
| S9 | Limite de 50 MB para o corpo de **todas** as rotas. | `express.json({ limit: "50mb" })` em `server.ts` | Poucas requisições grandes esgotam a memória da API. | Corrigir já | Corrigido: 1 MB por padrão; 50 MB só na rota legada de fotos; v2 com 5 MB por foto |
| S10 | Nenhuma validação de entrada; `tsconfig` com `strict: false`. | rotas da API | Tipos errados e campos inesperados chegam ao banco; erros viram 500. | Corrigir já | Corrigido: validação com zod na v2 e no login; `strict: true` |
| S11 | O app pede localização **em segundo plano** sem usar. | `requestBackgroundPermissionsAsync` em `fazerCheckin` | Coleta excessiva (LGPD) e motivo de rejeição nas lojas (ver L2). | Corrigir já | Corrigido: só localização "durante o uso" |
| S12 | CORS liberado para qualquer origem e qualquer cabeçalho. | `server.ts` | Qualquer site pode chamar a API a partir do navegador (a versão web existe). Risco menor: app nativo não usa CORS. | Corrigir em 30 dias | Feito junto: lista de origens permitidas (`CORS_ORIGENS`) |
| S13 | Fotos em base64 dentro do banco relacional. | `db.criarFoto` | Banco e backups inflam; sem controle de acesso por objeto. | Corrigir em 30 dias | Pendente (infra): S3 com chave determinística; `api/db/schema.sql` já prevê `chave_s3` |
| S14 | Sem revogação remota de token (aparelho roubado). | `api/src/seguranca/token.ts` | Token roubado vale até 30 dias. Mitigado: banco local cifrado e dados sincronizados apagados em até 7 dias. | Corrigir em 30 dias | Pendente: lista de revogação ou token curto + renovação |
| S15 | Sem fixação de certificado (pinning). | cliente HTTP do app | Interceptação exigiria certificado instalado no aparelho. | Dívida aceita | TLS + ATS bastam hoje; pinning errado deixaria a frota offline sem conseguir sincronizar. Reabrir se houver MDM ou exigência de auditoria |

## 4. Regras de negócio que o código não cumpre

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| R1 | RN02: a data da visita é a hora em que a API recebeu o check-in. | `checkinEm: new Date().toISOString()` em `routes/visitas.ts` | Offline, a visita ficaria com a data da sincronização (horas ou dias depois). | Corrigir já | Corrigido: hora do aparelho com fuso; sinaliza relógio adiantado e envio após 72 h |
| R2 | RN03: fora do raio a API **bloqueia** (422), e a checagem vem desligada por padrão (`GEOFENCE_ATIVO`). | `routes/visitas.ts`, `api/src/config.ts` | Visita legítima perdida por GPS impreciso, ou nenhuma checagem. | Corrigir já | Corrigido: aceita e sinaliza (`checkin_fora_do_raio`, `checkin_sem_localizacao`) |
| R3 | RN04 e RN05: nenhuma regra de fotos (mín. 1, máx. 10, 2 por ocorrência alta); a foto não guarda data, hora nem local. | app e `POST /visitas/:id/fotos` | Visitas incompletas aceitas; evidência sem data e local. | Corrigir já | Corrigido no app e na API |
| R4 | RN06: o app lista produtos inativos; a API aceita qualquer `produtoId`. | `VisitFlowScreen.tsx`, `routes/visitas.ts` | Recomendação de produto descontinuado ou inexistente. | Corrigir já | Corrigido: app só oferece ativos; API aceita produto descontinuado depois da visita e sinaliza, recusa inexistente |
| R5 | RN07: a visita vira "concluída" no agendamento, mesmo sem confirmação. | `POST /visitas/:id/retorno` | Visita concluída sem quem acompanhou. | Corrigir já | Corrigido |
| R6 | RN08: a próxima visita é sobrescrita pela última gravação, sem faixa de datas e sem histórico. | `db.atualizarProximaVisita` | Com envios offline fora de ordem, prevaleceria a data que chegou por último, não a mais próxima. | Corrigir já | Corrigido: histórico por visita; vale a data mais próxima, independente da ordem de chegada; faixa 1–90 dias contada da data da visita |
| R7 | RN10 e RN11 não existem: nada mostra pendências; sair só apaga o token. | `App.tsx` | Consultor não sabe o que falta enviar; dados ficam no aparelho para sempre. | Corrigir já | Corrigido: painel de pendências e alerta em 48/72 h; limpeza em 7 dias; logout apaga o sincronizado e avisa do pendente |

## 5. Desempenho

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| P1 | A lista do app faz um `GET /visitas/:id` por visita, e cada resposta traz **todas as fotos em base64**, só para mostrar a contagem. | `VisitListScreen.tsx` | Dezenas de MB para abrir a tela inicial; em 3G a lista não carrega. | Corrigir já | Corrigido: a lista usa só o resumo |
| P2 | N+1 na API: `GET /visitas` faz 3 consultas por visita. | `routes/visitas.ts` | Tempo cresce com o histórico (25 ms por consulta no simulador → 7,5 s com 100 visitas). | Corrigir em 30 dias | Feito junto: uma passada com agregados (no PostgreSQL, um `JOIN … GROUP BY`) |
| P3 | Histórico sem paginação. | `GET /visitas` | Resposta cresce sem limite. | Corrigir em 30 dias | Pendente (o app mostra as 20 mais recentes) |

## 6. Publicação nas lojas

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| L1 ★ | Expo SDK 51, React Native 0.74, `targetSdkVersion 33`. | `mobile/package.json`, `mobile/app.json` (`expo-build-properties`) | O Google Play só aceita atualizações com target recente (API 35 desde ago/2025, e o mínimo sobe todo ano); a App Store exige build com Xcode e SDK atuais, que o SDK 51 não suporta. **Sem isso nenhuma correção, inclusive o offline, chega aos consultores.** | Corrigir já | Corrigido: Expo SDK 58, RN 0.88, React 19.3, target Android 36; `expo-doctor` sem pendências |
| L2 ★ | Permissões sem uso: `ACCESS_BACKGROUND_LOCATION`, `READ_CONTACTS`, `READ/WRITE_EXTERNAL_STORAGE`; no iOS, `UIBackgroundModes: location` e pedido de localização "sempre". | `mobile/app.json` | Google Play exige declaração e uso real de localização em segundo plano; a Apple rejeita modo de segundo plano sem função (diretriz 2.5.4) e permissões sem necessidade (5.1.1). | Corrigir já | Corrigido: removidas e bloqueadas (`blockedPermissions`), inclusive as que as bibliotecas adicionam |
| L3 ★ | Textos de permissão genéricos ("Precisamos da câmera."). | `mobile/app.json` (`infoPlist`) | A Apple rejeita texto que não explica o uso (5.1.1). | Corrigir já | Corrigido: textos que dizem para que serve; Face ID e sensor de movimento desligados |
| L4 ★ | Sem `versionCode`/`buildNumber`; `allowBackup` padrão do Android (ligado). | `mobile/app.json` | Build sem versão controlada; o backup do Android copiaria token e banco para a nuvem. | Corrigir já | Corrigido: 3.5.0 (350); `allowBackup: false`; ATS sem exceções, só rede local liberada para desenvolvimento |
| L5 | Declarações de privacidade das lojas (Data safety e "App Privacy": localização, fotos, nome) desatualizadas em relação ao que o app coleta. | Play Console / App Store Connect | Rejeição ou remoção do app. | Corrigir já (no envio da 3.5.0) | Fora do código: checklist no [plano de 90 dias](E-plano-90-dias.md) |

## 7. Qualidade e manutenção

| # | Problema | Onde | Risco | Classificação | Situação |
|---|---|---|---|---|---|
| Q1 | Nenhum teste automatizado (`"test": "echo \"sem testes\""`). | `mobile/package.json`, API | Qualquer mudança é às cegas, e a mudança para offline é grande. | Corrigir já | Feito: 43 testes na API (incluindo ponta a ponta com o motor do app) e 21 no app |
| Q2 | Toda a lógica numa tela de 320 linhas; rede, regra e interface misturadas; `any` em tudo. | `VisitFlowScreen.tsx` | Impossível testar a sincronização sem emulador. | Corrigir em 30 dias | Feito junto: núcleo puro em `mobile/src/nucleo` (regras, contrato, motor) testado em Node |
| Q3 | Sem relatório de falhas (crash) nem métricas da fila de sincronização. | app | Não daria para medir o resultado da mudança (plano de 90 dias). | Corrigir em 30 dias | Pendente: Sentry (ou similar) e eventos de fila |
| Q4 | Sem CI e sem build reproduzível (EAS). | repositório | Builds manuais, sem garantia de que o que foi testado é o que foi para a loja. | Corrigir em 30 dias | Pendente |
| Q5 | E-mail de teste pré-preenchido no login. | `LoginScreen.tsx` | Dado de teste no app de produção. | Corrigir em 30 dias | Feito junto: só em `__DEV__` |
| Q6 | Banco em memória no ambiente local. | `api/src/db.ts` | Diferença de comportamento entre local e produção (PostgreSQL). | Dívida aceita | Mantido para rodar sem infraestrutura. Mitigação: operações "verifica e insere" sem `await` no meio, reproduzindo o `ON CONFLICT`, e esquema de produção em `api/db/schema.sql`. Reabrir quando houver ambiente de homologação com PostgreSQL |
| Q7 | Rotas v1 continuam no ar. | `api/src/routes/visitasV1.ts` | Mantêm o modelo "uma etapa por vez" para quem não atualizar. | Dívida aceita | Necessárias enquanto houver app antigo; já com dono conferido e deduplicação. Desligar quando a versão mínima for a 3.5.0 (plano de 90 dias) |
| Q8 | Alvo web (react-native-web) mantido sem uso em campo. | `mobile/package.json` | Custo pequeno de manutenção. | Dívida aceita | Útil para desenvolvimento; a fila offline e a câmera não são suportadas na web |

---

## Por que S1–S7 e L1–L4 são os dois mais críticos

O offline resolve O1–O6, D1, D2 e R1–R7, porque é o próprio redesenho do fluxo. Fora dele, os dois problemas que escolhi corrigir já são:

1. **Segurança e dados pessoais (S1–S7)**. É o único problema que pode estar causando dano **agora**, sem depender de sinal ruim: qualquer consultor lê nome, CPF e coordenadas de todos os produtores e altera visitas de outros, e o CPF ainda vai para os logs. É incidente reportável pela LGPD e se explora com um token que 80 pessoas têm. A correção é barata e não depende do app (é só API), então vale também para quem não atualizar.
2. **Publicação nas lojas (L1–L4)**. Sem SDK atualizado e sem limpar as permissões, a versão offline não é aceita pelo Google Play nem pela App Store. Todo o resto depende disso para chegar aos consultores.

Ficaram de fora do "já", de propósito: S13 (S3 para as fotos) e S14 (revogação), que dependem de infraestrutura e estão mitigados; e P2/P3, que doem menos que a perda de visitas.
