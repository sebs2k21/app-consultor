import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import LoginScreen from "./src/screens/LoginScreen";
import VisitListScreen from "./src/screens/VisitListScreen";
import VisitFlowScreen from "./src/screens/VisitFlowScreen";
import { apagarSessao, carregarSessao, type Sessao } from "./src/armazenamento/sessao";
import { iniciarSincronizacao, obterRepositorio, pararSincronizacao, sincronizarAgora } from "./src/sync/servico";
import { cancelarSincronizacaoEmSegundoPlano, registrarSincronizacaoEmSegundoPlano } from "./src/sync/segundoPlano";
import { Aviso, cores } from "./src/componentes/ui";

type Tela = { nome: "lista" } | { nome: "visita"; id: string | null };

export default function App() {
  const [carregando, setCarregando] = useState(true);
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [tela, setTela] = useState<Tela>({ nome: "lista" });
  const [mensagem, setMensagem] = useState<string | null>(null);

  useEffect(() => {
    carregarSessao()
      .then(async (s) => {
        // Token vencido não apaga nada: a fila fica guardada e volta a enviar após novo login.
        if (s && Date.parse(s.expiraEm) > Date.now()) await entrarNaSessao(s);
      })
      .finally(() => setCarregando(false));
    return () => pararSincronizacao();
  }, []);

  async function entrarNaSessao(s: Sessao) {
    setSessao(s);
    await iniciarSincronizacao(s);
    void registrarSincronizacaoEmSegundoPlano();
  }

  // RN11: ao sair, apaga o que já foi sincronizado e avisa se houver algo pendente.
  async function sair() {
    if (!sessao) return;
    const repo = await obterRepositorio();
    const fila = await repo.resumoFila(sessao.consultorId);
    const naoEnviadas = fila.pendentes + fila.comErro + fila.rascunhos;
    const executarSaida = async () => {
      await repo.limparAoSair(sessao.consultorId);
      pararSincronizacao();
      await cancelarSincronizacaoEmSegundoPlano();
      await apagarSessao();
      setSessao(null);
      setTela({ nome: "lista" });
    };
    if (!naoEnviadas) return executarSaida();
    Alert.alert(
      "Há visitas não enviadas",
      `${naoEnviadas} visita(s) ainda não chegaram ao servidor. Se sair agora, elas continuam guardadas (criptografadas) neste aparelho e só serão enviadas quando você entrar de novo nesta conta.`,
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Sincronizar agora", onPress: () => void sincronizarAgora({ ignorarEspera: true }) },
        { text: "Sair mesmo assim", style: "destructive", onPress: () => void executarSaida() },
      ],
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={estilos.container}>
        <StatusBar style="dark" />
        {carregando ? (
          <ActivityIndicator style={{ flex: 1 }} />
        ) : !sessao ? (
          <LoginScreen onLogin={(s) => void entrarNaSessao(s)} />
        ) : tela.nome === "lista" ? (
          <View style={{ flex: 1 }}>
            {mensagem ? (
              <View style={{ paddingHorizontal: 16 }}>
                <Aviso tipo="ok">
                  <Text style={{ color: cores.ok }} onPress={() => setMensagem(null)}>
                    {mensagem} (tocar para fechar)
                  </Text>
                </Aviso>
              </View>
            ) : null}
            <VisitListScreen
              sessao={sessao}
              onNovaVisita={() => {
                setMensagem(null);
                setTela({ nome: "visita", id: null });
              }}
              onContinuar={(id) => {
                setMensagem(null);
                setTela({ nome: "visita", id });
              }}
              onSair={() => void sair()}
            />
          </View>
        ) : (
          <VisitFlowScreen
            sessao={sessao}
            visitaId={tela.id}
            onFim={(m) => {
              setMensagem(m ?? null);
              setTela({ nome: "lista" });
            }}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const estilos = StyleSheet.create({
  container: { flex: 1, backgroundColor: cores.fundo },
});
