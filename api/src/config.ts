export const PORTA = Number(process.env.PORT || 3333);

// Em produção o check-in só é aceito a até 1 km da sede cadastrada.
// Desligado por padrão no ambiente local (emulador e navegador não estão na fazenda).
export const GEOFENCE_ATIVO = process.env.GEOFENCE_ATIVO === "true";
export const RAIO_CHECKIN_KM = 1;
