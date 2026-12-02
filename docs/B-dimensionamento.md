# B. Dimensionamento do problema com os dados

Fonte: `tentativas_visita.csv` (telemetria do aparelho, 6.764 visitas iniciadas), `envios_etapas.csv` (37.340 envios de etapa, incluindo as novas tentativas) e `visitas_servidor.csv` (6.235 registros da API), de 01/10 a 14/11, 80 consultores, 39 dias com visita.

Todos os números saem de [`analise/analise.mjs`](../analise/analise.mjs) (Node, sem dependências). Resultado completo, com todas as tabelas: [`analise/resultado.md`](../analise/resultado.md).

```powershell
node analise/analise.mjs > analise/resultado.md
```

## Resumo

- **Uma em cada três visitas se perde: 2.448 de 6.764 (36,2%)**, cerca de 63 por dia de trabalho e 31 por consultor em seis semanas. Junto se perderam 10.815 fotos.
- **Três causas explicam 99,2% das perdas**: o envio das fotos estoura o tempo (1.195), o check-in exige rede (733) e o sistema fecha o app, que guarda a visita só na memória (501).
- **O sinal explica tudo o que parece regional**: sem sinal, 100% de perda; 2G, 96,9%; 3G, 33,0%; 4G e Wi-Fi, menos de 9%. Matopiba perde 50,9% porque tem mais fazenda sem sinal, não por outro motivo.
- **A versão 3.4.0 piorou o Android**: as fotos ficaram 81% maiores e o abandono subiu de 31,9% para 39,5% no mesmo período.
- **As duplicidades têm causa única e comprovada**: o check-in que "estourou o tempo" no app já tinha sido gravado (205 de 205 casos) e o reenvio automático criou outro registro. São 187 visitas com 197 cópias. O mesmo mecanismo duplicou fotos (72 visitas, 235 fotos a mais) e, com forte indício, recomendações.
- **73,5% das visitas perdidas não são refeitas em 7 dias** e nenhuma visita é iniciada depois das 18 h: o "lançar à noite" que o gerente relata não aparece no aplicativo.

---

## 1. Quantas visitas se perdem

| Indicador | Valor |
|---|---:|
| Visitas iniciadas no app | 6.764 |
| Concluídas (última etapa enviada) | 4.316 (63,8%) |
| **Abandonadas** | **2.448 (36,2%)** |
| Abandonadas por dia com visita | 62,8 |
| Abandonadas por consultor no período | 30,6 |
| Fotos tiradas em visitas abandonadas | 10.815 |

A perda é contínua e piora com a 3.4.0: 33,3% e 32,7% nas duas primeiras semanas, entre 36% e 39% depois de 15/10.

**O que acontece depois.** Das 2.065 abandonadas com pelo menos 7 dias de observação:

| Visita concluída depois (mesmo consultor e produtor) | Abandonadas | % |
|---|---:|---:|
| em até 24 h | 98 | 4,7% |
| entre 1 e 7 dias | 449 | 21,7% |
| **não refeita em 7 dias** | **1.518** | **73,5%** |

Nenhuma visita foi iniciada a partir das 18 h (todas entre 8 h e 17 h).

## 2. Em que etapa e por quê

| Etapa | sem_rede | timeout | erro_servidor | app_encerrado | Total | % |
|---|---:|---:|---:|---:|---:|---:|
| check-in | 733 | 0 | 1 | 0 | **734** | 30,0% |
| checklist | 6 | 1 | 0 | 90 | 97 | 4,0% |
| **fotos** | 3 | **1.195** | 0 | 149 | **1.347** | **55,0%** |
| recomendações | 1 | 1 | 0 | 137 | 139 | 5,7% |
| confirmação | 1 | 1 | 1 | 69 | 72 | 2,9% |
| retorno | 2 | 1 | 0 | 56 | 59 | 2,4% |
| **Total** | **746** | **1.199** | **2** | **501** | **2.448** | 100% |

Cada causa tem um mecanismo no código (ver [A-diagnostico.md](A-diagnostico.md)):

1. **Fotos por tempo esgotado (1.195, 49% das perdas).** O app envia todas as fotos num único POST, em base64 e com qualidade máxima: corpo de 11,6 MB na mediana e até 45 MB. Todo envio que falha por timeout para em exatamente 60 s. A falha depende do tamanho e do sinal:

   | Sinal no envio | < 2 MB | 2–5 MB | 5–10 MB | 10–20 MB | ≥ 20 MB |
   |---|---:|---:|---:|---:|---:|
   | 2G | 32% | 97% | 100% | 100% | 100% |
   | 3G | 1% | 5% | 3% | 61% | 100% |
   | 4G | 1% | 1% | 1% | 1% | 0% |
   | Wi-Fi | 0% | 0% | 1% | 1% | 0% |

   Em 3G, até 10 MB passa; acima de 20 MB nunca passa. O reenvio automático manda o mesmo lote gigante e falha de novo: o 2º envio de fotos dá certo em 16,6% dos casos e o 3º em 4,9%.

2. **Check-in sem rede (733, 30%).** O check-in só existe depois que a API responde. As 725 visitas feitas em fazenda sem sinal morreram todas aqui, sem nenhum registro no servidor.

3. **App encerrado (501, 20%).** O sistema fechou o app e ele reabriu do zero. A visita estava só na memória da tela, então qualquer etapa depois do check-in pode ser perdida. É a única causa que também aparece em 4G e Wi-Fi (270 das 271 perdas com sinal bom são `app_encerrado`).

As demais etapas mandam JSON pequeno e passam no primeiro envio em 93% a 96% das vezes. `erro_servidor` explica só 2 perdas.

## 3. Onde

| Região | Visitas | Abandono observado | Abandono esperado só pelo sinal | Visitas em sem sinal ou 2G |
|---|---:|---:|---:|---:|
| Matopiba | 1.766 | **50,9%** | 50,6% | 37,4% |
| Centro-Norte | 1.726 | 40,5% | 40,4% | 25,5% |
| Centro-Oeste | 2.409 | 28,5% | 28,6% | 14,1% |
| Sudeste | 863 | 19,0% | 19,4% | 6,4% |

A coluna "esperado" aplica a cada região a taxa de abandono de cada tipo de sinal no conjunto todo. Ela bate com a observada em todas as regiões (diferença ≤ 0,4 p.p.): **o que muda de uma região para outra é a proporção de fazendas sem sinal ou em 2G**, não o consultor, a cultura ou outro fator regional.

| Sinal predominante na visita | Visitas | Abandono |
|---|---:|---:|
| sem sinal | 725 | **100,0%** |
| 2G | 769 | **96,9%** |
| 3G | 2.141 | 33,0% |
| 4G | 2.618 | 8,7% |
| Wi-Fi | 511 | 8,2% |

Por consultor, o abandono vai de 11,6% a 63,2% (mediana 34,9%). Cada consultor usa uma só plataforma.

## 4. Em qual plataforma

| Plataforma | Visitas | Abandono | Check-in sem rede | Fotos por timeout | App encerrado (% das visitas) |
|---|---:|---:|---:|---:|---:|
| Android | 4.203 | 36,9% | 453 | **910** | 177 (4,2%) |
| iOS | 2.561 | 35,0% | 281 | 285 | **324 (12,7%)** |

O total é parecido, mas **as causas são diferentes**:

- **Android perde nas fotos.** Com `quality: 1`, as câmeras Android geram arquivos maiores, e a 3.4.0 piorou: comparando as duas versões **no mesmo período** (depois de 15/10), o tamanho médio por foto foi de 2,29 MB para 4,15 MB e o abandono de 31,9% para 39,5%. A falha no primeiro envio de fotos foi de 22,8% para 34,4%.
- **iOS perde com o app encerrado**, três vezes mais que o Android (12,7% contra 4,2% das visitas), em patamar parecido em todas as versões. O iOS suspende e encerra apps em segundo plano com mais agressividade (por exemplo, enquanto o consultor está na câmera), e o app não guardava nada.

| Depois de 15/10 | Visitas | Abandono | Tamanho médio por foto | Falha no 1º envio de fotos |
|---|---:|---:|---:|---:|
| Android 3.3.x | 191 | 31,9% | 2,29 MB | 22,8% |
| **Android 3.4.0** | 2.681 | **39,5%** | **4,15 MB** | **34,4%** |
| iOS 3.3.x | 113 | 33,6% | 1,35 MB | 15,8% |
| iOS 3.4.0 | 1.655 | 35,6% | 2,46 MB | 19,8% |

## 5. O que explica as visitas duplicadas

Cada registro do servidor foi ligado à visita do aparelho que o criou: mesmo consultor e produtor, com a hora de gravação dentro da janela dos envios de check-in daquela visita. **Os 6.235 registros foram ligados, nenhum ficou sem dono e nenhum caiu em duas visitas.**

| Envios do check-in | Visitas | Registros criados | Por visita |
|---|---:|---:|---:|
| sucesso | 5.618 | 5.618 | 1,00 |
| sem rede → sucesso | 189 | 189 | 1,00 |
| http 500 → sucesso | 24 | 24 | 1,00 |
| **timeout → sucesso** | **153** | **306** | **2,00** |
| **timeout → timeout → sucesso** | **10** | **30** | **3,00** |
| sem rede → sem rede → sem rede | 726 | 0 | 0,00 |

**Mecanismo:** quando o app desiste por tempo, o servidor já gravou o check-in (205 de 205 timeouts viraram registro). O app reenvia, o servidor cria outro registro e devolve outro id, e o app segue com o último. O primeiro fica para sempre "em andamento", vazio. `sem rede` nunca chega ao servidor e o `http 500` não gravava, por isso não duplicam.

| Duplicidade | Quantidade |
|---|---:|
| Visitas do aparelho com mais de um registro | **187** |
| Registros a mais (todos "em andamento", vazios) | **197** |
| … dessas, visitas que foram concluídas (aparecem como concluída + cópia aberta) | 84 |
| Visitas com mais fotos no servidor do que o consultor tirou | **72** (235 fotos a mais) |
| Visitas com recomendações reenviadas após timeout e acima do máximo normal | 60 de 89 |

O mesmo mecanismo vale para as outras etapas:

- **Fotos**: quando o primeiro envio do lote estoura o tempo e o segundo dá certo, em 39% dos casos o servidor tinha recebido o primeiro e grava as fotos duas vezes. Em 8 visitas o app desistiu das fotos, mas o servidor tinha gravado.
- **Recomendações**: com um envio só, o servidor tem de 1 a 3 recomendações por visita. Nas 89 visitas com timeout seguido de reenvio, 60 têm 4 a 8. É coerente com o lote gravado duas vezes, mas o aparelho não registra quantas recomendações o consultor fez, então é indício, não prova.

**O que o gerente vê como "duplicidade" é maior que a duplicidade técnica.** Uma visita abandonada que chegou a fazer check-in deixa um registro "em andamento". Se o consultor volta e refaz, o relatório mostra duas visitas para o mesmo produtor: 410 casos em até 7 dias. Somando as duplicidades técnicas, **566 visitas do aparelho aparecem em dobro no relatório**. No total há 1.916 registros "em andamento" que nunca vão concluir (1.719 visitas abandonadas + 197 cópias).

## 6. O que os dados permitem e o que não permitem afirmar

**Permitem afirmar**

- O tamanho da perda, por etapa, motivo, sinal, plataforma, versão e região. A telemetria registra toda visita iniciada, inclusive as 726 que nunca chegaram ao servidor (quem olha só o banco da API não vê esse terço do problema).
- O mecanismo da duplicidade de visitas: a ligação aparelho ↔ servidor fecha sem sobras nem ambiguidade, e todo timeout de check-in virou registro.
- Que o tamanho do envio de fotos, combinado com o sinal, determina a falha, e que a 3.4.0 piorou o Android. A comparação é no mesmo período, o que descarta efeito de calendário.
- Que a diferença entre regiões é explicada pelo sinal.
- Que a versão offline ataca 99,9% das causas registradas (todas menos as 2 perdas por erro do servidor): falta de rede, envio que estoura o tempo e app encerrado, em qualquer etapa.

**Não permitem afirmar**

- **Se a visita abandonada aconteceu de outro jeito.** "Não refeita em 7 dias" não quer dizer "não feita": pode ter ido para o papel, para o WhatsApp ou ter sido lançada depois de 7 dias. Os dados também não mostram nenhum lançamento noturno pelo app; o relato do papel não se confirma nem se desmente.
- **Por que o app foi encerrado.** `app_encerrado` não separa encerramento pelo sistema, travamento do app e o consultor fechando. Não há modelo de aparelho, versão do sistema nem memória livre.
- **De onde vem o limite de 60 s.** O app não define tempo-limite; pode ser o padrão do sistema (o `NSURLSession` do iOS usa 60 s) ou da infraestrutura (balanceador). A correção não depende disso.
- **Quantas recomendações foram feitas no aparelho.** A duplicidade de recomendações é inferida.
- **Tamanho real das fotos.** `payload_kb` é o corpo em base64 (cerca de 33% maior que o JPEG), então os tamanhos por foto acima estão inflados na mesma proporção para todas as versões; a comparação entre versões continua válida.
- **Qual fazenda não tem sinal.** O sinal é uma categoria por visita e por envio, sem intensidade nem coordenada da medição.
- **Efeito no negócio.** Não há dados de vendas, recomendações não aplicadas ou satisfação do produtor.
- **Sazonalidade.** São seis semanas de outubro e novembro; picos de safra podem ser diferentes.
- **A hora real da visita no servidor.** `checkin_em` é a hora de gravação na API (2 a 4 min depois do início no aparelho). Hoje a diferença é pequena porque nada é gravado sem rede; com a visita offline seria de horas ou dias, por isso a v2 grava a hora do aparelho (RN02).
