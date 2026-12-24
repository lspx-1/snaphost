// ZIP entpacken. Große laufen in einem eigenen Thread, sonst stünden solange alle Seiten still.
import AdmZip from 'adm-zip';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { isMainThread, parentPort, Worker, workerData } from 'worker_threads';

const GROSS_BYTES = 20 * 1024 * 1024;

export async function entpacke(zip, ziel) {
  if (fs.statSync(zip).size < GROSS_BYTES) return new AdmZip(zip).extractAllTo(ziel, true);
  await new Promise((ok, nein) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { entpacke: { zip, ziel } } });
    w.once('message', ({ fehler }) => (fehler ? nein(new Error(fehler)) : ok()));
    w.once('error', nein);
    w.once('exit', () => nein(new Error('Das Entpacken wurde abgebrochen.'))); // nach einer Nachricht ohne Wirkung
  });
}

if (!isMainThread && workerData?.entpacke) {
  let fehler;
  try { new AdmZip(workerData.entpacke.zip).extractAllTo(workerData.entpacke.ziel, true); } catch (err) { fehler = err.message || String(err); }
  parentPort.postMessage({ fehler });
}
