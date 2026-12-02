// Fluxo da visita técnica — offline-first.
// Nenhuma etapa chama a API: cada toque e cada "Avançar" gravam no SQLite, e o texto digitado é
// gravado enquanto o consultor digita. A visita só entra na fila de envio quando é concluída; se o
// app for fechado no meio, o rascunho continua na lista "Minhas visitas" e retoma da etapa em que parou.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Crypto from "expo-crypto";
import type { Sessao } from "../armazenamento/sessao";
import type { FotoLocal, NivelOcorrencia, Ocorrencia, ProdutoCache, ProdutorCache, TipoOcorrencia, VisitaLocal } from "../nucleo/tipos";
import { formatarDataBR, isoLocal, somarDias, dataLocal } from "../nucleo/datas";
import {
  avisoCheckin, distanciaKm, FOTOS_OCORRENCIA_ALTA, limitesRetorno, MAX_FOTOS, validarChecklist, validarConfirmacao, validarFotos,
  validarRecomendacao, validarRetorno, validarVisitaCompleta,
} from "../nucleo/regras";
import { guardarFoto } from "../armazenamento/arquivos";
import { abrirCamera, obterPosicao, posicaoRapida, recuperarFotoPendente, type ImagemCapturada } from "../fotos/captura";
import { atualizarCatalogo, notificarMudanca, obterRepositorio, sincronizarAgora } from "../sync/servico";
import { Aviso, Botao, Campo, Chip, Erros, cores, estilos as ui } from "../componentes/ui";

type Props = { sessao: Sessao; visitaId: string | null; onFim: (mensagem?: string) => void };

const ETAPAS = ["Check-in", "Checklist da lavoura", "Fotos", "Recomendações", "Confirmação do produtor", "Agendar retorno"];
const CULTURAS = ["soja", "milho", "algodão", "café", "cana", "outra"];
const TIPOS: { valor: TipoOcorrencia; rotulo: string }[] = [
  { valor: "praga", rotulo: "Praga" },
  { valor: "doenca", rotulo: "Doença" },
  { valor: "daninha", rotulo: "Planta daninha" },
];
const NIVEIS: { valor: NivelOcorrencia; rotulo: string }[] = [
  { valor: "baixo", rotulo: "baixo" },
  { valor: "medio", rotulo: "médio" },
  { valor: "alto", rotulo: "alto" },
];

export default function VisitFlowScreen({ sessao, visitaId, onFim }: Props) {
  const [carregado, setCarregado] = useState(false);
  const [v, setV] = useState<VisitaLocal | null>(null);
  const [fotos, setFotos] = useState<FotoLocal[]>([]);
  const [produtores, setProdutores] = useState<ProdutorCache[]>([]);
  const [produtos, setProdutos] = useState<ProdutoCache[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erros, setErros] = useState<string[]>([]);

  // Campos de edição de cada etapa
  const [busca, setBusca] = useState("");
  const [produtorId, setProdutorId] = useState<number | null>(null);
  const [estadio, setEstadio] = useState("");
  const [tipoOc, setTipoOc] = useState<TipoOcorrencia>("praga");
  const [nomeOc, setNomeOc] = useState("");
  const [nivelOc, setNivelOc] = useState<NivelOcorrencia>("baixo");
  const [alvoFoto, setAlvoFoto] = useState<string | null>(null);
  const [produtoId, setProdutoId] = useState<number | null>(null);
  const [dose, setDose] = useState("");
  const [observacao, setObservacao] = useState("");
  const [nomeConfirmacao, setNomeConfirmacao] = useState("");
  const [dataRetorno, setDataRetorno] = useState("");

  const etapa = v ? Math.min(v.etapa, 5) : 0;

  useEffect(() => {
    (async () => {
      const repo = await obterRepositorio();
      let cacheProdutores = await repo.produtores(sessao.consultorId);
      if (!cacheProdutores) {
        await atualizarCatalogo();
        cacheProdutores = await repo.produtores(sessao.consultorId);
      }
      setProdutores(cacheProdutores?.valor ?? []);
      setProdutos((await repo.produtos(sessao.consultorId))?.valor ?? []);
      if (visitaId) {
        const salva = await repo.obterVisita(visitaId);
        if (salva) {
          setV(salva);
          setFotos(await repo.fotosDaVisita(salva.id));
          setEstadio(salva.checklist.estadio);
          setNomeConfirmacao(salva.confirmacao?.nome ?? "");
          setDataRetorno(salva.retorno?.data ?? "");
        }
      }
      setCarregado(true);
    })();
  }, [visitaId, sessao.consultorId]);

  // Android: recupera a foto se o app foi destruído enquanto a câmera estava aberta.
  useEffect(() => {
    if (v && etapa === 2) {
      recuperarFotoPendente().then((img) => img && processarFoto(img));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v?.id, etapa]);

  const vRef = useRef<VisitaLocal | null>(null);
  vRef.current = v;

  async function persistir(nova: VisitaLocal) {
    vRef.current = nova;
    setV(nova);
    await (await obterRepositorio()).salvarVisita(nova);
    notificarMudanca();
  }

  // Texto digitado (estádio, nome de quem acompanhou, data do retorno) vai para o aparelho 0,4 s
  // depois da última tecla, e na hora se o app for para segundo plano ou a tela fechar. Sem isso,
  // ficava só na memória até o "Avançar": o Android matava o app e o que foi digitado se perdia.
  const textoPendente = useRef<{ aplicar: (atual: VisitaLocal) => VisitaLocal; timer: ReturnType<typeof setTimeout> } | null>(null);

  function gravarTexto() {
    const p = textoPendente.current;
    if (!p) return;
    clearTimeout(p.timer);
    textoPendente.current = null;
    if (!vRef.current) return;
    const nova = p.aplicar(vRef.current);
    vRef.current = nova;
    setV(nova);
    void obterRepositorio().then((repo) => repo.salvarRascunho(nova)); // só grava se ainda for rascunho
  }

  function editarTexto(aplicar: (atual: VisitaLocal) => VisitaLocal) {
    if (textoPendente.current) clearTimeout(textoPendente.current.timer);
    textoPendente.current = { aplicar, timer: setTimeout(gravarTexto, 400) };
  }

  /** Avançar, concluir e descartar já gravam o valor final (ou apagam tudo): a gravação pendente sobra. */
  function cancelarTextoPendente() {
    if (textoPendente.current) clearTimeout(textoPendente.current.timer);
    textoPendente.current = null;
  }

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s !== "active" && gravarTexto());
    return () => {
      sub.remove();
      gravarTexto();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function mudarEstadio(texto: string) {
    setEstadio(texto);
    editarTexto((a) => ({ ...a, checklist: { ...a.checklist, estadio: texto } }));
  }
  function mudarNomeConfirmacao(nome: string) {
    setNomeConfirmacao(nome);
    editarTexto((a) => ({ ...a, confirmacao: { nome, em: a.confirmacao?.em ?? isoLocal(new Date()) } })); // "em" definitivo vem do "Confirmar"
  }
  function mudarDataRetorno(data: string) {
    setDataRetorno(data);
    editarTexto((a) => ({ ...a, retorno: { data } }));
  }

  async function avancar(atualizacao: Partial<VisitaLocal>, validacao: string[]) {
    setErros(validacao);
    if (validacao.length || !v) return;
    cancelarTextoPendente();
    await persistir({ ...v, ...atualizacao, etapa: etapa + 1 });
  }

  function voltar() {
    setErros([]);
    if (!v || etapa <= 1) return onFim();
    void persistir({ ...v, etapa: etapa - 1 });
  }

  function descartar() {
    if (!v) return onFim();
    Alert.alert("Descartar rascunho?", "Os dados e as fotos desta visita serão apagados do aparelho.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Descartar",
        style: "destructive",
        onPress: async () => {
          cancelarTextoPendente();
          await (await obterRepositorio()).excluirRascunho(v.id);
          notificarMudanca();
          onFim("Rascunho descartado.");
        },
      },
    ]);
  }

  // ------------------------------------------------------------------ Etapa 1: check-in
  async function fazerCheckin() {
    const produtor = produtores.find((p) => p.id === produtorId);
    if (!produtor) return;
    const em = isoLocal(new Date()); // RN02: hora do aparelho, no momento do check-in
    setOcupado("Obtendo localização pelo GPS…");
    const pos = await obterPosicao();
    setOcupado(null);
    const distancia = pos ? distanciaKm(pos.lat, pos.lng, produtor.lat, produtor.lng) : null;
    const nova: VisitaLocal = {
      id: Crypto.randomUUID(), // chave de idempotência da visita
      consultorId: sessao.consultorId,
      produtorId: produtor.id,
      produtorNome: produtor.nome,
      fazenda: produtor.fazenda,
      etapa: 1,
      estado: "rascunho",
      checkin: { em, lat: pos?.lat ?? null, lng: pos?.lng ?? null, precisaoM: pos?.precisaoM ?? null, distanciaSedeKm: distancia },
      checklist: { cultura: "soja", estadio: "", ocorrencias: [] },
      recomendacoes: [],
      confirmacao: null,
      retorno: null,
      criadaEm: em,
      finalizadaEm: null,
      visitaEnviada: false,
      tentativas: 0,
      proximaTentativaEm: null,
      ultimoErro: null,
      sincronizadaEm: null,
      sinalizacoes: [],
    };
    await persistir(nova);
    const aviso = avisoCheckin(distancia);
    if (aviso) Alert.alert("Check-in registrado", aviso); // RN03: não bloqueia
  }

  // ------------------------------------------------------------------ Etapa 2: checklist
  async function adicionarOcorrencia() {
    if (!v || !nomeOc.trim()) return;
    const oc: Ocorrencia = { id: Crypto.randomUUID(), tipo: tipoOc, nome: nomeOc.trim(), nivel: nivelOc };
    await persistir({ ...v, checklist: { ...v.checklist, ocorrencias: [...v.checklist.ocorrencias, oc] } });
    setNomeOc("");
  }
  async function removerOcorrencia(id: string) {
    if (!v) return;
    const repo = await obterRepositorio();
    for (const f of fotos.filter((x) => x.ocorrenciaId === id)) await repo.marcarOcorrenciaDaFoto(f.id, null);
    setFotos(fotos.map((f) => (f.ocorrenciaId === id ? { ...f, ocorrenciaId: null } : f)));
    await persistir({ ...v, checklist: { ...v.checklist, ocorrencias: v.checklist.ocorrencias.filter((o) => o.id !== id) } });
  }

  // ------------------------------------------------------------------ Etapa 3: fotos
  async function tirarFoto() {
    if (fotos.length >= MAX_FOTOS) return Alert.alert("Fotos", `Máximo de ${MAX_FOTOS} fotos por visita.`);
    try {
      const img = await abrirCamera();
      if (img) await processarFoto(img);
    } catch (e) {
      Alert.alert("Câmera", (e as Error).message);
    }
  }

  async function processarFoto(img: ImagemCapturada) {
    if (!v) return;
    setOcupado("Salvando foto no aparelho…");
    try {
      const id = Crypto.randomUUID(); // chave de idempotência da foto
      const [guardada, pos] = await Promise.all([guardarFoto(img.uri, img.largura, img.altura, id), posicaoRapida()]);
      const foto: FotoLocal = {
        id,
        visitaId: v.id,
        ocorrenciaId: alvoFoto,
        arquivo: guardada.uri,
        tiradaEm: isoLocal(new Date()), // RN05: data/hora/local de quando foi tirada
        lat: pos?.lat ?? v.checkin?.lat ?? null,
        lng: pos?.lng ?? v.checkin?.lng ?? null,
        tamanhoBytes: guardada.tamanhoBytes,
        sha256: guardada.sha256,
        enviada: false,
      };
      await (await obterRepositorio()).salvarFoto(foto);
      setFotos((atual) => [...atual, foto]);
    } catch (e) {
      Alert.alert("Foto", `Não foi possível salvar a foto: ${(e as Error).message}`);
    } finally {
      setOcupado(null);
    }
  }

  async function marcarFoto(f: FotoLocal, ocorrenciaId: string | null) {
    await (await obterRepositorio()).marcarOcorrenciaDaFoto(f.id, ocorrenciaId);
    setFotos(fotos.map((x) => (x.id === f.id ? { ...x, ocorrenciaId } : x)));
  }

  function removerFoto(f: FotoLocal) {
    Alert.alert("Remover foto?", undefined, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Remover",
        style: "destructive",
        onPress: async () => {
          await (await obterRepositorio()).removerFoto(f);
          setFotos((atual) => atual.filter((x) => x.id !== f.id));
        },
      },
    ]);
  }

  // ------------------------------------------------------------------ Etapa 4: recomendações
  const produtosAtivos = useMemo(() => produtos.filter((p) => p.ativo), [produtos]); // RN06
  async function adicionarRecomendacao() {
    if (!v) return;
    const produto = produtosAtivos.find((p) => p.id === produtoId);
    const valorDose = Number(dose.replace(",", "."));
    const problemas = validarRecomendacao(valorDose, produto?.ativo);
    setErros(problemas);
    if (problemas.length || !produto) return;
    await persistir({
      ...v,
      recomendacoes: [...v.recomendacoes, { id: Crypto.randomUUID(), produtoId: produto.id, produtoNome: produto.nome, unidade: produto.unidade, dose: valorDose, observacao: observacao.trim() }],
    });
    setDose("");
    setObservacao("");
    setProdutoId(null);
  }

  // ------------------------------------------------------------------ Etapa 6: retorno e conclusão
  async function concluir() {
    if (!v?.checkin) return;
    const problemasData = validarRetorno(dataRetorno, v.checkin.em);
    setErros(problemasData);
    if (problemasData.length) return;
    const final = { ...v, retorno: { data: dataRetorno } };
    const problemas = validarVisitaCompleta(final, fotos);
    setErros(problemas);
    if (problemas.length) return;
    cancelarTextoPendente();
    const repo = await obterRepositorio();
    await repo.salvarVisita(final);
    await repo.finalizar(v.id, isoLocal(new Date()));
    notificarMudanca();
    void sincronizarAgora({ ignorarEspera: true }); // se houver rede, já sobe; senão fica na fila
    onFim("Visita concluída e salva no aparelho. Ela será enviada automaticamente quando houver conexão.");
  }

  // ------------------------------------------------------------------ render
  if (!carregado) return <ActivityIndicator style={{ flex: 1 }} />;

  const produtorAtual = produtores.find((p) => p.id === (v?.produtorId ?? produtorId));
  const ocorrenciasAltas = v?.checklist.ocorrencias.filter((o) => o.nivel === "alto") ?? [];
  const limites = v?.checkin ? limitesRetorno(v.checkin.em) : null;

  return (
    <View style={{ flex: 1 }}>
      <View style={estilos.cabecalho}>
        <TouchableOpacity onPress={voltar} accessibilityRole="button">
          <Text style={estilos.link}>‹ {etapa <= 1 ? "Minhas visitas" : "Voltar"}</Text>
        </TouchableOpacity>
        {v ? (
          <TouchableOpacity onPress={descartar} accessibilityRole="button">
            <Text style={[estilos.link, { color: cores.erro }]}>Descartar</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <ScrollView contentContainerStyle={estilos.box} keyboardShouldPersistTaps="handled">
        <Text style={ui.suave}>
          Etapa {etapa + 1} de {ETAPAS.length}
          {v ? " · salvo no aparelho ✓" : ""}
        </Text>
        <Text style={[ui.titulo, { marginBottom: 4 }]}>{ETAPAS[etapa]}</Text>
        {v ? <Text style={{ color: cores.suave, marginBottom: 8 }}>{v.fazenda} · {v.produtorNome}</Text> : null}

        {ocupado ? (
          <Aviso tipo="info">
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <ActivityIndicator style={{ marginRight: 8 }} />
              <Text style={{ color: cores.info }}>{ocupado}</Text>
            </View>
          </Aviso>
        ) : null}

        {etapa === 0 && (
          <View>
            {!produtores.length ? (
              <Aviso tipo="alerta">
                Sua carteira de produtores ainda não foi baixada neste aparelho. Conecte-se uma vez (Wi-Fi ou dados) e abra uma nova visita; depois funciona sem sinal.
              </Aviso>
            ) : null}
            <Campo value={busca} onChangeText={setBusca} placeholder="Buscar fazenda, produtor ou município" />
            {produtores
              .filter((p) => `${p.fazenda} ${p.nome} ${p.municipio}`.toLowerCase().includes(busca.toLowerCase()))
              .map((p) => (
                <TouchableOpacity key={p.id} style={[estilos.opcao, produtorId === p.id && estilos.opcaoAtiva]} onPress={() => setProdutorId(p.id)} accessibilityRole="button">
                  <Text style={{ fontWeight: "700" }}>{p.fazenda}</Text>
                  <Text>
                    {p.nome} · {p.municipio}/{p.uf}
                  </Text>
                  {p.proximaVisita ? <Text style={ui.suave}>Próxima visita agendada: {formatarDataBR(p.proximaVisita)}</Text> : null}
                </TouchableOpacity>
              ))}
            <Botao texto="Fazer check-in" onPress={fazerCheckin} desabilitado={!produtorId || !!ocupado} />
          </View>
        )}

        {etapa === 1 && v && (
          <View>
            {v.checkin && avisoCheckin(v.checkin.distanciaSedeKm) ? <Aviso tipo="alerta">{avisoCheckin(v.checkin.distanciaSedeKm)!}</Aviso> : null}
            <Text style={ui.rotulo}>Cultura</Text>
            <View style={ui.linha}>
              {CULTURAS.map((c) => (
                <Chip key={c} texto={c} ativo={v.checklist.cultura === c} onPress={() => void persistir({ ...v, checklist: { ...v.checklist, cultura: c } })} />
              ))}
            </View>
            <Campo rotulo="Estádio fenológico" value={estadio} onChangeText={mudarEstadio} placeholder="Ex.: V6, R1" autoCapitalize="characters" />
            <Text style={ui.rotulo}>Ocorrências (pragas, doenças, plantas daninhas)</Text>
            <View style={ui.linha}>
              {TIPOS.map((t) => (
                <Chip key={t.valor} texto={t.rotulo} ativo={tipoOc === t.valor} onPress={() => setTipoOc(t.valor)} />
              ))}
            </View>
            <Campo value={nomeOc} onChangeText={setNomeOc} placeholder="Ex.: lagarta-do-cartucho, ferrugem" />
            <View style={ui.linha}>
              {NIVEIS.map((n) => (
                <Chip key={n.valor} texto={`nível ${n.rotulo}`} ativo={nivelOc === n.valor} onPress={() => setNivelOc(n.valor)} />
              ))}
            </View>
            <Botao texto="Adicionar ocorrência" secundario onPress={adicionarOcorrencia} desabilitado={!nomeOc.trim()} />
            {v.checklist.ocorrencias.map((o) => (
              <View key={o.id} style={estilos.item}>
                <Text style={{ flex: 1 }}>
                  • {o.nome} ({TIPOS.find((t) => t.valor === o.tipo)?.rotulo}, nível {NIVEIS.find((n) => n.valor === o.nivel)?.rotulo})
                </Text>
                <TouchableOpacity onPress={() => void removerOcorrencia(o.id)} accessibilityLabel={`Remover ${o.nome}`}>
                  <Text style={{ color: cores.erro }}>remover</Text>
                </TouchableOpacity>
              </View>
            ))}
            {ocorrenciasAltas.length ? <Aviso tipo="info">{`Ocorrência de nível alto exige ${FOTOS_OCORRENCIA_ALTA} fotos dela na próxima etapa.`}</Aviso> : null}
            <Erros lista={erros} />
            <Botao texto="Avançar" onPress={() => void avancar({ checklist: { ...v.checklist, estadio: estadio.trim() } }, validarChecklist({ ...v.checklist, estadio }))} />
          </View>
        )}

        {etapa === 2 && v && (
          <View>
            <Text style={{ color: cores.texto }}>
              {fotos.length} de {MAX_FOTOS} foto(s) · mínimo 1
            </Text>
            {ocorrenciasAltas.map((o) => {
              const qtd = fotos.filter((f) => f.ocorrenciaId === o.id).length;
              return (
                <Text key={o.id} style={{ color: qtd >= FOTOS_OCORRENCIA_ALTA ? cores.ok : cores.erro }}>
                  {o.nome} (nível alto): {qtd}/{FOTOS_OCORRENCIA_ALTA} fotos
                </Text>
              );
            })}
            <Text style={ui.rotulo}>A próxima foto é de:</Text>
            <View style={ui.linha}>
              <Chip texto="Lavoura (geral)" ativo={alvoFoto === null} onPress={() => setAlvoFoto(null)} />
              {v.checklist.ocorrencias.map((o) => (
                <Chip key={o.id} texto={o.nome} ativo={alvoFoto === o.id} onPress={() => setAlvoFoto(o.id)} />
              ))}
            </View>
            <Botao texto="Tirar foto" secundario onPress={tirarFoto} desabilitado={!!ocupado || fotos.length >= MAX_FOTOS} />
            {fotos.map((f) => (
              <View key={f.id} style={[ui.cartao, { marginTop: 8 }]}>
                <View style={{ flexDirection: "row" }}>
                  <Image source={{ uri: f.arquivo }} style={estilos.miniatura} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={ui.suave}>
                      {new Date(f.tiradaEm).toLocaleTimeString("pt-BR")} · {Math.round(f.tamanhoBytes / 1024)} KB{f.lat === null ? " · sem GPS" : ""}
                    </Text>
                    <View style={[ui.linha, { marginTop: 4 }]}>
                      <Chip texto="geral" ativo={f.ocorrenciaId === null} onPress={() => void marcarFoto(f, null)} />
                      {v.checklist.ocorrencias.map((o) => (
                        <Chip key={o.id} texto={o.nome} ativo={f.ocorrenciaId === o.id} onPress={() => void marcarFoto(f, o.id)} />
                      ))}
                    </View>
                    <TouchableOpacity onPress={() => removerFoto(f)}>
                      <Text style={{ color: cores.erro }}>remover</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
            <Erros lista={erros} />
            <Botao texto="Avançar" onPress={() => void avancar({}, validarFotos(v.checklist, fotos))} desabilitado={!!ocupado} />
          </View>
        )}

        {etapa === 3 && v && (
          <View>
            {!produtosAtivos.length ? <Aviso tipo="alerta">Catálogo de produtos ainda não baixado neste aparelho. Conecte-se uma vez para baixar.</Aviso> : null}
            <Text style={ui.rotulo}>Produto (somente ativos no catálogo)</Text>
            {produtosAtivos.map((p) => (
              <TouchableOpacity key={p.id} style={[estilos.opcao, produtoId === p.id && estilos.opcaoAtiva]} onPress={() => setProdutoId(p.id)} accessibilityRole="button">
                <Text>
                  {p.nome} ({p.unidade})
                </Text>
              </TouchableOpacity>
            ))}
            <Campo rotulo="Dose" value={dose} onChangeText={setDose} placeholder="Ex.: 0,5" keyboardType="decimal-pad" />
            <Campo rotulo="Observação" value={observacao} onChangeText={setObservacao} placeholder="Opcional" />
            <Botao texto="Adicionar recomendação" secundario onPress={adicionarRecomendacao} desabilitado={!produtoId || !dose} />
            {v.recomendacoes.map((r) => (
              <View key={r.id} style={estilos.item}>
                <Text style={{ flex: 1 }}>
                  • {r.produtoNome}: {String(r.dose).replace(".", ",")} {r.unidade}
                  {r.observacao ? ` — ${r.observacao}` : ""}
                </Text>
                <TouchableOpacity onPress={() => void persistir({ ...v, recomendacoes: v.recomendacoes.filter((x) => x.id !== r.id) })}>
                  <Text style={{ color: cores.erro }}>remover</Text>
                </TouchableOpacity>
              </View>
            ))}
            <Erros lista={erros} />
            <Botao texto="Avançar" onPress={() => void avancar({}, [])} />
          </View>
        )}

        {etapa === 4 && v && (
          <View>
            <Campo rotulo="Nome de quem acompanhou a visita" value={nomeConfirmacao} onChangeText={mudarNomeConfirmacao} autoCapitalize="words" />
            <View style={ui.linha}>
              <Chip texto={`O próprio produtor (${v.produtorNome})`} ativo={nomeConfirmacao === v.produtorNome} onPress={() => mudarNomeConfirmacao(v.produtorNome)} />
            </View>
            <Erros lista={erros} />
            <Botao texto="Confirmar" onPress={() => void avancar({ confirmacao: { nome: nomeConfirmacao.trim(), em: isoLocal(new Date()) } }, validarConfirmacao(nomeConfirmacao))} />
          </View>
        )}

        {etapa === 5 && v && limites && v.checkin && (
          <View>
            <Text style={{ color: cores.texto }}>
              Escolha entre {formatarDataBR(limites.min)} e {formatarDataBR(limites.max)}.
            </Text>
            {produtorAtual?.proximaVisita && produtorAtual.proximaVisita > dataLocal(v.checkin.em) ? (
              <Aviso tipo="info">{`Este produtor já tem retorno em ${formatarDataBR(produtorAtual.proximaVisita)}. Se as datas forem diferentes, vale a mais próxima e a outra fica no histórico.`}</Aviso>
            ) : null}
            <View style={[ui.linha, { marginTop: 8 }]}>
              {[7, 15, 30, 60].map((d) => {
                const data = somarDias(dataLocal(v.checkin!.em), d);
                return <Chip key={d} texto={`+${d} dias`} ativo={dataRetorno === data} onPress={() => mudarDataRetorno(data)} />;
              })}
            </View>
            <Campo rotulo="Data do retorno (AAAA-MM-DD)" value={dataRetorno} onChangeText={mudarDataRetorno} placeholder={limites.min} />
            <Erros lista={erros} />
            <Botao texto="Concluir visita" onPress={concluir} />
            <Text style={[ui.suave, { marginTop: 8 }]}>Ao concluir, a visita fica salva no aparelho e entra na fila de envio. Não precisa de sinal.</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const estilos = StyleSheet.create({
  box: { padding: 16, paddingBottom: 48 },
  cabecalho: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 8 },
  link: { color: cores.primaria, fontWeight: "600", paddingVertical: 6 },
  opcao: { backgroundColor: "#fff", borderWidth: 1, borderColor: cores.borda, borderRadius: 8, padding: 10, marginBottom: 6 },
  opcaoAtiva: { borderColor: cores.primaria, borderWidth: 2 },
  item: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  miniatura: { width: 72, height: 72, borderRadius: 6, backgroundColor: "#ddd" },
});
