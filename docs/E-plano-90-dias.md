# E. Plano de 90 dias

**Objetivo:** nenhuma visita perdida e nenhuma duplicada, medido com o mesmo critério do dimensionamento ([B-dimensionamento.md](B-dimensionamento.md)), sem arriscar o trabalho de campo durante a troca.

**Três princípios**

1. **Primeiro o que não depende do app.** A API corrigida vale no dia seguinte para todos os 80 consultores, inclusive quem não atualizar. O app novo depende de loja, revisão e adoção.
2. **Não há atalho de "hotfix" na 3.4.** As lojas não aceitam mais build do Expo SDK 51 (target Android 33, Xcode antigo). Até para reduzir o tamanho das fotos seria preciso atualizar o SDK; por isso a atualização entra junto com o offline, na 3.5.0.
3. **Errar para o lado seguro.** Na 3.5.0 a visita mora no aparelho. Se algo der errado no servidor, basta a API responder 503 na v2: as visitas ficam guardadas e cifradas na fila e sobem quando a correção entrar. Nada se perde enquanto se corrige.

## Linha do tempo

| Quando | O quê | Pronto quando |
|---|---|---|
| **Semana 1** | **API em produção** com as correções de segurança (S1–S7), deduplicação da v1 e regras de negócio. Rodar `api/db/saneamento-legado.sql` e apontar o relatório para a view sem cópias. Medir a linha de base com `analise/analise.mjs` sobre a telemetria mais recente | Testes da API verdes no CI; nenhuma rota devolve visita de outro consultor; relatório sem as 197 cópias |
| Semanas 1–2 | Pipeline: CI rodando os testes da API e do app; builds pela EAS (perfis `development`, `preview`, `production`); Sentry (ou similar) para falhas e eventos da fila | Build de loja reproduzível a partir de um commit |
| Semana 2 | 3.5.0 na faixa interna (Play: teste interno; iOS: TestFlight interno). Roteiro de campo: visita inteira em modo avião, queda no meio das fotos, app fechado na câmera, troca de usuário com pendência, 72 h sem rede | Roteiro executado em pelo menos 3 Androids (incluindo um de entrada) e 2 iPhones |
| Semanas 3–4 | **Piloto** com 8 a 10 consultores de Matopiba e Centro-Norte (as regiões com mais fazendas sem sinal), metade Android e metade iOS. Play: teste fechado; iOS: TestFlight externo | 2 semanas sem visita perdida nem duplicada no piloto; critérios de expansão abaixo atendidos |
| Semanas 5–7 | **Produção em etapas** (detalhe abaixo), região por região | 100% dos consultores com a 3.5.0 disponível |
| Semanas 6–8 | Itens de 30 dias do diagnóstico: fotos no S3 com URL pré-assinada (S13), revogação de token para aparelho roubado (S14), cifra própria dos arquivos de foto, paginação do histórico (P3), testes de interface em aparelho (Maestro) com modo avião | Em produção atrás de flag |
| Semana 9 | Versão mínima: quando ≥ 95% dos consultores ativos estiverem na 3.5.0, `VERSAO_MINIMA_APP` passa a 3.5.0 e os que faltam são procurados um a um | Adoção medida por `app.versao` nos envios |
| Semanas 10–12 | Desligar as rotas v1. Revisão do resultado com o gerente comercial e decisão do próximo ciclo (ex.: rascunho sincronizado entre aparelhos, mapa de cobertura de sinal) | Indicadores abaixo atingidos por 4 semanas seguidas |

A 3.5.0 já lê `GET /config/app` e mostra o aviso de "atualize" quando fica abaixo da mínima, sem bloquear o registro offline. Isso precisava estar na primeira versão publicada: é o que permite impor versões mínimas daqui para a frente. Os apps 3.4 não têm esse aviso; para eles, o desligamento da v1 é avisado por comunicação direta aos consultores.

## Publicação segura nas duas lojas

São só 80 usuários, todos conhecidos. Porcentagem de liberação em loja é uma ferramenta grosseira para esse tamanho; o controle fino é por grupo de consultores.

| | Google Play | App Store |
|---|---|---|
| Interno | Teste interno (equipe) | TestFlight interno |
| Piloto | Teste fechado com a lista dos consultores do piloto | TestFlight externo (exige revisão beta da Apple, cerca de 1 dia) |
| Produção | Lançamento em etapas: 20% → 50% → 100%, com possibilidade de **interromper** a etapa | Lançamento gradual (*phased release*) de 7 dias, que pode ser **pausado**; vale só para a atualização automática |
| Volta atrás | Não existe "desfazer" versão: interromper a etapa e publicar 3.5.1 com `versionCode` maior | Pausar o lançamento e publicar 3.5.1 (revisão acelerada, se preciso) |
| Antes de enviar | Formulário de Segurança dos dados (localização, fotos, nome; cifrado em trânsito; como excluir); remover a declaração de localização em segundo plano; política de privacidade | Rótulos de privacidade ("App Privacy"); conta de demonstração com dados fictícios para o revisor (o app exige login); notas da revisão explicando o uso da câmera e da localização |

**Critérios para avançar cada etapa** (medidos no Sentry e na API; se algum falhar, para tudo e corrige):

- sessões sem falha ≥ 99,5%;
- nenhuma visita duplicada (é garantido pelo banco; conferir mesmo assim) e nenhuma visita relatada como perdida;
- ≥ 95% das visitas concluídas no aparelho chegam ao servidor em 24 h;
- nenhuma visita recusada em loop (`com_erro`) sem explicação.

**Comunicação:** antes do piloto, um vídeo de 2 minutos para os consultores: "o app agora funciona sem sinal; a visita fica guardada; veja aqui o que falta enviar; abra o app quando chegar na cidade ou na sede". O aviso de 48/72 h no app reforça.

## Como medir se o problema foi resolvido

Mesmas definições do dimensionamento, para comparar antes e depois. Telemetria do app (eventos da fila) + banco da API.

| Indicador | Linha de base (01/10 a 14/11) | Meta em 90 dias |
|---|---:|---:|
| **Visitas perdidas**: iniciadas no app (check-in) que não chegam ao servidor em 72 h e não foram descartadas pelo consultor | **36,2%** (2.448 de 6.764) | **< 0,5%** |
| Perda em fazendas sem sinal e em 2G | 100% e 96,9% | igual às demais regiões |
| Visitas perdidas com o app encerrado pelo sistema | 501 (12,7% das visitas no iOS) | 0 (rascunho reaberto) |
| Visitas duplicadas no servidor | 187 visitas, 197 cópias, 235 fotos a mais | **0** |
| Registros "em andamento" que nunca concluem | 1.916 | 0 novos (a v2 não tem esse estado; visita `aguardando_fotos` há mais de 72 h gera alerta) |
| Tempo do check-in até chegar ao servidor (p50 / p95) | não se aplica (sem rede, a visita se perdia) | p95 < 24 h; 100% < 72 h (RN10) |
| Visitas concluídas registradas por dia | 111 | ≥ 150 (volume do documento de regras) |
| Tamanho médio por foto enviada | 2,5 MB (iOS) e 4,2 MB (Android) na 3.4.0, medidos em base64 | < 600 KB |
| Sessões sem falha (crash-free) | sem medição | ≥ 99,5% |
| Consultores que ainda anotam no papel | sem medição (os dados não dizem) | pesquisa rápida no dia 0 e no dia 60; meta: redução à metade |
| Adoção da 3.5.0 | — | ≥ 95% dos ativos na semana 9 |

Duas observações sobre a leitura:

- **"Perdida" muda de significado com o offline.** Antes, abandonar era o app falhar. Agora a visita só deixa de chegar se o consultor descartar o rascunho ou o aparelho ficar sem rede por mais de 72 h. Por isso os eventos distinguem *descartada pelo consultor*, *pendente há mais de 72 h* e *sincronizada*; só as duas últimas contam para a meta.
- **Idempotência visível.** O número de respostas 200 de reenvio na v2 mostra quantas duplicidades teriam acontecido no modelo antigo. É o melhor argumento para o gerente de que o problema foi resolvido e não só escondido.

Painel semanal com esses indicadores, revisado com o gerente comercial às segundas, a partir da semana 3.

## Riscos e respostas

| Risco | Resposta |
|---|---|
| Regressão nativa na troca do SDK 51 → 58 (salto grande) | Piloto com aparelhos variados, inclusive Android de entrada; Sentry desde o interno |
| iOS demora a sincronizar em segundo plano | O app não depende disso: sincroniza ao abrir e quando a rede volta, e avisa em 48/72 h |
| Aparelho sem espaço para fotos | Fotos de algumas centenas de KB e apagadas após o envio; acrescentar aviso de espaço livre antes da câmera (pendente) |
| Relógio do aparelho errado afeta a data da visita (RN02) | O servidor sinaliza relógio adiantado e chegada depois de 72 h |
| Consultor sai da conta com visita pendente | Aviso com "Sincronizar agora"; se sair mesmo assim, a visita fica cifrada e volta à fila no próximo login dele |
| Apps 3.4 continuam em uso por semanas | A API já deduplica a v1 e corrige as regras; versão mínima na semana 9 |
