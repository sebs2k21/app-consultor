import React, { useEffect, useState } from "react";
import { SafeAreaView, StyleSheet, ActivityIndicator } from "react-native";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import LoginScreen from "./src/screens/LoginScreen";
import VisitListScreen from "./src/screens/VisitListScreen";
import VisitFlowScreen from "./src/screens/VisitFlowScreen";

export default function App() {
  const [carregando, setCarregando] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [tela, setTela] = useState<"lista" | "visita">("lista");

  useEffect(() => {
    AsyncStorage.getItem("token").then((t) => {
      setToken(t);
      setCarregando(false);
    });
  }, []);

  async function sair() {
    await AsyncStorage.removeItem("token");
    setToken(null);
  }

  if (carregando) return <ActivityIndicator style={{ flex: 1 }} />;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      {!token && <LoginScreen onLogin={setToken} />}
      {token && tela === "lista" && (
        <VisitListScreen token={token} onNovaVisita={() => setTela("visita")} onSair={sair} />
      )}
      {token && tela === "visita" && <VisitFlowScreen token={token} onFim={() => setTela("lista")} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f4f7f5" },
});
