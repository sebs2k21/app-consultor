#!/usr/bin/env node
// Dimensionamento do problema (item B do estudo de caso).
// Sem dependências: Node 22+.
//
//   node analise/analise.mjs                      -> lê ../../dados/dados (ao lado de app-consultor/)
//   node analise/analise.mjs C:\caminho\dos\csv   -> lê outra pasta
//   node analise/analise.mjs > analise/resultado.md
//
// Todas as datas dos CSVs estão em horário de Brasília (dicionário de dados).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const pasta = resolve(process.argv[2] ?? resolve(aqui, "../../dados/dados"));

// ---------------------------------------------------------------- leitura
function lerCsv(nome) {
  const linhas = readFileSync(resolve(pasta, nome), "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const cab = linhas.shift().split(",");
  return linhas.map((l, i) => {
    if (l.includes('"')) throw new Error(`${nome}:${i + 2} tem aspas; use um leitor de CSV completo`);
    const v = l.split(",");
    if (v.length !== cab.length) throw new Error(`${nome}:${i + 2} tem ${v.length} colunas (esperado ${cab.length})`);
    return Object.fromEntries(cab.map((c, j) => [c, v[j]]));
  });
}
const T = lerCsv("tentativas_visita.csv");
const E = lerCsv("envios_etapas.csv");
const S = lerCsv("visitas_servidor.csv");

// ---------------------------------------------------------------- utilidades
const ms = (s) => Date.parse(`${s}-03:00`);
const num = (n, casas = 0) => Number(n).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (a, b) => (b ? `${num((100 * a) / b, 1)}%` : "–");
const soma = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
const quantil = (arr, p) => {
  const o = [...arr].sort((a, b) => a - b);
  return o.length ? o[Math.min(o.length - 1, Math.floor(p * o.length))] : NaN;
};
const agrupar = (arr, chave) => {
  const m = new Map();
  for (const x of arr) {
    const k = chave(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};
const saida = [];
const p = (s = "") => saida.push(s);
function tabela(cab, linhas) {
  p(`| ${cab.join(" | ")} |`);
  p(`|${cab.map((_, i) => (i === 0 ? "---" : "---:")).join("|")}|`);
  for (const l of linhas) p(`| ${l.join(" | ")} |`);
  p();
}

const ETAPAS = ["check_in", "checklist", "fotos", "recomendacoes", "confirmacao", "retorno"];
const SINAIS = ["sem_sinal", "2g", "3g", "4g", "wifi"];
const abandonada = (t) => t.desfecho === "abandonada";
const enviosPorTentativa = agrupar(E, (e) => e.tentativa_id);
const enviosDe = (t, etapa) => (enviosPorTentativa.get(t.tentativa_id) ?? []).filter((e) => e.etapa === etapa).sort((a, b) => a.tentativa_envio - b.tentativa_envio);
const padrao = (envios) => envios.map((e) => (e.resultado === "sucesso" ? "sucesso" : e.tipo_erro)).join(" → ") || "(nenhum envio)";

const inicio = T.map((t) => t.iniciada_em).sort()[0];
const fim = T.map((t) => t.iniciada_em).sort().at(-1);
const dias = new Set(T.map((t) => t.iniciada_em.slice(0, 10))).size;
const consultores = new Set(T.map((t) => t.consultor_id)).size;
const A = T.filter(abandonada);

p("# Dimensionamento — resultado do script");
p();
p(`Gerado por \`analise/analise.mjs\` a partir de \`${pasta}\`.`);
p();

// ---------------------------------------------------------------- 1. visão geral
p("## 1. Visão geral");
p();
tabela(
  ["Indicador", "Valor"],
  [
    ["Período das tentativas", `${inicio.slice(0, 10)} a ${fim.slice(0, 10)}`],
    ["Dias com visitas", num(dias)],
    ["Consultores", num(consultores)],
    ["Visitas iniciadas no app", num(T.length)],
    ["Concluídas (última etapa enviada)", `${num(T.length - A.length)} (${pct(T.length - A.length, T.length)})`],
    ["**Abandonadas (perdidas no app)**", `**${num(A.length)} (${pct(A.length, T.length)})**`],
    ["Abandonadas por dia com visita", num(A.length / dias, 1)],
    ["Abandonadas por consultor no período", num(A.length / consultores, 1)],
    ["Fotos tiradas em visitas abandonadas", num(soma(A, (t) => +t.qtd_fotos))],
    ["Envios de etapa (inclui novas tentativas)", num(E.length)],
    ["Registros no servidor", num(S.length)],
  ],
);
const tresCausas = A.filter((t) => (t.etapa_abandono === "fotos" && t.motivo_abandono === "timeout") || (t.etapa_abandono === "check_in" && t.motivo_abandono === "sem_rede") || t.motivo_abandono === "app_encerrado").length;
const causasDeRede = A.filter((t) => ["sem_rede", "timeout", "app_encerrado"].includes(t.motivo_abandono)).length;
p(`Fotos/timeout + check-in/sem_rede + app_encerrado: ${num(tresCausas)} (${pct(tresCausas, A.length)} das abandonadas). Rede ou app encerrado em qualquer etapa: ${num(causasDeRede)} (${pct(causasDeRede, A.length)}).`);
p();

// ---------------------------------------------------------------- 2. etapa x motivo
p("## 2. Em que etapa e por quê");
p();
const MOTIVOS = ["sem_rede", "timeout", "erro_servidor", "app_encerrado"];
tabela(
  ["Etapa", ...MOTIVOS, "Total", "% das abandonadas"],
  [
    ...ETAPAS.map((et) => {
      const x = A.filter((t) => t.etapa_abandono === et);
      return [et, ...MOTIVOS.map((m) => num(x.filter((t) => t.motivo_abandono === m).length)), `**${num(x.length)}**`, pct(x.length, A.length)];
    }),
    ["**Total**", ...MOTIVOS.map((m) => `**${num(A.filter((t) => t.motivo_abandono === m).length)}**`), `**${num(A.length)}**`, "100%"],
  ],
);

// ---------------------------------------------------------------- 3. sinal
p("## 3. Sinal na visita");
p();
tabela(
  ["Sinal predominante", "Visitas", "Abandonadas", "Taxa", "check-in/sem_rede", "fotos/timeout", "app_encerrado"],
  SINAIS.map((s) => {
    const x = T.filter((t) => t.sinal_predominante === s);
    const a = x.filter(abandonada);
    return [s, num(x.length), num(a.length), pct(a.length, x.length), num(a.filter((t) => t.etapa_abandono === "check_in").length), num(a.filter((t) => t.etapa_abandono === "fotos" && t.motivo_abandono === "timeout").length), num(a.filter((t) => t.motivo_abandono === "app_encerrado").length)];
  }),
);
p("Envio da etapa de fotos (todas as fotos num único POST) — taxa de timeout por sinal no momento do envio e tamanho do corpo:");
p();
const faixas = [
  ["< 2 MB", 0, 2048],
  ["2–5 MB", 2048, 5120],
  ["5–10 MB", 5120, 10240],
  ["10–20 MB", 10240, 20480],
  ["≥ 20 MB", 20480, Infinity],
];
const enviosFotos = E.filter((e) => e.etapa === "fotos");
tabela(
  ["Sinal no envio", ...faixas.map((f) => f[0])],
  SINAIS.filter((s) => s !== "sem_sinal").map((s) => [
    s,
    ...faixas.map(([, de, ate]) => {
      const x = enviosFotos.filter((e) => e.sinal === s && +e.payload_kb >= de && +e.payload_kb < ate);
      return x.length ? `${pct(x.filter((e) => e.tipo_erro === "timeout").length, x.length)} (n=${num(x.length)})` : "–";
    }),
  ]),
);
const toFotos = enviosFotos.filter((e) => e.tipo_erro === "timeout").map((e) => +e.duracao_ms);
const okFotos = enviosFotos.filter((e) => e.resultado === "sucesso").map((e) => +e.duracao_ms);
p(`- Timeouts no envio de fotos: duração p10/p50/p90 = ${num(quantil(toFotos, 0.1))} / ${num(quantil(toFotos, 0.5))} / ${num(quantil(toFotos, 0.9))} ms (limite fixo de 60 s).`);
p(`- Envios de fotos com sucesso: p50 ${num(quantil(okFotos, 0.5))} ms, p90 ${num(quantil(okFotos, 0.9))} ms, máximo ${num(Math.max(...okFotos))} ms.`);
p(`- Corpo do envio de fotos: p50 ${num(quantil(enviosFotos.map((e) => +e.payload_kb), 0.5) / 1024, 1)} MB, p90 ${num(quantil(enviosFotos.map((e) => +e.payload_kb), 0.9) / 1024, 1)} MB, máximo ${num(Math.max(...enviosFotos.map((e) => +e.payload_kb)) / 1024, 1)} MB.`);
p();

// ---------------------------------------------------------------- 4. plataforma e versão
p("## 4. Plataforma e versão");
p();
tabela(
  ["Plataforma", "Visitas", "Abandonadas", "Taxa", "check-in/sem_rede", "fotos/timeout", "app_encerrado", "app_encerrado / visitas"],
  ["android", "ios"].map((pl) => {
    const x = T.filter((t) => t.plataforma === pl);
    const a = x.filter(abandonada);
    const enc = a.filter((t) => t.motivo_abandono === "app_encerrado").length;
    return [pl, num(x.length), num(a.length), pct(a.length, x.length), num(a.filter((t) => t.etapa_abandono === "check_in").length), num(a.filter((t) => t.etapa_abandono === "fotos" && t.motivo_abandono === "timeout").length), num(enc), pct(enc, x.length)];
  }),
);
const encPorEtapa = ETAPAS.slice(1).map((et) => [et, ...["android", "ios"].map((pl) => num(A.filter((t) => t.motivo_abandono === "app_encerrado" && t.etapa_abandono === et && t.plataforma === pl).length))]);
p("`app_encerrado` por etapa (o sistema fechou o app e ele reabriu do zero, sem a visita):");
p();
tabela(["Etapa", "android", "ios"], encPorEtapa);

const LIBERACAO_340 = "2026-10-15";
p(`Versão × plataforma. A 3.4.0 foi liberada em ${LIBERACAO_340}; para comparar no mesmo período, a tabela separa antes e depois dessa data.`);
p();
const primeiroEnvioFotos = new Map(E.filter((e) => e.etapa === "fotos" && e.tentativa_envio === "1").map((e) => [e.tentativa_id, e]));
const linhasVersao = [];
for (const periodo of ["antes", "depois"]) {
  for (const pl of ["android", "ios"]) {
    for (const ver of ["3.3.x", "3.4.0"]) {
      const x = T.filter((t) => t.plataforma === pl && (t.versao_app === "3.4.0" ? "3.4.0" : "3.3.x") === ver && (t.iniciada_em < LIBERACAO_340 ? "antes" : "depois") === periodo);
      if (!x.length) continue;
      const a = x.filter(abandonada);
      const env = x.map((t) => primeiroEnvioFotos.get(t.tentativa_id)).filter(Boolean);
      const kbFoto = soma(env, (e) => +e.payload_kb) / soma(env, (e) => +T.find((t) => t.tentativa_id === e.tentativa_id)?.qtd_fotos || 0);
      linhasVersao.push([`${periodo} de 15/10`, pl, ver, num(x.length), pct(a.length, x.length), `${num(kbFoto / 1024, 2)} MB`, pct(env.filter((e) => e.resultado === "falha").length, env.length), pct(a.filter((t) => t.etapa_abandono === "fotos" && t.motivo_abandono === "timeout").length, x.length)]);
    }
  }
}
tabela(["Período", "Plataforma", "Versão", "Visitas", "Abandono", "Tamanho médio por foto", "Falha no 1º envio de fotos", "Perda em fotos/timeout"], linhasVersao);

const semanas = agrupar(T, (t) => Math.floor((ms(t.iniciada_em) - ms(`${inicio.slice(0, 10)}T00:00:00`)) / (7 * 864e5)));
p("Evolução semanal (a adoção da 3.4.0 cresce a partir da semana 3):");
p();
tabela(
  ["Semana", "Início", "Visitas", "Abandono", "% em 3.4.0"],
  [...semanas.entries()].sort((a, b) => a[0] - b[0]).map(([k, x]) => [String(k + 1), x.map((t) => t.iniciada_em).sort()[0].slice(0, 10), num(x.length), pct(x.filter(abandonada).length, x.length), pct(x.filter((t) => t.versao_app === "3.4.0").length, x.length)]),
);

// ---------------------------------------------------------------- 5. região (padronizada pelo sinal)
p("## 5. Onde: região");
p();
const taxaSinal = Object.fromEntries(SINAIS.map((s) => {
  const x = T.filter((t) => t.sinal_predominante === s);
  return [s, x.filter(abandonada).length / x.length];
}));
tabela(
  ["Região", "Visitas", "Abandonadas", "Taxa observada", "Taxa esperada só pelo sinal", "% visitas em sem_sinal/2g"],
  [...agrupar(T, (t) => t.regiao).entries()].sort((a, b) => b[1].filter(abandonada).length / b[1].length - a[1].filter(abandonada).length / a[1].length).map(([r, x]) => {
    const esperado = soma(x, (t) => taxaSinal[t.sinal_predominante]);
    return [r, num(x.length), num(x.filter(abandonada).length), pct(x.filter(abandonada).length, x.length), pct(esperado, x.length), pct(x.filter((t) => t.sinal_predominante === "sem_sinal" || t.sinal_predominante === "2g").length, x.length)];
  }),
);
const porConsultor = [...agrupar(T, (t) => t.consultor_id).values()].map((x) => x.filter(abandonada).length / x.length);
p(`Taxa de abandono por consultor: mínima ${pct(quantil(porConsultor, 0), 1)}, mediana ${pct(quantil(porConsultor, 0.5), 1)}, máxima ${pct(Math.max(...porConsultor), 1)}. Consultores com mais de uma plataforma: ${[...agrupar(T, (t) => t.consultor_id).values()].filter((x) => new Set(x.map((t) => t.plataforma)).size > 1).length}.`);
p();

// ---------------------------------------------------------------- 6. o que acontece depois do abandono
p("## 6. A visita abandonada é refeita?");
p();
const limiteObservacao = ms(fim) - 7 * 864e5;
const porPar = agrupar(T, (t) => `${t.consultor_id}|${t.produtor_id}`);
const observaveis = A.filter((t) => ms(t.iniciada_em) <= limiteObservacao);
const destino = { "em até 24 h": 0, "entre 1 e 7 dias": 0, "não refeita em 7 dias": 0 };
for (const t of observaveis) {
  const depois = porPar.get(`${t.consultor_id}|${t.produtor_id}`).filter((o) => o.desfecho === "concluida" && ms(o.iniciada_em) > ms(t.iniciada_em)).map((o) => (ms(o.iniciada_em) - ms(t.iniciada_em)) / 36e5);
  const h = depois.length ? Math.min(...depois) : Infinity;
  destino[h <= 24 ? "em até 24 h" : h <= 168 ? "entre 1 e 7 dias" : "não refeita em 7 dias"]++;
}
tabela(["Visita concluída depois, mesmo consultor e produtor", "Abandonadas", "%"], Object.entries(destino).map(([k, v]) => [k, num(v), pct(v, observaveis.length)]));
p(`(Considera só as ${num(observaveis.length)} abandonadas com pelo menos 7 dias de observação depois.)`);
p();
const horas = agrupar(T, (t) => t.iniciada_em.slice(11, 13));
p(`Hora de início das visitas: de ${[...horas.keys()].sort()[0]}h a ${[...horas.keys()].sort().at(-1)}h. Visitas iniciadas a partir das 18h: ${num(T.filter((t) => t.iniciada_em.slice(11, 13) >= "18").length)}.`);
p();

// ---------------------------------------------------------------- 7. servidor e duplicidade
p("## 7. Servidor e duplicidade");
p();
// Liga cada registro do servidor à tentativa: mesmo consultor e produtor, com checkin_em dentro da
// janela dos envios de check-in daquela tentativa (do 1º envio até o fim do último, com 1–2 s de folga).
const servidorPorPar = agrupar(S, (v) => `${v.consultor_id}|${v.produtor_id}`);
const registrosDe = new Map();
const donos = new Map();
for (const t of T) {
  const cis = enviosDe(t, "check_in");
  if (!cis.length) {
    registrosDe.set(t.tentativa_id, []);
    continue;
  }
  const de = Math.min(...cis.map((e) => ms(e.enviado_em))) - 1000;
  const ate = Math.max(...cis.map((e) => ms(e.enviado_em) + +e.duracao_ms)) + 2000;
  const regs = (servidorPorPar.get(`${t.consultor_id}|${t.produtor_id}`) ?? []).filter((v) => ms(v.checkin_em) >= de && ms(v.checkin_em) <= ate).sort((a, b) => ms(a.checkin_em) - ms(b.checkin_em));
  registrosDe.set(t.tentativa_id, regs);
  for (const v of regs) donos.set(v.visita_id, (donos.get(v.visita_id) ?? 0) + 1);
}
const semDono = S.filter((v) => !donos.has(v.visita_id)).length;
const ambiguos = [...donos.values()].filter((n) => n > 1).length;
p(`Ligação servidor ↔ aparelho: ${num(S.length - semDono)} de ${num(S.length)} registros ligados a uma tentativa (${num(semDono)} sem tentativa, ${num(ambiguos)} ambíguos).`);
p();
tabela(
  ["Status no servidor", "Registros"],
  [...agrupar(S, (v) => v.status).entries()].map(([k, x]) => [k, num(x.length)]),
);

// o registro "principal" é o último: é o id que o app recebeu e usou nas etapas seguintes
const principal = (t) => registrosDe.get(t.tentativa_id).at(-1);
const dup = T.filter((t) => registrosDe.get(t.tentativa_id).length >= 2);
const extras = soma(dup, (t) => registrosDe.get(t.tentativa_id).length - 1);
tabela(
  ["Registros no servidor por visita do aparelho", "Concluídas", "Abandonadas"],
  [0, 1, 2, 3].map((n) => [String(n), num(T.filter((t) => t.desfecho === "concluida" && registrosDe.get(t.tentativa_id).length === n).length), num(A.filter((t) => registrosDe.get(t.tentativa_id).length === n).length)]),
);
p(`**Visitas duplicadas: ${num(dup.length)} visitas do aparelho geraram ${num(extras)} registros a mais no servidor** (${num(dup.filter((t) => t.desfecho === "concluida").length)} delas foram concluídas, então aparecem no relatório como uma visita concluída mais uma cópia "em andamento"). Todos os registros extras estão em \`${[...new Set(dup.flatMap((t) => registrosDe.get(t.tentativa_id).slice(0, -1).map((v) => v.status)))].join(", ")}\`.`);
p();
p("Padrão dos envios do check-in × registros criados:");
p();
const porPadrao = agrupar(T, (t) => padrao(enviosDe(t, "check_in")));
tabela(
  ["Envios do check-in (1º → 3º)", "Visitas", "Registros criados", "Registros por visita"],
  [...porPadrao.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, x]) => {
    const r = soma(x, (t) => registrosDe.get(t.tentativa_id).length);
    return [k, num(x.length), num(r), num(r / x.length, 2)];
  }),
);
const cis = T.flatMap((t) => enviosDe(t, "check_in"));
const tentativasComTimeout = T.filter((t) => enviosDe(t, "check_in").some((e) => e.tipo_erro === "timeout"));
const timeoutsCi = soma(tentativasComTimeout, (t) => enviosDe(t, "check_in").filter((e) => e.tipo_erro === "timeout").length);
const timeoutsGravados = soma(tentativasComTimeout, (t) => registrosDe.get(t.tentativa_id).length - enviosDe(t, "check_in").filter((e) => e.resultado === "sucesso").length);
p(`Check-in: ${num(timeoutsCi)} envios terminaram em timeout para o app; ${num(timeoutsGravados)} deles (${pct(timeoutsGravados, timeoutsCi)}) foram gravados pelo servidor. Envios com \`sem_rede\`: ${num(cis.filter((e) => e.tipo_erro === "sem_rede").length)}; com \`http_500\`: ${num(cis.filter((e) => e.tipo_erro === "http_500").length)}.`);
p();
tabela(
  ["Visitas duplicadas por plataforma e sinal", ...SINAIS],
  ["android", "ios"].map((pl) => [pl, ...SINAIS.map((s) => num(dup.filter((t) => t.plataforma === pl && t.sinal_predominante === s).length))]),
);

// fotos
const comPrincipal = T.filter((t) => principal(t));
const casoFotos = new Map();
let visitasFotosDup = 0;
let fotosExtras = 0;
let fotosNoServidorMasAppDesistiu = 0;
for (const t of comPrincipal) {
  const env = enviosDe(t, "fotos");
  const srv = +principal(t).qtd_fotos;
  const dev = +t.qtd_fotos;
  if (srv > dev) {
    visitasFotosDup++;
    fotosExtras += srv - dev;
  }
  if (env.length && !env.some((e) => e.resultado === "sucesso") && srv > 0) fotosNoServidorMasAppDesistiu++;
  if (env.length < 2) continue;
  const k = padrao(env);
  const c = casoFotos.get(k) ?? { visitas: 0, duplicadas: 0, extras: 0 };
  c.visitas++;
  if (srv > dev) {
    c.duplicadas++;
    c.extras += srv - dev;
  }
  casoFotos.set(k, c);
}
p(`**Fotos duplicadas: ${num(visitasFotosDup)} visitas têm mais fotos no servidor do que o consultor tirou (${num(fotosExtras)} fotos a mais).** Em ${num(fotosNoServidorMasAppDesistiu)} visitas o app desistiu das fotos, mas o servidor tinha gravado.`);
p();
tabela(
  ["Envios das fotos (quando houve reenvio)", "Visitas", "Com fotos duplicadas", "Fotos a mais"],
  [...casoFotos.entries()].sort((a, b) => b[1].visitas - a[1].visitas).map(([k, c]) => [k, num(c.visitas), `${num(c.duplicadas)} (${pct(c.duplicadas, c.visitas)})`, num(c.extras)]),
);

// recomendações: o aparelho não registra quantas foram feitas, então só há indício
const recSimples = comPrincipal.filter((t) => padrao(enviosDe(t, "recomendacoes")) === "sucesso").map((t) => +principal(t).qtd_recomendacoes);
const recTimeout = comPrincipal.filter((t) => {
  const env = enviosDe(t, "recomendacoes");
  return env.some((e) => e.tipo_erro === "timeout") && env.length > 1;
});
const maxSimples = Math.max(...recSimples);
p(`Recomendações: com um único envio bem-sucedido o servidor tem de ${Math.min(...recSimples)} a ${maxSimples} recomendações por visita. Em ${num(recTimeout.length)} visitas o envio de recomendações teve timeout e foi reenviado; ${num(recTimeout.filter((t) => +principal(t).qtd_recomendacoes > maxSimples).length)} delas têm mais de ${maxSimples} recomendações no servidor (distribuição: ${[...agrupar(recTimeout, (t) => principal(t).qtd_recomendacoes).entries()].sort((a, b) => a[0] - b[0]).map(([k, x]) => `${k}→${x.length}`).join(", ")}). Reenvios após \`sem_rede\`/\`http_500\` não mostram esse aumento.`);
p();
const abandonadasConcluidasNoServidor = A.filter((t) => principal(t)?.status === "concluida");
p(`Divergência de desfecho: ${num(abandonadasConcluidasNoServidor.length)} visitas aparecem como abandonadas no aparelho e concluídas no servidor (a última resposta se perdeu depois de gravada).`);
p(`Registros "em andamento" que nunca vão concluir: ${num(S.filter((v) => v.status === "em_andamento").length)} (${num(A.filter((t) => principal(t)?.status === "em_andamento").length)} visitas abandonadas + ${num(extras)} cópias de duplicidade).`);
const refeitaEmSeteDias = (t) => porPar.get(`${t.consultor_id}|${t.produtor_id}`).some((o) => o.desfecho === "concluida" && ms(o.iniciada_em) > ms(t.iniciada_em) && ms(o.iniciada_em) - ms(t.iniciada_em) <= 7 * 864e5);
const abandonadasComRegistro = A.filter((t) => principal(t)?.status === "em_andamento");
p(`Duplicidade aparente: ${num(abandonadasComRegistro.filter(refeitaEmSeteDias).length)} visitas abandonadas deixaram um registro "em andamento" e foram refeitas e concluídas em até 7 dias; no relatório, o mesmo produtor aparece com duas visitas (uma aberta e uma concluída). Junto com as ${num(dup.length)} duplicidades técnicas (sem contar duas vezes a mesma visita), são ${num(new Set([...dup, ...abandonadasComRegistro.filter(refeitaEmSeteDias)]).size)} visitas do aparelho que aparecem "em dobro" para quem lê o relatório.`);
p(`Visitas que não deixaram nenhum registro no servidor: ${num(A.filter((t) => !principal(t)).length)} (só a telemetria do aparelho sabe que existiram).`);
p();

// ---------------------------------------------------------------- 8. data da visita (RN02)
p("## 8. Data da visita (RN02)");
p();
const atraso = comPrincipal.map((t) => (ms(principal(t).checkin_em) - ms(t.iniciada_em)) / 6e4);
p(`Hoje \`checkin_em\` é a hora em que a API recebeu o check-in. Diferença para o início da visita no aparelho: mediana ${num(quantil(atraso, 0.5), 1)} min, p90 ${num(quantil(atraso, 0.9), 1)} min, máxima ${num(Math.max(...atraso), 1)} min. No modelo online a diferença é pequena porque nada é registrado sem rede; com a visita offline ela passaria a ser de horas ou dias, por isso o horário precisa vir do aparelho.`);
p();

// ---------------------------------------------------------------- 9. envios
p("## 9. Envios por etapa");
p();
tabela(
  ["Etapa", "1º envio: sucesso", "2º envio: sucesso", "3º envio: sucesso"],
  ETAPAS.map((et) => [et, ...["1", "2", "3"].map((n) => {
    const x = E.filter((e) => e.etapa === et && e.tentativa_envio === n);
    return x.length ? `${pct(x.filter((e) => e.resultado === "sucesso").length, x.length)} (n=${num(x.length)})` : "–";
  })]),
);
tabela(
  ["Tipo de erro", "Envios"],
  [...agrupar(E.filter((e) => e.resultado === "falha"), (e) => e.tipo_erro).entries()].sort((a, b) => b[1].length - a[1].length).map(([k, x]) => [k, num(x.length)]),
);

process.stdout.write(saida.join("\n"));
