import React, { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import { API_URL, API_KEY } from "../config";

type Props = { token: string; onNovaVisita: () => void; onSair: () => void };

export default function VisitListScreen({ token, onNovaVisita, onSair }: Props) {
  const [visitas, setVisitas] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    carregar();
  }, []);

  async function carregar() {
    setCarregando(true);
    const resp = await fetch(`${API_URL}/visitas`, {
      headers: { "x-api-key": API_KEY, Authorization: `Bearer ${token}` },
    });
    const lista = await resp.json();
    const detalhadas = [];
    for (const v of lista) {
      const r = await fetch(`${API_URL}/visitas/${v.id}`, {
        headers: { "x-api-key": API_KEY, Authorization: `Bearer ${token}` },
      });
      detalhadas.push(await r.json());
    }
    setVisitas(detalhadas);
    setCarregando(false);
  }

  return (
    <View style={styles.box}>
      <View style={styles.topo}>
        <Text style={styles.titulo}>Minhas visitas</Text>
        <TouchableOpacity onPress={onSair}>
          <Text style={styles.link}>Sair</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity style={styles.botao} onPress={onNovaVisita}>
        <Text style={styles.botaoTexto}>+ Nova visita técnica</Text>
      </TouchableOpacity>
      {carregando ? (
        <ActivityIndicator style={{ marginTop: 32 }} />
      ) : (
        <FlatList
          data={visitas}
          keyExtractor={(v) => String(v.id)}
          onRefresh={carregar}
          refreshing={carregando}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.cardTitulo}>{item.produtor?.fazenda}</Text>
              <Text>{item.produtor?.nome} · {new Date(item.checkinEm).toLocaleDateString("pt-BR")}</Text>
              <Text style={styles.status}>
                {item.status === "concluida" ? "Concluída" : "Em andamento"} · {item.fotos?.length || 0} foto(s) ·{" "}
                {item.recomendacoes?.length || 0} recomendação(ões)
              </Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, padding: 16 },
  topo: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  titulo: { fontSize: 20, fontWeight: "700", color: "#0b3d2e" },
  link: { color: "#2e7d5b", fontWeight: "600" },
  botao: { backgroundColor: "#2e7d5b", padding: 14, borderRadius: 8, alignItems: "center", marginBottom: 16 },
  botaoTexto: { color: "#fff", fontWeight: "700" },
  card: { backgroundColor: "#fff", borderRadius: 8, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: "#d9e2dc" },
  cardTitulo: { fontWeight: "700", marginBottom: 2 },
  status: { color: "#5b6b63", marginTop: 4, fontSize: 12 },
});
