import { registerRootComponent } from "expo";
// A tarefa de sincronização em segundo plano precisa ser definida em escopo global,
// antes do app montar (exigência do expo-task-manager).
import "./src/sync/segundoPlano";
import App from "./App";

registerRootComponent(App);
