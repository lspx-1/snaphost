import fs from 'fs';
import os from 'os';
import { config } from '../config.js';
import { appDb } from '../db.js';
import { gesundheit } from './gesundheit.js';
import { alleSicherungen, freierPlatz } from './sicherung.js';
import { getVersion } from './updater.js';
import { uploadGrenze } from './uploadgrenze.js';
import { liveStatuses } from './view.js';

const BALD_TAGE = 7;
const GROESSTE = 8;

/** Linux nennt den wirklich noch verfügbaren Speicher, os.freemem() zählt je nach Node den Zwischenspeicher als belegt. */
async function speicher() {
  const gesamt = os.totalmem();
  try {
    const text = await fs.promises.readFile('/proc/meminfo', 'utf8');
    const kb = (name) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(text)?.[1]) * 1024;
    if (kb('MemAvailable') && kb('MemTotal')) return { totalBytes: kb('MemTotal'), freeBytes: kb('MemAvailable') };
  } catch { /* nicht Linux */ }
  return { totalBytes: gesamt, freeBytes: os.freemem() };
}

export async function serverStatus() {
  const apps = appDb.listApps();
  const statusOf = await liveStatuses();
  const docker = gesundheit.docker();
  const kurz = (a) => ({ id: a.id, subdomain: a.subdomain, title: a.title });
  const states = { online: 0, stopped: 0, broken: 0, building: 0, expired: 0 };
  const broken = [];
  const stopped = [];
  for (const a of apps) {
    const problem = gesundheit.problem(a);
    if (a.status === 'error' || problem) {
      states.broken++;
      broken.push({ ...kurz(a), kind: problem?.kind || 'build', reason: problem?.reason || String(a.status_message || 'Beim Bauen oder Starten ist etwas schiefgegangen.').slice(0, 300), since: problem?.since });
    } else if (a.status === 'expired') states.expired++;
    else if (a.status === 'building') states.building++;
    else if (a.status === 'stopped' || statusOf(a) === 'stopped') { states.stopped++; stopped.push(kurz(a)); }
    else states.online++;
  }
  const bald = new Date(Date.now() + BALD_TAGE * 86400000).toISOString();
  const [platz, memory, sicherungen] = await Promise.all([freierPlatz(config.dataDir), speicher(), alleSicherungen()]);
  const version = getVersion();
  return {
    disk: { totalBytes: platz.gesamt, freeBytes: platz.frei },
    memory,
    upload: { maxBytes: uploadGrenze() },
    docker: { ok: docker.ok, message: docker.grund || undefined },
    apps: { total: apps.length, ...states, trash: appDb.countTrash() },
    broken,
    stopped,
    checkedAt: gesundheit.zuletztGeprueft(),
    biggest: [...apps, ...appDb.listTrash()].filter((a) => a.size_bytes > 0).sort((a, b) => b.size_bytes - a.size_bytes).slice(0, GROESSTE)
      .map((a) => ({ ...kurz(a), subdomain: a.original_subdomain || a.subdomain, sizeBytes: a.size_bytes, trash: a.deleted_at ? true : undefined })),
    expiringSoon: apps.filter((a) => a.status !== 'expired' && a.expires_at && a.expires_at <= bald).sort((a, b) => (a.expires_at < b.expires_at ? -1 : 1)).map((a) => ({ ...kurz(a), expiresAt: a.expires_at })),
    backups: { count: sicherungen.length, bytes: sicherungen.reduce((s, x) => s + x.sizeBytes, 0), maxBytes: config.backupTotalBytes },
    version: { sha: version.sha, startedAt: version.startedAt, node: process.version }
  };
}
