import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { entrar, ErroApi } from "../api/cliente";
import { salvarSessao, type Sessao } from "../armazenamento/sessao";
import { ErroDeRede } from "../nucleo/motorSincronizacao";
import { Botao, Campo, Erros, cores } from "../componentes/ui";

// O login precisa de rede uma vez; depois o app trabalha offline com o token guardado no cofre.
export default function LoginScreen({ onLogin }: { onLogin: (s: Sessao) => void }) {
  const [email, setEmail] = useState(__DEV__ ? "ana.souza@exemplo.com" : "");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function acessar() {
    setErro("");
    setEnviando(true);
    try {
      const r = await entrar(email, senha);
      const sessao: Sessao = { token: r.token, expiraEm: r.expiraEm, consultorId: r.consultor.id, nome: r.consultor.nome };
      await salvarSessao(sessao);
      onLogin(sessao);
    } catch (e) {
      if (e instanceof ErroDeRede) setErro("Sem conexão. O primeiro acesso precisa de internet; depois as visitas funcionam sem sinal.");
      else if (e instanceof ErroApi) setErro(e.message);
      else setErro("Não foi possível entrar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <KeyboardAvoidingView style={estilos.box} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Text style={estilos.titulo}>App do Consultor</Text>
      <Campo value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="E-mail" />
      <Campo value={senha} onChangeText={setSenha} secureTextEntry autoComplete="password" placeholder="Senha" onSubmitEditing={acessar} />
      <Erros lista={erro ? [erro] : []} />
      <Botao texto="Entrar" onPress={acessar} carregando={enviando} desabilitado={!email || !senha} />
      <View style={{ height: 24 }} />
    </KeyboardAvoidingView>
  );
}

const estilos = StyleSheet.create({
  box: { flex: 1, justifyContent: "center", padding: 24 },
  titulo: { fontSize: 24, fontWeight: "700", color: cores.titulo, marginBottom: 24, textAlign: "center" },
});
