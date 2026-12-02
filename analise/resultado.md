# Dimensionamento — resultado do script

Gerado por `analise/analise.mjs` a partir de `C:\projeto_araguaia\dados\dados`.

## 1. Visão geral

| Indicador | Valor |
|---|---:|
| Período das tentativas | 2026-10-01 a 2026-11-14 |
| Dias com visitas | 39 |
| Consultores | 80 |
| Visitas iniciadas no app | 6.764 |
| Concluídas (última etapa enviada) | 4.316 (63,8%) |
| **Abandonadas (perdidas no app)** | **2.448 (36,2%)** |
| Abandonadas por dia com visita | 62,8 |
| Abandonadas por consultor no período | 30,6 |
| Fotos tiradas em visitas abandonadas | 10.815 |
| Envios de etapa (inclui novas tentativas) | 37.340 |
| Registros no servidor | 6.235 |

Fotos/timeout + check-in/sem_rede + app_encerrado: 2.429 (99,2% das abandonadas). Rede ou app encerrado em qualquer etapa: 2.446 (99,9%).

## 2. Em que etapa e por quê

| Etapa | sem_rede | timeout | erro_servidor | app_encerrado | Total | % das abandonadas |
|---|---:|---:|---:|---:|---:|---:|
| check_in | 733 | 0 | 1 | 0 | **734** | 30,0% |
| checklist | 6 | 1 | 0 | 90 | **97** | 4,0% |
| fotos | 3 | 1.195 | 0 | 149 | **1.347** | 55,0% |
| recomendacoes | 1 | 1 | 0 | 137 | **139** | 5,7% |
| confirmacao | 1 | 1 | 1 | 69 | **72** | 2,9% |
| retorno | 2 | 1 | 0 | 56 | **59** | 2,4% |
| **Total** | **746** | **1.199** | **2** | **501** | **2.448** | 100% |

## 3. Sinal na visita

| Sinal predominante | Visitas | Abandonadas | Taxa | check-in/sem_rede | fotos/timeout | app_encerrado |
|---|---:|---:|---:|---:|---:|---:|
| sem_sinal | 725 | 725 | 100,0% | 725 | 0 | 0 |
| 2g | 769 | 745 | 96,9% | 7 | 698 | 33 |
| 3g | 2.141 | 707 | 33,0% | 2 | 497 | 198 |
| 4g | 2.618 | 229 | 8,7% | 0 | 0 | 228 |
| wifi | 511 | 42 | 8,2% | 0 | 0 | 42 |

Envio da etapa de fotos (todas as fotos num único POST) — taxa de timeout por sinal no momento do envio e tamanho do corpo:

| Sinal no envio | < 2 MB | 2–5 MB | 5–10 MB | 10–20 MB | ≥ 20 MB |
|---|---:|---:|---:|---:|---:|
| 2g | 31,8% (n=22) | 97,0% (n=369) | 100,0% (n=609) | 100,0% (n=768) | 100,0% (n=369) |
| 3g | 1,3% (n=77) | 4,7% (n=382) | 2,6% (n=646) | 61,4% (n=1.392) | 100,0% (n=840) |
| 4g | 1,1% (n=93) | 1,1% (n=471) | 0,8% (n=759) | 0,9% (n=896) | 0,3% (n=360) |
| wifi | 0,0% (n=11) | 0,0% (n=82) | 1,3% (n=153) | 0,5% (n=182) | 0,0% (n=74) |

- Timeouts no envio de fotos: duração p10/p50/p90 = 60.000 / 60.000 / 60.000 ms (limite fixo de 60 s).
- Envios de fotos com sucesso: p50 10.215 ms, p90 45.282 ms, máximo 59.996 ms.
- Corpo do envio de fotos: p50 11,6 MB, p90 23,7 MB, máximo 45,3 MB.

## 4. Plataforma e versão

| Plataforma | Visitas | Abandonadas | Taxa | check-in/sem_rede | fotos/timeout | app_encerrado | app_encerrado / visitas |
|---|---:|---:|---:|---:|---:|---:|---:|
| android | 4.203 | 1.552 | 36,9% | 453 | 910 | 177 | 4,2% |
| ios | 2.561 | 896 | 35,0% | 281 | 285 | 324 | 12,7% |

`app_encerrado` por etapa (o sistema fechou o app e ele reabriu do zero, sem a visita):

| Etapa | android | ios |
|---|---:|---:|
| checklist | 32 | 58 |
| fotos | 55 | 94 |
| recomendacoes | 49 | 88 |
| confirmacao | 22 | 47 |
| retorno | 19 | 37 |

Versão × plataforma. A 3.4.0 foi liberada em 2026-10-15; para comparar no mesmo período, a tabela separa antes e depois dessa data.

| Período | Plataforma | Versão | Visitas | Abandono | Tamanho médio por foto | Falha no 1º envio de fotos | Perda em fotos/timeout |
|---|---:|---:|---:|---:|---:|---:|---:|
| antes de 15/10 | android | 3.3.x | 1.331 | 32,5% | 2,28 MB | 24,7% | 15,7% |
| antes de 15/10 | ios | 3.3.x | 793 | 33,9% | 1,36 MB | 14,4% | 8,6% |
| depois de 15/10 | android | 3.3.x | 191 | 31,9% | 2,29 MB | 22,8% | 14,7% |
| depois de 15/10 | android | 3.4.0 | 2.681 | 39,5% | 4,15 MB | 34,4% | 25,1% |
| depois de 15/10 | ios | 3.3.x | 113 | 33,6% | 1,35 MB | 15,8% | 11,5% |
| depois de 15/10 | ios | 3.4.0 | 1.655 | 35,6% | 2,46 MB | 19,8% | 12,3% |

Evolução semanal (a adoção da 3.4.0 cresce a partir da semana 3):

| Semana | Início | Visitas | Abandono | % em 3.4.0 |
|---|---:|---:|---:|---:|
| 1 | 2026-10-01 | 1.056 | 33,3% | 0,0% |
| 2 | 2026-10-08 | 1.068 | 32,7% | 0,0% |
| 3 | 2026-10-15 | 1.049 | 36,6% | 71,0% |
| 4 | 2026-10-22 | 1.075 | 38,3% | 100,0% |
| 5 | 2026-10-29 | 1.022 | 38,8% | 100,0% |
| 6 | 2026-11-05 | 1.055 | 36,3% | 100,0% |
| 7 | 2026-11-12 | 439 | 39,0% | 100,0% |

## 5. Onde: região

| Região | Visitas | Abandonadas | Taxa observada | Taxa esperada só pelo sinal | % visitas em sem_sinal/2g |
|---|---:|---:|---:|---:|---:|
| Matopiba | 1.766 | 899 | 50,9% | 50,6% | 37,4% |
| Centro-Norte | 1.726 | 699 | 40,5% | 40,4% | 25,5% |
| Centro-Oeste | 2.409 | 686 | 28,5% | 28,6% | 14,1% |
| Sudeste | 863 | 164 | 19,0% | 19,4% | 6,4% |

Taxa de abandono por consultor: mínima 11,6%, mediana 34,9%, máxima 63,2%. Consultores com mais de uma plataforma: 0.

## 6. A visita abandonada é refeita?

| Visita concluída depois, mesmo consultor e produtor | Abandonadas | % |
|---|---:|---:|
| em até 24 h | 98 | 4,7% |
| entre 1 e 7 dias | 449 | 21,7% |
| não refeita em 7 dias | 1.518 | 73,5% |

(Considera só as 2.065 abandonadas com pelo menos 7 dias de observação depois.)

Hora de início das visitas: de 08h a 17h. Visitas iniciadas a partir das 18h: 0.

## 7. Servidor e duplicidade

Ligação servidor ↔ aparelho: 6.235 de 6.235 registros ligados a uma tentativa (0 sem tentativa, 0 ambíguos).

| Status no servidor | Registros |
|---|---:|
| concluida | 4.319 |
| em_andamento | 1.916 |

| Registros no servidor por visita do aparelho | Concluídas | Abandonadas |
|---|---:|---:|
| 0 | 0 | 726 |
| 1 | 4.232 | 1.619 |
| 2 | 82 | 95 |
| 3 | 2 | 8 |

**Visitas duplicadas: 187 visitas do aparelho geraram 197 registros a mais no servidor** (84 delas foram concluídas, então aparecem no relatório como uma visita concluída mais uma cópia "em andamento"). Todos os registros extras estão em `em_andamento`.

Padrão dos envios do check-in × registros criados:

| Envios do check-in (1º → 3º) | Visitas | Registros criados | Registros por visita |
|---|---:|---:|---:|
| sucesso | 5.618 | 5.618 | 1,00 |
| sem_rede → sem_rede → sem_rede | 726 | 0 | 0,00 |
| sem_rede → sucesso | 189 | 189 | 1,00 |
| timeout → sucesso | 153 | 306 | 2,00 |
| http_500 → sucesso | 24 | 24 | 1,00 |
| timeout → sem_rede → sucesso | 14 | 28 | 2,00 |
| sem_rede → sem_rede → sucesso | 14 | 14 | 1,00 |
| timeout → timeout → sucesso | 10 | 30 | 3,00 |
| sem_rede → timeout → sucesso | 7 | 14 | 2,00 |
| timeout → sem_rede → sem_rede | 3 | 3 | 1,00 |
| timeout → timeout → sem_rede | 2 | 4 | 2,00 |
| sem_rede → timeout → sem_rede | 2 | 2 | 1,00 |
| sem_rede → http_500 → sucesso | 1 | 1 | 1,00 |
| timeout → timeout → http_500 | 1 | 2 | 2,00 |

Check-in: 205 envios terminaram em timeout para o app; 205 deles (100,0%) foram gravados pelo servidor. Envios com `sem_rede`: 2.429; com `http_500`: 26.

| Visitas duplicadas por plataforma e sinal | sem_sinal | 2g | 3g | 4g | wifi |
|---|---:|---:|---:|---:|---:|
| android | 0 | 52 | 53 | 17 | 1 |
| ios | 0 | 27 | 28 | 8 | 1 |

**Fotos duplicadas: 72 visitas têm mais fotos no servidor do que o consultor tirou (235 fotos a mais).** Em 8 visitas o app desistiu das fotos, mas o servidor tinha gravado.

| Envios das fotos (quando houve reenvio) | Visitas | Com fotos duplicadas | Fotos a mais |
|---|---:|---:|---:|
| timeout → timeout → timeout | 1.192 | 0 (0,0%) | 0 |
| timeout → sucesso | 164 | 64 (39,0%) | 203 |
| sem_rede → sucesso | 66 | 0 (0,0%) | 0 |
| timeout → timeout → sucesso | 53 | 5 (9,4%) | 28 |
| http_500 → sucesso | 21 | 0 (0,0%) | 0 |
| sem_rede → timeout → sucesso | 3 | 1 (33,3%) | 2 |
| timeout → timeout → sem_rede | 3 | 0 (0,0%) | 0 |
| timeout → sem_rede → sucesso | 3 | 1 (33,3%) | 1 |
| timeout → sem_rede → timeout | 3 | 0 (0,0%) | 0 |
| sem_rede → sem_rede → sucesso | 1 | 0 (0,0%) | 0 |
| http_500 → timeout → sucesso | 1 | 1 (100,0%) | 1 |
| sem_rede → http_500 → sucesso | 1 | 0 (0,0%) | 0 |

Recomendações: com um único envio bem-sucedido o servidor tem de 1 a 3 recomendações por visita. Em 89 visitas o envio de recomendações teve timeout e foi reenviado; 60 delas têm mais de 3 recomendações no servidor (distribuição: 2→14, 3→15, 4→26, 5→25, 6→7, 7→1, 8→1). Reenvios após `sem_rede`/`http_500` não mostram esse aumento.

Divergência de desfecho: 3 visitas aparecem como abandonadas no aparelho e concluídas no servidor (a última resposta se perdeu depois de gravada).
Registros "em andamento" que nunca vão concluir: 1.916 (1.719 visitas abandonadas + 197 cópias de duplicidade).
Duplicidade aparente: 410 visitas abandonadas deixaram um registro "em andamento" e foram refeitas e concluídas em até 7 dias; no relatório, o mesmo produtor aparece com duas visitas (uma aberta e uma concluída). Junto com as 187 duplicidades técnicas (sem contar duas vezes a mesma visita), são 566 visitas do aparelho que aparecem "em dobro" para quem lê o relatório.
Visitas que não deixaram nenhum registro no servidor: 726 (só a telemetria do aparelho sabe que existiram).

## 8. Data da visita (RN02)

Hoje `checkin_em` é a hora em que a API recebeu o check-in. Diferença para o início da visita no aparelho: mediana 2,2 min, p90 3,7 min, máxima 4,0 min. No modelo online a diferença é pequena porque nada é registrado sem rede; com a visita offline ela passaria a ser de horas ou dias, por isso o horário precisa vir do aparelho.

## 9. Envios por etapa

| Etapa | 1º envio: sucesso | 2º envio: sucesso | 3º envio: sucesso |
|---|---:|---:|---:|
| check_in | 83,1% (n=6.764) | 31,9% (n=1.146) | 5,9% (n=780) |
| checklist | 93,5% (n=5.940) | 88,5% (n=384) | 84,1% (n=44) |
| fotos | 73,9% (n=5.784) | 16,6% (n=1.511) | 4,9% (n=1.260) |
| recomendacoes | 95,8% (n=4.449) | 96,8% (n=186) | 66,7% (n=6) |
| confirmacao | 95,9% (n=4.378) | 89,5% (n=181) | 84,2% (n=19) |
| retorno | 95,9% (n=4.319) | 92,0% (n=175) | 78,6% (n=14) |

| Tipo de erro | Envios |
|---|---:|
| timeout | 4.513 |
| sem_rede | 3.014 |
| http_500 | 126 |
