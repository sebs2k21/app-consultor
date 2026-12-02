# C. Arquitetura do funcionamento offline

**Ideia central.** A visita é feita e guardada inteira no aparelho; a rede só transporta. O consultor nunca espera a API para avançar. Quando a visita é concluída, ela entra numa fila que envia **um JSON com a visita inteira** e depois **uma foto por vez**, sempre com identificadores gerados no aparelho, de modo que reenviar qualquer parte, quantas vezes for, nunca duplica nada.

```
 aparelho (offline)                                    API v2
 ┌───────────────────────────┐   PUT /v2/visitas/{uuid}        ┌──────────────────────┐
 │ 6 etapas → SQLite cifrado │ ─────────────────────────────▶  │ grava se não existe  │
 │ fotos → arquivos no app   │   (visita + lista de fotos)     │ (UNIQUE uuid)        │
 │ fila: estado + espera     │ ◀─── 201/200 + fotosPendentes ─ │ status aguardando_   │
 │                           │                                 │ fotos                │
 │                           │   PUT …/fotos/{uuidFoto} (bin)  │ confere SHA-256      │
 │                           │ ─────────────────────────────▶  │ grava se não existe  │
 │                           │ ◀────────── 201/200 ─────────── │ última foto →        │
 └───────────────────────────┘                                 │ concluida            │
                                                               └──────────────────────┘
```

Código: app em `mobile/src` (núcleo puro em `nucleo/`, SQLite em `armazenamento/`, envio em `sync/`); API em `api/src/routes/visitasV2.ts`.

---

## 1. Onde a visita fica guardada no aparelho

| Critério | AsyncStorage (atual) | **SQLite (expo-sqlite)** ✔ | MMKV | WatermelonDB / Realm | Arquivos JSON |
|---|---|---|---|---|---|
| Atomicidade (visita + fotos + fila numa transação) | Não | **Sim (transação, WAL)** | Não entre chaves | Sim | Não |
| Consultar a fila ("pendentes do consultor X cuja espera venceu") | Lê tudo e filtra em JS | **SQL com índice** | Lê tudo | Sim | Lê tudo |
| Volume | Limite padrão de 6 MB no Android | Sem limite prático | Arquivo mapeado em memória | Sem limite prático | Sem limite |
| Criptografia | Não | **SQLCipher, embutido no plugin oficial** | Sim | Realm sim; Watermelon via SQLCipher | Manual |
| Roda no Expo Go (demonstração sem build) | Sim | **Sim (sem cifra)** | Não | Não | Sim |
| Usável na tarefa em segundo plano | Sim | **Sim** | Sim | Sim | Sim |
| Custo e risco | Já está no app | Escrever SQL e migrações | Dependência nativa | Protocolo de sincronização próprio no servidor; o serviço de sync do Realm foi descontinuado pela MongoDB | Controle de concorrência manual |

**Escolha: SQLite via `expo-sqlite`, com as fotos como arquivos.**

- A visita tem partes que precisam mudar juntas (dados, fotos, estado na fila). Só SQLite e as bases "offline-first" dão transação; das duas, SQLite é a que não impõe um protocolo de sincronização no servidor.
- WatermelonDB e Realm resolvem um problema que não temos: edição concorrente do mesmo registro por várias pessoas. A visita é escrita por um consultor só e não muda depois de concluída; uma fila simples basta.
- AsyncStorage e MMKV são chave-valor: servem para preferências, não para uma fila consultável com centenas de fotos.
- Cada visita ocupa uma linha da tabela `visita` (etapas em JSON), as fotos ficam na tabela `foto` (metadados) e o arquivo em `Documentos/fotos/<uuid>.jpg`. Foto como BLOB no banco foi descartada: incharia o banco, passaria pela memória do JS e impediria o envio nativo direto do arquivo.
- WAL e transação a cada etapa: se o sistema matar o app no meio de uma gravação, a visita volta no último estado consistente. Migrações por `PRAGMA user_version` (`mobile/src/armazenamento/banco.ts`).
- O rascunho é gravado **a cada alteração**, não ao final da etapa. Foi a ausência disso que fez 501 visitas sumirem com `app_encerrado`. Toques (cultura, ocorrência, foto, recomendação) gravam na hora; texto digitado (estádio, nome de quem acompanhou, data do retorno) grava 0,4 s depois da última tecla, e na hora se o app for para segundo plano. Essa gravação de texto só altera a linha enquanto ela ainda é rascunho, então uma escrita atrasada não reabre uma visita já concluída nem recria um rascunho descartado.

## 2. Fila de envio

A fila é a própria tabela `visita` (padrão *outbox*): `estado`, `tentativas`, `proxima_tentativa_em`, `ultimo_erro`, `visita_enviada` e, em cada foto, `enviada`. Não há uma segunda estrutura que possa ficar dessincronizada da visita.

**Ciclo** (`mobile/src/nucleo/motorSincronizacao.ts`):

1. Seleciona as visitas do consultor em `pendente` (ou `enviando` interrompido) cuja espera já venceu, por ordem de conclusão.
2. Se a visita ainda não foi aceita: `PUT /v2/visitas/{uuid}` com o JSON completo (alguns KB). Grava `visita_enviada` e as sinalizações devolvidas.
3. Para cada foto não enviada: `PUT /v2/visitas/{uuid}/fotos/{uuidFoto}` com o binário. Cada foto aceita é marcada na hora.
4. Todas aceitas → `sincronizada`; os arquivos de foto são apagados.

**Como cada resposta é tratada**

| Resposta | O que o app faz |
|---|---|
| sem rede, tempo esgotado, 408, 425, 429, 5xx | Volta para `pendente` com espera exponencial: 15 s × 2ⁿ⁻¹, teto de 15 min, metade da espera aleatória (para 80 aparelhos não voltarem todos ao mesmo tempo quando o sinal volta). Interrompe o ciclo: as próximas visitas falhariam igual |
| 401 | Mantém a visita na fila e pede login; nada se perde |
| 404 em foto | O servidor não conhece a visita: reenvia a visita no próximo ciclo |
| 422 `conteudo_corrompido` | A foto chegou incompleta: reenvia (até 5 vezes) |
| 400, 409, 413, 422 de regra | `com_erro`, com a mensagem do servidor para o consultor; não insiste em loop |

**Gatilhos:** rede voltou (`expo-network`), app voltou para a frente, a cada 60 s com o app aberto, logo após concluir a visita, botão "Sincronizar agora" e a tarefa em segundo plano (item 6). Uma execução por vez por processo; chamadas simultâneas reaproveitam a que está em curso. Se a tarefa em segundo plano e o app rodarem juntos, o servidor continua sem duplicar (item 3).

**Alternativas descartadas**

- *Manter um envio por etapa*, agora com chave de idempotência: seriam 6 + N requisições em rede ruim e o servidor continuaria com visitas pela metade ("em andamento"). As regras que cruzam etapas (RN04 fotos × ocorrências, RN07 confirmação) também ficam mais simples de validar com a visita inteira.
- *Visita e fotos num único envio multipart*: é o lote gigante que a 3.4.0 já mostrou que falha (até 45 MB).

## 3. Reenvio sem duplicar (RN09)

**Todo registro tem um UUID v4 gerado no aparelho no momento em que nasce**: a visita no check-in, cada ocorrência, cada foto ao ser tirada, cada recomendação ao ser adicionada. O id viaja com o registro e é a chave única no servidor.

| O que | Como o servidor garante |
|---|---|
| Visita | `PUT /v2/visitas/{uuid}` cria se não existe (`UNIQUE (uuid)`, `INSERT … ON CONFLICT DO NOTHING`). Se já existe, compara o SHA-256 do corpo canônico (JSON com chaves ordenadas, sem a telemetria do app): igual → **200** com o estado atual e as fotos que faltam; diferente → **409**, nunca sobrescreve em silêncio; de outro consultor → **409** |
| Recomendações | Vêm dentro da visita, cada uma com seu UUID (`UNIQUE (uuid)`), gravadas na mesma transação: ou entram todas, uma vez, ou nenhuma |
| Fotos | `PUT …/fotos/{uuidFoto}`: só aceita foto declarada na visita, confere o SHA-256 declarado e grava se não existe (`UNIQUE (uuid)`); repetir devolve **200** |
| Próxima visita (RN08) | Um registro de histórico por visita (`PRIMARY KEY (visita_id)`); a data vigente é recalculada do histórico (a mais próxima depois da última visita), então o resultado é o mesmo em qualquer ordem de chegada |

O teste decisivo é a corrida: 10 `PUT` simultâneos da mesma visita resultam em **um** 201 e nove 200; o mesmo para a foto. No banco em memória a verificação e a inserção rodam sem `await` no meio; no PostgreSQL quem garante é a restrição `UNIQUE` (`api/db/schema.sql`).

**Por que o id no recurso e não um cabeçalho `Idempotency-Key`.** A chave em cabeçalho exige guardar a resposta por um prazo e expirar; uma visita offline pode chegar depois de dias. Com o UUID como identidade do recurso, a idempotência é permanente e não depende de cache.

**Apps antigos (v1).** Continuam funcionando com deduplicação: check-in repetido do mesmo consultor e produtor em 10 min reaproveita a visita vazia; foto igual (mesmo hash) e recomendação igual na mesma visita não entram de novo.

## 4. Fotos e queda de conexão no meio

**Captura** (`mobile/src/fotos/captura.ts`, `mobile/src/armazenamento/arquivos.ts`)

- Foto redimensionada para 1.600 px no lado maior, JPEG 0,6. Basta para identificar praga e doença e é uma fração dos 2–4 MB por foto da 3.4.0.
- Gravada na pasta do app (não na galeria; o app não pede acesso às fotos do aparelho), com SHA-256, data e hora com fuso e posição (RN05). Sem GPS, a foto é aceita com posição nula e a visita é sinalizada.
- Android pode matar o app enquanto a câmera está aberta: na volta, `getPendingResultAsync` recupera a foto tirada.

**Envio**

- Uma foto por requisição, em binário (`image/jpeg`), sem base64 (que aumenta o tamanho em 33%). Limite de 5 MB por foto.
- Upload nativo do arquivo (`File.upload` do `expo-file-system`): não passa pela memória do JS e, no iOS, usa sessão de URLSession em segundo plano, que continua se o consultor bloquear a tela.
- Tempo-limite proporcional ao tamanho: 30 s + 1 ms a cada 10 bytes (assume pelo menos 10 KB/s, abaixo do 2G).

**Se a conexão cai no meio**

1. O servidor só grava depois de receber o corpo **inteiro** e conferir o SHA-256 com o declarado. Conexão interrompida → nada gravado. Corpo truncado → 422 `conteudo_corrompido` → o app reenvia.
2. O app só marca a foto como enviada com 200/201. No próximo ciclo recomeça **daquela foto**; as anteriores não sobem de novo.
3. Se a foto chegou mas a resposta se perdeu, o reenvio recebe 200 (já existe). Se foi a resposta da visita que se perdeu, o reenvio da visita devolve `fotosPendentes` e o app pula as que o servidor já tem.
4. Perda máxima numa queda: os bytes da foto em trânsito.

Cobertura em testes: `api/test/v2-fotos.test.ts` (socket derrubado no meio do corpo, resposta perdida, corpo truncado, 10 envios simultâneos) e `api/test/e2e-sincronizacao.test.ts` (queda na 2ª de 4 fotos com o motor real do app).

**Considerados e adiados:** upload retomável (tus, S3 multipart) só compensa para arquivos grandes; com fotos de algumas centenas de KB, recomeçar a foto custa pouco. URL pré-assinada direto para o S3 é o próximo passo da infraestrutura; o contrato (um `PUT` por foto) não muda para o app.

## 5. Estados da visita e o que o consultor vê

```mermaid
stateDiagram-v2
    [*] --> rascunho: check-in (UUID criado)
    rascunho --> rascunho: cada alteração é gravada
    rascunho --> [*]: descartar
    rascunho --> pendente: concluir (regras validadas no aparelho)
    pendente --> enviando: gatilho de sincronização
    enviando --> pendente: sem rede / timeout / 5xx (espera exponencial)
    enviando --> sincronizada: visita e todas as fotos aceitas
    enviando --> com_erro: servidor recusou (4xx de regra)
    com_erro --> pendente: "Tentar de novo"
    sincronizada --> [*]: apagada após 7 dias ou ao sair (RN11)
```

No servidor: `aguardando_fotos` (visita aceita, faltam fotos) → `concluida` (todas as fotos declaradas chegaram). A v1 continua com `em_andamento`.

**Na tela "Minhas visitas"** (`mobile/src/screens/VisitListScreen.tsx`):

- Painel no topo: conexão (● Sem conexão / ● Conectado), quantas visitas aguardam envio, quantas precisam de atenção, quantas estão em preenchimento e a hora do último envio.
- Cada visita com selo de estado ("Em preenchimento", "Aguardando envio", "Enviando…", "Sincronizada", "Precisa de atenção"), progresso das fotos ("2/4 fotos enviadas"), próxima tentativa automática e o motivo da última falha.
- RN10: a partir de 48 h sem envio, aviso amarelo; passou de 72 h, vermelho, com a orientação de buscar rede. O servidor também sinaliza ao gestor a visita que chegou depois de 72 h.
- Visita recusada mostra a mensagem do servidor e o botão "Tentar de novo".
- Rascunho reabre na etapa em que parou.

## 6. Sincronização em segundo plano

O primeiro plano é o caminho principal: o consultor abre o app várias vezes por dia, e cada abertura e cada volta da rede disparam a fila. O segundo plano é o reforço para quem conclui a visita e guarda o celular.

| | Android | iOS |
|---|---|---|
| Mecanismo | `expo-background-task` → **WorkManager**, periódico, com restrição "rede conectada" | `expo-background-task` → **BGTaskScheduler** (`BGProcessingTask`) |
| Quando roda | A cada 15 min no mínimo, quando houver rede; sobrevive a reinício do aparelho | Quando o sistema decide (uso do app, carga, bateria, rede). Pode levar horas |
| Limites | Doze e App Standby atrasam (em bucket "raro", poucas vezes por dia); fabricantes com economia agressiva (Xiaomi, Samsung, Huawei) podem cancelar; cerca de 10 min por execução | Sem horário garantido; não roda se o usuário fechar o app à força; Modo Pouca Energia reduz; minutos de execução |
| Upload de fotos | Dentro da janela da tarefa ou com o app aberto | URLSession em segundo plano: continua com o app suspenso |
| Ambiente de desenvolvimento | Funciona no Expo Go e em build de desenvolvimento | **Não roda no Expo Go**; precisa de build de desenvolvimento ou de loja |

Por isso o app **não promete** envio em segundo plano: mostra as pendências e avisa em 48 e 72 h.

**Descartados:** *foreground service* no Android (notificação permanente; o tipo `dataSync` ganhou limite diário a partir do Android 15 e exige justificativa na loja) e *push silencioso* no iOS (o sistema limita e não garante entrega; além disso o servidor não sabe que existe visita pendente num aparelho offline).

## 7. Proteção dos dados do produtor no aparelho (RN11)

| Camada | Medida |
|---|---|
| Banco local | SQLite cifrado com **SQLCipher** (AES-256). Chave de 256 bits gerada no próprio aparelho e guardada no **Keychain/Keystore** (`expo-secure-store`), com acesso "após o primeiro desbloqueio, só neste aparelho": não vai para backup nem para outro celular, e a tarefa em segundo plano consegue abrir o banco com a tela bloqueada |
| Sessão | Token no Keychain/Keystore com as mesmas opções (antes: AsyncStorage em texto puro) |
| Fotos | Na pasta privada do app, protegida pela criptografia do sistema (Data Protection no iOS, criptografia por arquivo no Android). Apagadas assim que sincronizadas. Fora da galeria |
| Minimização | O CPF não chega ao aparelho; o cache tem só a carteira do próprio consultor |
| Retenção | Visitas sincronizadas apagadas após 7 dias (ao abrir o app e na tarefa em segundo plano) |
| Sair da conta | Apaga o sincronizado e o cache. Se houver algo pendente, avisa: "Cancelar", "Sincronizar agora" ou "Sair mesmo assim". Neste último caso as pendentes ficam cifradas e voltam à fila no próximo login do mesmo consultor; nada é perdido |
| Sistema | `allowBackup: false` no Android; sem permissão de armazenamento externo; ATS sem exceções no iOS |

**Limites conhecidos:** no Expo Go o SQLCipher não vem compilado, então vale só a criptografia do sistema (a cifra exige build de desenvolvimento ou de loja). As fotos não têm cifra própria do app; cifrá-las com chave do Keystore e permitir revogar o token remotamente para aparelho roubado estão no plano de 30 dias ([A-diagnostico.md](A-diagnostico.md), S14).

## 8. O que muda no contrato da API

Versionado por caminho (`/v2`) para que apps antigos sigam funcionando durante a migração.

| Endpoint | v1 (continua no ar) | v2 |
|---|---|---|
| Criar visita | `POST /visitas` (check-in) + 5 chamadas, uma por etapa | `PUT /v2/visitas/{uuid}` com a visita inteira |
| Fotos | `POST /visitas/:id/fotos`, todas em base64 num JSON | `PUT /v2/visitas/{uuid}/fotos/{uuidFoto}`, uma por vez, binário, até 5 MB |
| Estado | — | `GET /v2/visitas/{uuid}`: status e `fotosPendentes` |
| Histórico | `GET /visitas` (com N+1) | `GET /v2/visitas`, resumo sem CPF |
| Identidade | id sequencial do servidor | UUID do aparelho |
| Data da visita | hora do servidor | `checkin.em` do aparelho, com fuso (RN02) |
| Autenticação | API key fixa + token em memória | `Authorization: Bearer` com token assinado, 30 dias |

**Corpo do `PUT /v2/visitas/{uuid}`**

```json
{
  "produtorId": 1,
  "checkin": { "em": "2026-11-20T09:14:03.120-03:00", "lat": -17.7925, "lng": -50.9195, "precisaoM": 8 },
  "checklist": {
    "cultura": "soja", "estadio": "R1",
    "ocorrencias": [{ "id": "5b0c…", "tipo": "praga", "nome": "Lagarta", "nivel": "alto" }]
  },
  "fotos": [
    { "id": "9e1a…", "ocorrenciaId": "5b0c…", "tiradaEm": "2026-11-20T09:20:41.004-03:00",
      "lat": -17.7926, "lng": -50.9193, "tamanhoBytes": 312044, "sha256": "4f1d…" }
  ],
  "recomendacoes": [{ "id": "c77e…", "produtoId": 1, "dose": 0.5, "observacao": "Aplicar ao fim da tarde" }],
  "confirmacao": { "nome": "José Carvalho", "em": "2026-11-20T10:02:10.500-03:00" },
  "retorno": { "data": "2026-12-05" },
  "app": { "versao": "3.5.0", "plataforma": "android", "tentativa": 1 }
}
```

`app` é telemetria e fica fora do hash de conteúdo.

**Respostas**

| Status | Quando | Corpo |
|---|---|---|
| 201 | Visita criada | `{ id, status, fotosPendentes, sinalizacoes }` |
| 200 | Reenvio com o mesmo conteúdo | O mesmo, com `reenvio: true` |
| 400 | JSON fora do esquema ou id que não é UUID | `{ erro: "dados_invalidos", detalhes }` |
| 409 | Mesmo UUID com outro conteúdo ou de outro consultor | `{ erro: "conflito_conteudo_diferente" }` ou `id_em_uso` |
| 422 | Regra violada (RN04, RN05, RN07, RN08, produto inexistente) | `{ erro: "regra_violada", erros: [{ regra, campo, mensagem }] }` |
| 401 | Token ausente, inválido ou vencido | — |

Na foto: 201/200 como acima; 404 se a foto não foi declarada na visita (ou a visita é de outro consultor); 413 acima de 5 MB; 422 `conteudo_corrompido` se o SHA-256 não confere.

**Regras que viraram sinalização, não recusa** (a visita já aconteceu e não pode ser perdida): check-in fora do raio de 1 km ou sem localização (RN03), produto descontinuado depois da visita (RN06), chegada depois de 72 h (RN10) e relógio do aparelho adiantado. Ficam em `sinalizacoes` para o gestor.

**Migração dos apps antigos:** `GET /config/app` informa a versão mínima. Quando a adoção da 3.5.0 passar do limite combinado no [plano de 90 dias](E-plano-90-dias.md), a versão mínima sobe e as rotas v1 são desligadas.
