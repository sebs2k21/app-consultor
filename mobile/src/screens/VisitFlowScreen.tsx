import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Alert,
} from "react-native";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
import { API_URL, API_KEY } from "../config";

type Props = { token: string; onFim: () => void };

const ETAPAS = ["Check-in", "Checklist da lavoura", "Fotos", "Recomendações", "Confirmação do produtor", "Agendar retorno"];
const CULTURAS = ["soja", "milho", "algodão", "café", "outra"];
const NIVEIS = ["baixo", "medio", "alto"];

export default function VisitFlowScreen({ token, onFim }: Props) {
  const [etapa, setEtapa] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [visitaId, setVisitaId] = useState<number | null>(null);

  const [produtores, setProdutores] = useState<any[]>([]);
  const [produtorId, setProdutorId] = useState<number | null>(null);

  const [cultura, setCultura] = useState("soja");
  const [estadio, setEstadio] = useState("");
  const [praga, setPraga] = useState("");
  const [nivel, setNivel] = useState("baixo");
  const [pragas, setPragas] = useState<any[]>([]);

  const [fotos, setFotos] = useState<string[]>([]);

  const [produtos, setProdutos] = useState<any[]>([]);
  const [produtoId, setProdutoId] = useState<number | null>(null);
  const [dose, setDose] = useState("");
  const [observacao, setObservacao] = useState("");
  const [itens, setItens] = useState<any[]>([]);

  const [nomeProdutor, setNomeProdutor] = useState("");
  const [dataRetorno, setDataRetorno] = useState("");

  useEffect(() => {
    fetch(`${API_URL}/catalogo/produtores`, {
      headers: { "x-api-key": API_KEY, Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then(setProdutores);
  }, []);

  useEffect(() => {
    if (etapa === 3) {
      fetch(`${API_URL}/catalogo/produtos`, {
        headers: { "x-api-key": API_KEY, Authorization: `Bearer ${token}` },
      })
        .then((r) => r.json())
        .then(setProdutos);
    }
  }, [etapa]);

  // Tenta de novo em caso de falha de rede
  async function enviarComRetry(caminho: string, metodo: string, corpo: any) {
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try {
        const resp = await fetch(`${API_URL}${caminho}`, {
          method: metodo,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": API_KEY,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(corpo),
        });
        return await resp.json();
      } catch (e) {
        console.log("falha no envio, tentativa", tentativa, e);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    throw new Error("Sem conexão");
  }

  async function fazerCheckin() {
    setEnviando(true);
    await Location.requestForegroundPermissionsAsync();
    await Location.requestBackgroundPermissionsAsync().catch(() => null);
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
    const visita = await enviarComRetry("/visitas", "POST", {
      produtorId,
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
    });
    if (visita.erro) {
      Alert.alert("Check-in", visita.erro);
      setEnviando(false);
      return;
    }
    setVisitaId(visita.id);
    setEnviando(false);
    setEtapa(1);
  }

  async function enviarChecklist() {
    setEnviando(true);
    await enviarComRetry(`/visitas/${visitaId}/checklist`, "PATCH", { cultura, estadio, pragas });
    setEnviando(false);
    setEtapa(2);
  }

  async function tirarFoto() {
    const opcoes = { base64: true, quality: 1 };
    const resultado =
      Platform.OS === "web"
        ? await ImagePicker.launchImageLibraryAsync(opcoes)
        : await ImagePicker.launchCameraAsync(opcoes);
    if (!resultado.canceled) {
      const asset = resultado.assets[0];
      setFotos([...fotos, asset.base64 || asset.uri]);
    }
  }

  async function enviarFotos() {
    setEnviando(true);
    await enviarComRetry(`/visitas/${visitaId}/fotos`, "POST", { fotos });
    setEnviando(false);
    setEtapa(3);
  }

  async function enviarRecomendacoes() {
    setEnviando(true);
    await enviarComRetry(`/visitas/${visitaId}/recomendacoes`, "POST", { itens });
    setEnviando(false);
    setEtapa(4);
  }

  async function enviarConfirmacao() {
    setEnviando(true);
    await enviarComRetry(`/visitas/${visitaId}/confirmacao`, "POST", { nome: nomeProdutor });
    setEnviando(false);
    setEtapa(5);
  }

  async function concluir() {
    setEnviando(true);
    await enviarComRetry(`/visitas/${visitaId}/retorno`, "POST", { data: dataRetorno });
    setEnviando(false);
    onFim();
  }

  if (enviando) {
    return (
      <View style={styles.centro}>
        <ActivityIndicator size="large" />
        <Text style={{ marginTop: 12 }}>Enviando...</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.box}>
      <Text style={styles.passo}>
        Etapa {etapa + 1} de {ETAPAS.length}
      </Text>
      <Text style={styles.titulo}>{ETAPAS[etapa]}</Text>

      {etapa === 0 && (
        <View>
          <Text style={styles.rotulo}>Produtor</Text>
          {produtores.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[styles.opcao, produtorId === p.id && styles.opcaoAtiva]}
              onPress={() => setProdutorId(p.id)}
            >
              <Text style={styles.opcaoTitulo}>{p.fazenda}</Text>
              <Text>
                {p.nome} · {p.municipio}/{p.uf}
              </Text>
            </TouchableOpacity>
          ))}
          <Botao texto="Fazer check-in" onPress={fazerCheckin} desabilitado={!produtorId} />
        </View>
      )}

      {etapa === 1 && (
        <View>
          <Text style={styles.rotulo}>Cultura</Text>
          <View style={styles.linha}>
            {CULTURAS.map((c) => (
              <Chip key={c} texto={c} ativo={cultura === c} onPress={() => setCultura(c)} />
            ))}
          </View>
          <Text style={styles.rotulo}>Estádio fenológico</Text>
          <TextInput style={styles.input} value={estadio} onChangeText={setEstadio} placeholder="Ex.: V6, R1" />
          <Text style={styles.rotulo}>Pragas, doenças ou daninhas observadas</Text>
          <TextInput style={styles.input} value={praga} onChangeText={setPraga} placeholder="Ex.: lagarta, ferrugem" />
          <View style={styles.linha}>
            {NIVEIS.map((n) => (
              <Chip key={n} texto={n} ativo={nivel === n} onPress={() => setNivel(n)} />
            ))}
          </View>
          <Botao
            texto="Adicionar ocorrência"
            secundario
            onPress={() => {
              setPragas([...pragas, { nome: praga, nivel }]);
              setPraga("");
            }}
          />
          {pragas.map((p, i) => (
            <Text key={i}>
              • {p.nome} ({p.nivel})
            </Text>
          ))}
          <Botao texto="Avançar" onPress={enviarChecklist} />
        </View>
      )}

      {etapa === 2 && (
        <View>
          <Text>{fotos.length} foto(s) capturada(s)</Text>
          <Botao texto="Tirar foto" secundario onPress={tirarFoto} />
          <Botao texto="Avançar" onPress={enviarFotos} />
        </View>
      )}

      {etapa === 3 && (
        <View>
          <Text style={styles.rotulo}>Produto</Text>
          {produtos.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[styles.opcao, produtoId === p.id && styles.opcaoAtiva]}
              onPress={() => setProdutoId(p.id)}
            >
              <Text>
                {p.nome} ({p.unidade})
              </Text>
            </TouchableOpacity>
          ))}
          <TextInput style={styles.input} value={dose} onChangeText={setDose} placeholder="Dose" keyboardType="numeric" />
          <TextInput style={styles.input} value={observacao} onChangeText={setObservacao} placeholder="Observação" />
          <Botao
            texto="Adicionar recomendação"
            secundario
            onPress={() => {
              setItens([...itens, { produtoId, dose: Number(dose), observacao }]);
              setDose("");
              setObservacao("");
            }}
          />
          {itens.map((it, i) => (
            <Text key={i}>
              • {produtos.find((p) => p.id === it.produtoId)?.nome}: {it.dose}
            </Text>
          ))}
          <Botao texto="Avançar" onPress={enviarRecomendacoes} />
        </View>
      )}

      {etapa === 4 && (
        <View>
          <Text style={styles.rotulo}>Nome de quem acompanhou a visita</Text>
          <TextInput style={styles.input} value={nomeProdutor} onChangeText={setNomeProdutor} />
          <Botao texto="Confirmar" onPress={enviarConfirmacao} desabilitado={!nomeProdutor} />
        </View>
      )}

      {etapa === 5 && (
        <View>
          <Text style={styles.rotulo}>Data do retorno (AAAA-MM-DD)</Text>
          <TextInput style={styles.input} value={dataRetorno} onChangeText={setDataRetorno} placeholder="2026-12-15" />
          <Botao texto="Concluir visita" onPress={concluir} />
        </View>
      )}
    </ScrollView>
  );
}

function Botao({ texto, onPress, desabilitado, secundario }: any) {
  return (
    <TouchableOpacity
      style={[styles.botao, secundario && styles.botaoSecundario, desabilitado && { opacity: 0.4 }]}
      onPress={onPress}
      disabled={desabilitado}
    >
      <Text style={[styles.botaoTexto, secundario && { color: "#2e7d5b" }]}>{texto}</Text>
    </TouchableOpacity>
  );
}

function Chip({ texto, ativo, onPress }: any) {
  return (
    <TouchableOpacity style={[styles.chip, ativo && styles.chipAtivo]} onPress={onPress}>
      <Text style={ativo ? { color: "#fff" } : undefined}>{texto}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  box: { padding: 16, paddingBottom: 48 },
  centro: { flex: 1, alignItems: "center", justifyContent: "center" },
  passo: { color: "#5b6b63", fontSize: 12 },
  titulo: { fontSize: 20, fontWeight: "700", color: "#0b3d2e", marginBottom: 16 },
  rotulo: { fontWeight: "600", marginTop: 12, marginBottom: 6 },
  input: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cfd8d3", borderRadius: 8, padding: 10, marginBottom: 8 },
  linha: { flexDirection: "row", flexWrap: "wrap", marginBottom: 8 },
  chip: { borderWidth: 1, borderColor: "#2e7d5b", borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12, marginRight: 8, marginBottom: 8 },
  chipAtivo: { backgroundColor: "#2e7d5b" },
  opcao: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#d9e2dc", borderRadius: 8, padding: 10, marginBottom: 6 },
  opcaoAtiva: { borderColor: "#2e7d5b", borderWidth: 2 },
  opcaoTitulo: { fontWeight: "700" },
  botao: { backgroundColor: "#2e7d5b", padding: 14, borderRadius: 8, alignItems: "center", marginTop: 12 },
  botaoSecundario: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#2e7d5b" },
  botaoTexto: { color: "#fff", fontWeight: "700" },
});
