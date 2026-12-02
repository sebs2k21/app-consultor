import React, { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { Sessao } from "../armazenamento/sessao";
import type { VisitaLocal } from "../nucleo/tipos";
import { horasDesde } from "../nucleo/datas";
import { ALERTA_SINCRONIZACAO_H, PRAZO_SINCRONIZACAO_H } from "../nucleo/regras";
import { buscarConfigApp, buscarHistorico, type VisitaServidor } from "../api/cliente";
import { VERSAO_APP } from "../config";
import { precisaAtualizar } from "../nucleo/versao";
import { obterRepositorio, sincronizarAgora, useEstadoSincronizacao, notificarMudanca } from "../sync/servico";
import { Aviso, Botao, cores, estilos as ui } from "../componentes/ui";

type Props = { sessao: Sessao; onNovaVisita: () => void; onContinuar: (id: string) => void; onSair: () => void };

const ROTULO_ESTADO: Record<VisitaLocal["estado"], { texto: string; cor: string; fundo: string }> = {
  rascunho: { texto: "Em preenchimento", cor: cores.info, fundo: cores.infoFundo },
  pendente: { texto: "Aguardando envio", cor: cores.alerta, fundo: cores.alertaFundo },
  enviando: { texto: "Enviando…", cor: cores.alerta, fundo: cores.alertaFundo },
  sincronizada: { texto: "Sincronizada", cor: cores.ok, fundo: cores.okFundo },
  com_erro: { texto: "Precisa de atenção", cor: cores.erro, fundo: cores.erroFundo },
};

function tempoRelativo(iso: string) {
  const h = horasDesde(iso);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} dias`;
}

export default function VisitListScreen({ sessao, onNovaVisita, onContinuar, onSair }: Props) {
  const sync = useEstadoSincronizacao();
  const [locais, setLocais] = useState<VisitaLocal[]>([]);
  const [progresso, setProgresso] = useState<Record<string, string>>({});
  const [historico, setHistorico] = useState<VisitaServidor[] | null>(null);
  const [versaoMinima, setVersaoMinima] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const repo = await obterRepositorio();
    const lista = await repo.listarVisitas(sessao.consultorId);
    setLocais(lista);
    const p: Record<string, string> = {};
    for (const v of lista.filter((x) => x.estado === "pendente" || x.estado === "enviando")) {
      const fotos = await repo.fotosDaVisita(v.id);
      p[v.id] = `${fotos.filter((f) => f.enviada).length}/${fotos.length} fotos enviadas`;
    }
    setProgresso(p);
  }, [sessao.consultorId]);

  useEffect(() => {
    void carregar();
  }, [carregar, sync.versao]);

  useEffect(() => {
    if (sync.online) buscarHistorico(sessao.token).then(setHistorico).catch(() => undefined);
  }, [sync.online, sync.ultimaSincronizacaoEm, sessao.token]);

  useEffect(() => {
    if (sync.online) buscarConfigApp().then((c) => setVersaoMinima(c.versaoMinima)).catch(() => undefined);
  }, [sync.online]);

  function abrir(v: VisitaLocal) {
    if (v.estado === "rascunho") return onContinuar(v.id);
    if (v.estado === "com_erro") {
      Alert.alert("Visita recusada pelo servidor", v.ultimoErro ?? "Erro desconhecido", [
        { text: "Fechar", style: "cancel" },
        {
          text: "Tentar de novo",
          onPress: async () => {
            await (await obterRepositorio()).reenfileirar(v.id);
            notificarMudanca();
            void sincronizarAgora({ ignorarEspera: true });
          },
        },
      ]);
      return;
    }
    const linhas = [
      v.ultimoErro && v.estado !== "sincronizada" ? `Última tentativa: ${v.ultimoErro}` : null,
      v.proximaTentativaEm && v.estado === "pendente" ? `Próxima tentativa automática: ${new Date(v.proximaTentativaEm).toLocaleTimeString("pt-BR")}` : null,
      v.sinalizacoes.length ? `Sinalizações para o gestor: ${v.sinalizacoes.map((s) => s.detalhe).join("; ")}` : null,
    ].filter(Boolean);
    Alert.alert(v.fazenda, linhas.join("\n\n") || ROTULO_ESTADO[v.estado].texto);
  }

  const { fila } = sync;
  const atrasoH = fila.maisAntigaPendenteEm ? horasDesde(fila.maisAntigaPendenteEm) : 0;

  return (
    <View style={estilos.box}>
      <View style={estilos.topo}>
        <View>
          <Text style={ui.titulo}>Minhas visitas</Text>
          <Text style={ui.suave}>{sessao.nome}</Text>
        </View>
        <TouchableOpacity onPress={onSair} accessibilityRole="button">
          <Text style={estilos.link}>Sair</Text>
        </TouchableOpacity>
      </View>

      {precisaAtualizar(VERSAO_APP, versaoMinima) ? (
        <Aviso tipo="erro">{`Esta versão (${VERSAO_APP}) não é mais aceita pelo servidor. Atualize o App do Consultor na loja. Suas visitas continuam guardadas neste aparelho e sobem depois da atualização.`}</Aviso>
      ) : null}

      {/* RN10: o consultor vê o que ainda não foi sincronizado. */}
      <View style={[ui.cartao, { borderColor: fila.pendentes || fila.comErro ? cores.alerta : cores.borda }]}>
        <Text style={{ fontWeight: "700", color: cores.texto }}>
          {sync.online === false ? "● Sem conexão" : sync.online ? "● Conectado" : "● Verificando conexão"}
          {sync.sincronizando ? " · sincronizando…" : ""}
        </Text>
        <Text style={{ marginTop: 4, color: cores.texto }}>
          {fila.pendentes ? `${fila.pendentes} visita(s) aguardando envio` : "Nenhuma visita aguardando envio"}
          {fila.comErro ? ` · ${fila.comErro} precisa(m) de atenção` : ""}
          {fila.rascunhos ? ` · ${fila.rascunhos} em preenchimento` : ""}
        </Text>
        {sync.ultimaSincronizacaoEm ? <Text style={ui.suave}>Último envio: {new Date(sync.ultimaSincronizacaoEm).toLocaleString("pt-BR")}</Text> : null}
        {fila.pendentes > 0 && atrasoH > ALERTA_SINCRONIZACAO_H ? (
          <Aviso tipo={atrasoH > PRAZO_SINCRONIZACAO_H ? "erro" : "alerta"}>
            {`Há visita feita há ${tempoRelativo(fila.maisAntigaPendenteEm!)} sem envio. O prazo é de ${PRAZO_SINCRONIZACAO_H} h: conecte-se a uma rede (Wi-Fi da sede, cidade) e abra o app.`}
          </Aviso>
        ) : null}
        {fila.pendentes > 0 ? <Botao texto="Sincronizar agora" secundario onPress={() => void sincronizarAgora({ ignorarEspera: true })} carregando={sync.sincronizando} /> : null}
      </View>

      <Botao texto="+ Nova visita técnica" onPress={onNovaVisita} estilo={{ marginBottom: 12 }} />

      <FlatList
        data={locais}
        keyExtractor={(v) => v.id}
        ListEmptyComponent={<Text style={ui.suave}>Nenhuma visita neste aparelho.</Text>}
        renderItem={({ item }) => {
          const rotulo = ROTULO_ESTADO[item.estado];
          return (
            <TouchableOpacity style={ui.cartao} onPress={() => abrir(item)} accessibilityRole="button">
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontWeight: "700", flexShrink: 1 }}>{item.fazenda}</Text>
                <Text style={[estilos.selo, { color: rotulo.cor, backgroundColor: rotulo.fundo }]}>{rotulo.texto}</Text>
              </View>
              <Text>
                {item.produtorNome} · {item.checkin ? new Date(item.checkin.em).toLocaleString("pt-BR") : new Date(item.criadaEm).toLocaleString("pt-BR")}
              </Text>
              {item.estado === "rascunho" ? <Text style={ui.suave}>Toque para continuar (etapa {item.etapa + 1} de 6)</Text> : null}
              {progresso[item.id] ? <Text style={ui.suave}>{progresso[item.id]}</Text> : null}
              {item.estado === "pendente" && item.ultimoErro ? <Text style={ui.suave}>{item.ultimoErro}</Text> : null}
              {item.estado === "com_erro" ? <Text style={{ color: cores.erro, fontSize: 12 }}>{item.ultimoErro}</Text> : null}
              {item.estado !== "sincronizada" && item.estado !== "rascunho" && horasDesde(item.criadaEm) > ALERTA_SINCRONIZACAO_H ? (
                <Text style={{ color: cores.erro, fontSize: 12 }}>Feita há {tempoRelativo(item.criadaEm)} — prazo de envio: 72 h</Text>
              ) : null}
            </TouchableOpacity>
          );
        }}
        ListFooterComponent={
          historico && historico.length ? (
            <View style={{ marginTop: 16 }}>
              <Text style={[ui.rotulo, { marginTop: 0 }]}>Histórico no servidor</Text>
              {historico.slice(0, 20).map((h) => (
                <View key={h.id} style={ui.cartao}>
                  <Text style={{ fontWeight: "700" }}>{h.produtor?.fazenda}</Text>
                  <Text style={ui.suave}>
                    {new Date(h.checkinEm).toLocaleDateString("pt-BR")} · {h.status === "concluida" ? "Concluída" : h.status === "aguardando_fotos" ? "Recebendo fotos" : "Em andamento"} · {h.qtdFotos} foto(s) · {h.qtdRecomendacoes} recomendação(ões)
                  </Text>
                </View>
              ))}
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

const estilos = StyleSheet.create({
  box: { flex: 1, padding: 16 },
  topo: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  link: { color: cores.primaria, fontWeight: "600" },
  selo: { fontSize: 11, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: "hidden", marginLeft: 8 },
});
