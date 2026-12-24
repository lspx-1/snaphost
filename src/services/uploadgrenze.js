// Größte erlaubte Datei beim Hochladen: in den Einstellungen gewählt, sonst MAX_UPLOAD_SIZE_MB.
import { config } from '../config.js';
import { appDb } from '../db.js';
import { HttpError } from '../utils/errors.js';

const MB = 1024 * 1024;
const KLEINSTE_MB = 10;
const GROESSTE_MB = 2000; // Node liest keine Datei ab 2 GiB am Stück, das braucht aber das Entpacken

export function uploadGrenze() {
  const gewaehlt = Number(appDb.getSetting('max_upload_mb'));
  return (gewaehlt || Math.min(GROESSTE_MB, config.maxUploadSizeMb)) * MB;
}

export function setzeUploadGrenze(mb) {
  if (!Number.isInteger(mb) || mb < KLEINSTE_MB || mb > GROESSTE_MB) {
    throw new HttpError(400, `"uploadMb" muss eine ganze Zahl von ${KLEINSTE_MB} bis ${GROESSTE_MB} sein.`);
  }
  appDb.setSetting('max_upload_mb', String(mb));
  return uploadGrenze();
}

export const zuGross = () => `Die Datei ist zu groß (höchstens ${Math.round(uploadGrenze() / MB)} MB). Die Grenze steht in den Einstellungen unter Server.`;
