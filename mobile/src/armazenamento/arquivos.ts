// Fotos ficam como arquivos no diretório privado do app (não na galeria, não no banco).
// Antes eram guardadas em base64 na memória do JS em qualidade máxima (~2,3 a 4,2 MB cada),
// o que deixava o envio lento e contribuía para o app ser encerrado pelo sistema.
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

const LADO_MAXIMO_PX = 1600; // suficiente para identificar praga/doença na lavoura
const QUALIDADE_JPEG = 0.6; // resulta em ~200–400 KB por foto

function diretorioFotos() {
  const dir = new Directory(Paths.document, "fotos");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Reduz, comprime (sem EXIF) e move a foto para o armazenamento privado. Devolve URI, tamanho e SHA-256. */
export async function guardarFoto(uriOriginal: string, largura: number, altura: number, fotoId: string) {
  const contexto = ImageManipulator.manipulate(uriOriginal);
  if (Math.max(largura, altura) > LADO_MAXIMO_PX) {
    contexto.resize(largura >= altura ? { width: LADO_MAXIMO_PX } : { height: LADO_MAXIMO_PX });
  }
  const imagem = await contexto.renderAsync();
  const salva = await imagem.saveAsync({ compress: QUALIDADE_JPEG, format: SaveFormat.JPEG });
  const destino = new File(diretorioFotos(), `${fotoId}.jpg`);
  const temporario = new File(salva.uri);
  await temporario.move(destino);
  apagarArquivoSilencioso(uriOriginal); // original da câmera (cache)
  return { uri: destino.uri, tamanhoBytes: destino.size, sha256: await destino.digest("SHA-256") };
}

export function apagarArquivoSilencioso(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // arquivo já não existe
  }
}
