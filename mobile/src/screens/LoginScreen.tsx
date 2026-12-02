import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_URL, API_KEY } from "../config";

export default function LoginScreen({ onLogin }: { onLogin: (token: string) => void }) {
  const [email, setEmail] = useState("ana.souza@exemplo.com");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");

  async function entrar() {
    setErro("");
    const resp = await fetch(`${API_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": API_KEY },
      body: JSON.stringify({ email, senha }),
    });
    const json = await resp.json();
    if (!resp.ok) {
      setErro(json.erro);
      return;
    }
    await AsyncStorage.setItem("token", json.token);
    await AsyncStorage.setItem("consultor", JSON.stringify(json.consultor));
    onLogin(json.token);
  }

  return (
    <View style={styles.box}>
      <Text style={styles.titulo}>App do Consultor</Text>
      <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" placeholder="E-mail" />
      <TextInput style={styles.input} value={senha} onChangeText={setSenha} secureTextEntry placeholder="Senha" />
      {!!erro && <Text style={styles.erro}>{erro}</Text>}
      <TouchableOpacity style={styles.botao} onPress={entrar}>
        <Text style={styles.botaoTexto}>Entrar</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, justifyContent: "center", padding: 24 },
  titulo: { fontSize: 24, fontWeight: "700", color: "#0b3d2e", marginBottom: 24, textAlign: "center" },
  input: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cfd8d3", borderRadius: 8, padding: 12, marginBottom: 12 },
  erro: { color: "#b3261e", marginBottom: 12 },
  botao: { backgroundColor: "#2e7d5b", padding: 14, borderRadius: 8, alignItems: "center" },
  botaoTexto: { color: "#fff", fontWeight: "700" },
});
