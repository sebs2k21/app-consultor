import React from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextInputProps, type ViewStyle } from "react-native";

export const cores = {
  fundo: "#f4f7f5",
  primaria: "#2e7d5b",
  titulo: "#0b3d2e",
  texto: "#1d2a24",
  suave: "#5b6b63",
  borda: "#d9e2dc",
  erro: "#b3261e",
  erroFundo: "#fdecea",
  alerta: "#8a5a00",
  alertaFundo: "#fff4d6",
  ok: "#1e6b46",
  okFundo: "#e3f4ea",
  info: "#1f4e79",
  infoFundo: "#e6eff8",
};

export function Botao({ texto, onPress, desabilitado, secundario, perigo, carregando, estilo }: {
  texto: string;
  onPress: () => void;
  desabilitado?: boolean;
  secundario?: boolean;
  perigo?: boolean;
  carregando?: boolean;
  estilo?: ViewStyle;
}) {
  const corTexto = secundario ? (perigo ? cores.erro : cores.primaria) : "#fff";
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={[estilos.botao, secundario && estilos.botaoSecundario, perigo && secundario && { borderColor: cores.erro }, perigo && !secundario && { backgroundColor: cores.erro }, (desabilitado || carregando) && { opacity: 0.45 }, estilo]}
      onPress={onPress}
      disabled={desabilitado || carregando}
    >
      {carregando ? <ActivityIndicator color={corTexto} /> : <Text style={[estilos.botaoTexto, { color: corTexto }]}>{texto}</Text>}
    </TouchableOpacity>
  );
}

export function Chip({ texto, ativo, onPress }: { texto: string; ativo: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: ativo }} style={[estilos.chip, ativo && estilos.chipAtivo]} onPress={onPress}>
      <Text style={{ color: ativo ? "#fff" : cores.texto }}>{texto}</Text>
    </TouchableOpacity>
  );
}

export function Campo(props: TextInputProps & { rotulo?: string }) {
  const { rotulo, style, ...resto } = props;
  return (
    <View>
      {rotulo ? <Text style={estilos.rotulo}>{rotulo}</Text> : null}
      <TextInput placeholderTextColor="#8a968f" style={[estilos.input, style]} {...resto} />
    </View>
  );
}

type TipoAviso = "erro" | "alerta" | "ok" | "info";
const coresAviso: Record<TipoAviso, [string, string]> = {
  erro: [cores.erro, cores.erroFundo],
  alerta: [cores.alerta, cores.alertaFundo],
  ok: [cores.ok, cores.okFundo],
  info: [cores.info, cores.infoFundo],
};

export function Aviso({ tipo, children }: { tipo: TipoAviso; children: React.ReactNode }) {
  const [cor, fundo] = coresAviso[tipo];
  return (
    <View style={[estilos.aviso, { backgroundColor: fundo, borderColor: cor }]}>
      {typeof children === "string" ? <Text style={{ color: cor }}>{children}</Text> : children}
    </View>
  );
}

export function Erros({ lista }: { lista: string[] }) {
  if (!lista.length) return null;
  return (
    <Aviso tipo="erro">
      {lista.map((e) => (
        <Text key={e} style={{ color: cores.erro }}>
          • {e}
        </Text>
      ))}
    </Aviso>
  );
}

export const estilos = StyleSheet.create({
  rotulo: { fontWeight: "600", marginTop: 12, marginBottom: 6, color: cores.texto },
  input: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cfd8d3", borderRadius: 8, padding: 10, marginBottom: 8, color: cores.texto },
  linha: { flexDirection: "row", flexWrap: "wrap", marginBottom: 4 },
  chip: { borderWidth: 1, borderColor: cores.primaria, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12, marginRight: 8, marginBottom: 8 },
  chipAtivo: { backgroundColor: cores.primaria },
  botao: { backgroundColor: cores.primaria, padding: 14, borderRadius: 8, alignItems: "center", marginTop: 12 },
  botaoSecundario: { backgroundColor: "#fff", borderWidth: 1, borderColor: cores.primaria },
  botaoTexto: { fontWeight: "700" },
  aviso: { borderWidth: 1, borderRadius: 8, padding: 10, marginVertical: 8 },
  cartao: { backgroundColor: "#fff", borderRadius: 8, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: cores.borda },
  titulo: { fontSize: 20, fontWeight: "700", color: cores.titulo },
  suave: { color: cores.suave, fontSize: 12 },
});
