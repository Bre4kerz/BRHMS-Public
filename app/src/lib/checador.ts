// Captura de GPS/foto para el checador, llamada desde Inicio.tsx antes de
// marcar entrada/salida. Cada pieza es independiente y nunca bloquea el
// registro: si el navegador niega el permiso o no tiene cámara/ubicación,
// esa parte queda vacía y el resto sigue (decisión del usuario).
import { uploadFotoChecador } from "./storage";
import type { ChecadorCaptura } from "./data";

async function capturarUbicacion(): Promise<{ lat: number; lng: number } | null> {
  try {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000 }));
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

// A diferencia de geolocation.getCurrentPosition, getUserMedia no tiene un
// "timeout" propio: si el usuario deja el permiso de cámara sin responder,
// la promesa se queda pendiente para siempre. Se le pone un límite aquí
// para que nunca bloquee el check-in/check-out (decisión del usuario).
function conLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promesa,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

// Si el navegador va a mostrar la pregunta de permiso (primera vez), 5 s no
// alcanzan para que la persona la lea y le dé "Permitir": el registro se iba
// sin foto. Con la pregunta en pantalla se espera hasta 30 s.
async function limiteCamara(): Promise<number> {
  try {
    const estado = await navigator.permissions.query({ name: "camera" as PermissionName });
    return estado.state === "prompt" ? 30000 : 5000;
  } catch {
    return 30000; // navegador sin Permissions API para cámara: no sabemos, se espera de más
  }
}

async function capturarFoto(): Promise<Blob | null> {
  const limite = await limiteCamara();
  const streamPromise = navigator.mediaDevices.getUserMedia({ video: true });
  let usado = false;
  try {
    const stream = await conLimite(streamPromise, limite);
    usado = true;
    const video = document.createElement("video");
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => setTimeout(r, 300)); // deja que el feed estabilice
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 320;
    canvas.height = video.videoHeight || 240;
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    stream.getTracks().forEach((t) => t.stop());
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  } catch {
    // Si el timeout de conLimite ganó la carrera antes de que el navegador
    // resolviera el permiso (p. ej. la primera vez que el usuario lo
    // concede, el prompt nativo tarda más), el stream real puede llegar
    // después de este catch. Sin esto, nada vuelve a referenciarlo para
    // apagarlo y la cámara se queda prendida para siempre.
    if (!usado) streamPromise.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
    return null;
  }
}

export async function capturarChecador(employeeId: string): Promise<ChecadorCaptura> {
  const captura: ChecadorCaptura = {};
  const ubicacion = await capturarUbicacion();
  if (ubicacion) {
    captura.lat = ubicacion.lat;
    captura.lng = ubicacion.lng;
  }
  const foto = await capturarFoto();
  if (foto) {
    try {
      captura.fotoPath = await uploadFotoChecador(employeeId, foto);
    } catch {
      // subida fallida: se omite, el check-in/check-out sigue sin foto.
    }
  }
  return captura;
}
