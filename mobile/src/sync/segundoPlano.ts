// Sincronização em segundo plano.
//  - Android: expo-background-task usa o WorkManager. Intervalo mínimo de 15 min, só com rede
//    (o próprio sistema espera a conexão), sobrevive a reinício do aparelho. Doze/App Standby e
//    fabricantes com economia agressiva de bateria podem atrasar a execução.
//  - iOS: usa BGTaskScheduler (BGProcessingTask). O sistema decide QUANDO rodar (uso do app,
//    bateria, rede); não há garantia de horário e não roda se o usuário fechar o app à força.
//    Além disso o upload das fotos usa URLSession em background, que continua com o app suspenso.
// Este arquivo precisa ser importado no ponto de entrada (index.ts), em escopo global.
import * as TaskManager from "expo-task-manager";
import * as BackgroundTask from "expo-background-task";
import { carregarSessao } from "../armazenamento/sessao";
import { abrirBanco } from "../armazenamento/banco";
import { RepositorioSqlite } from "../armazenamento/repositorioSqlite";
import { criarMotorSincronizacao } from "../nucleo/motorSincronizacao";
import { criarTransporteHttp } from "./transporteHttp";
import { motorAtivo } from "./servico";

export const TAREFA_SINCRONIZACAO = "sincronizar-visitas";

TaskManager.defineTask(TAREFA_SINCRONIZACAO, async () => {
  try {
    // App vivo: usa o mesmo motor (evita duas filas em paralelo no mesmo processo).
    const ativo = motorAtivo();
    if (ativo) {
      await ativo.sincronizar({ ignorarEspera: true });
      return BackgroundTask.BackgroundTaskResult.Success;
    }
    const sessao = await carregarSessao();
    if (!sessao) return BackgroundTask.BackgroundTaskResult.Success;
    const repo = new RepositorioSqlite(await abrirBanco());
    const motor = criarMotorSincronizacao({ repo, transporte: criarTransporteHttp(() => sessao.token), consultorId: () => sessao.consultorId });
    await motor.sincronizar({ ignorarEspera: true });
    await repo.limparSincronizadasAntigas();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registrarSincronizacaoEmSegundoPlano(): Promise<boolean> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
    if (!(await TaskManager.isTaskRegisteredAsync(TAREFA_SINCRONIZACAO))) {
      await BackgroundTask.registerTaskAsync(TAREFA_SINCRONIZACAO, { minimumInterval: 15 });
    }
    return true;
  } catch {
    // Expo Go no iOS não executa tarefas em segundo plano; a fila segue em primeiro plano.
    return false;
  }
}

export async function cancelarSincronizacaoEmSegundoPlano() {
  try {
    if (await TaskManager.isTaskRegisteredAsync(TAREFA_SINCRONIZACAO)) await BackgroundTask.unregisterTaskAsync(TAREFA_SINCRONIZACAO);
  } catch {
    // ignora
  }
}
