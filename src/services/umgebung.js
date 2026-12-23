import { appDb } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { deployerService, envOf } from './deployer.js';
import { dockerService } from './docker.js';

/** Environment of a server app. Values go in, but are never shown again. */

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const environment = {
  names: (app) => Object.keys(envOf(app)).sort(),

  async change(app, { set = {}, remove = [] } = {}) {
    if (!set || typeof set !== 'object' || Array.isArray(set)) throw new HttpError(400, '"set" ist ein Objekt wie {"API_KEY": "wert"}.');
    const drop = Array.isArray(remove) ? remove : [remove];
    if (!drop.every((name) => typeof name === 'string')) throw new HttpError(400, '"remove" ist eine Liste von Namen wie ["ALT"].');
    const values = Object.entries(set);
    if (!values.length && !drop.length) throw new HttpError(400, 'Gib set oder remove an.');
    if (app.type !== 'docker') throw new HttpError(400, 'Das ist eine Webseite ohne Server, sie hat keine Umgebungsvariablen. Werte gehören dort direkt in die Dateien, aber nie geheime.');
    for (const [name, value] of values) {
      if (!NAME.test(name)) throw new HttpError(400, `„${name.slice(0, 60)}“ geht nicht als Name. Nimm Buchstaben, Zahlen und _.`);
      if (name === 'PORT') throw new HttpError(400, 'PORT vergibt SnapHost selbst. Die App muss process.env.PORT benutzen.');
      if (!['string', 'number', 'boolean'].includes(typeof value)) throw new HttpError(400, `Der Wert von ${name} muss Text sein. Zum Löschen nimm remove.`);
      if (String(value).length > 32768 || String(value).includes('\0')) throw new HttpError(400, `Der Wert von ${name} ist zu lang oder ungültig.`);
      if (drop.includes(name)) throw new HttpError(400, `${name} steht in set und in remove.`);
    }

    return withAppLock(app.id, async () => {
      const current = appDb.getAppById(app.id);
      if (!current || current.deleted_at) throw new HttpError(404, 'Diese App gibt es nicht mehr.');
      const env = envOf(current);
      const unknown = drop.filter((name) => !(name in env));
      if (unknown.length) throw new HttpError(404, `Nichts geändert. Diese Variable gibt es nicht: ${unknown.join(', ').slice(0, 200)}. get_app zeigt alle Namen unter env.`);
      for (const name of drop) delete env[name];
      for (const [name, value] of values) env[name] = String(value);
      appDb.updateApp(app.id, { env_vars: env });

      // A container keeps the values it was made with, so it has to be made anew
      if (current.status === 'expired') return { names: Object.keys(env).sort(), effect: 'Die App ist abgelaufen, die Werte gelten, sobald sie wieder läuft.' };
      if (current.status === 'stopped') {
        if (current.container_id) await dockerService.stopAndRemove(current.container_id);
        appDb.updateApp(app.id, { container_id: null });
        return { names: Object.keys(env).sort(), effect: 'Die App ist angehalten, die Werte gelten ab dem nächsten Start.' };
      }
      try {
        await deployerService._rebuild(current);
      } catch (err) {
        throw new HttpError(502, `Die Werte sind gespeichert, aber die App startet damit nicht: ${err.message}\nget_logs zeigt den Grund.`);
      }
      return { names: Object.keys(env).sort(), effect: 'Die App ist neu gestartet, die Werte gelten jetzt.' };
    });
  }
};
