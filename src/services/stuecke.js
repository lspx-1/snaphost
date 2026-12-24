/**
 * Hochladen in Stücken. Vor SnapHost sitzt oft Cloudflare, das Anfragen über 100 MB ablehnt.
 * Größere Dateien kommen deshalb in mehreren Anfragen und werden hier zusammengesetzt:
 *   beginne({ name, size }) → haengeAn(id, offset, strom) … → nimm(id) beim Deploy
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { config } from '../config.js';
import { HttpError } from '../utils/errors.js';
import { STUECK_BYTES } from '../utils/stuecke.js';
import { freierPlatz } from './sicherung.js';
import { uploadGrenze, zuGross } from './uploadgrenze.js';

const LIEGT_MS = 2 * 60 * 60 * 1000;
const tempDir = path.join(config.dataDir, 'temp');
const offen = new Map();

// Reste von vor dem Neustart: Ihre Kennungen kennt niemand mehr
for (const name of fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : []) {
  if (name.startsWith('stueck-')) fs.rmSync(path.join(tempDir, name), { force: true });
}

const hole = (id) => {
  const u = offen.get(id);
  if (!u) throw new HttpError(404, 'Dieser Upload ist abgelaufen oder unbekannt. Bitte neu hochladen.');
  return u;
};

export function verwirf(id) {
  const u = offen.get(id);
  if (!u) return;
  offen.delete(id);
  fs.rm(u.path, { force: true }, () => {});
}

setInterval(() => {
  for (const [id, u] of offen) if (!u.busy && Date.now() - u.touched > LIEGT_MS) verwirf(id);
}, 10 * 60 * 1000).unref();

export async function beginne({ name, size }) {
  if (!Number.isSafeInteger(size) || size < 1) throw new HttpError(400, '"size" muss die Größe der Datei in Bytes sein.');
  if (size > uploadGrenze()) throw new HttpError(413, zuGross());
  // Neben der Datei selbst braucht es Platz für den entpackten Inhalt
  const fehlt = [...offen.values()].reduce((s, u) => s + u.size - u.received, 0);
  if ((await freierPlatz(config.dataDir)).frei - fehlt - 2 * size < config.backupKeepFreeBytes) throw new HttpError(507, 'Auf dem Server ist zu wenig Platz frei.');
  const id = crypto.randomBytes(16).toString('hex');
  const datei = path.join(tempDir, `stueck-${id}`);
  await fs.promises.mkdir(tempDir, { recursive: true });
  await fs.promises.writeFile(datei, '');
  offen.set(id, { path: datei, name: String(name || 'projekt.zip').slice(0, 300), size, received: 0, touched: Date.now(), busy: false });
  return { id, chunkBytes: STUECK_BYTES };
}

export const stand = (id) => { const { received, size } = hole(id); return { received, size }; };

/** Ein abgebrochenes Stück zählt nicht: `received` rückt erst weiter, wenn alles auf der Platte ist. */
export async function haengeAn(id, offset, strom) {
  const u = hole(id);
  if (u.busy) throw new HttpError(409, 'Ein anderes Stück wird gerade noch geschrieben.');
  if (offset !== u.received) throw new HttpError(409, `Als Nächstes fehlt das Stück ab Byte ${u.received}.`);
  const platz = Math.min(STUECK_BYTES, u.size - u.received);
  let bytes = 0;
  const zaehler = new Transform({
    transform(teil, _, fertig) {
      bytes += teil.length;
      fertig(bytes > platz ? new HttpError(413, 'Das Stück ist größer als erlaubt.') : null, teil);
    }
  });
  u.busy = true;
  try {
    await pipeline(strom, zaehler, fs.createWriteStream(u.path, { flags: 'r+', start: offset }));
    u.received += bytes;
  } finally {
    u.busy = false;
    u.touched = Date.now();
  }
  return { received: u.received, size: u.size };
}

/** Fertige Datei übernehmen. Wer sie nimmt, löscht sie auch. */
export function nimm(id) {
  const u = hole(id);
  if (u.busy || u.received !== u.size) throw new HttpError(409, `Der Upload ist noch nicht vollständig (${u.received} von ${u.size} Bytes).`);
  offen.delete(id);
  return { path: u.path, originalname: u.name, size: u.size };
}
