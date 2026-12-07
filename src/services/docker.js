import fs from 'fs';
import path from 'path';
import Docker from 'dockerode';
import tar from 'tar-fs';
import { config } from '../config.js';

// Name of the auto-generated Dockerfile inside the build context (never left behind in content/)
const GENERATED_DOCKERFILE = '.snaphost.Dockerfile';

// Older SnapHost versions wrote their generated Dockerfile as content/Dockerfile.
// Those must be regenerated, otherwise changed settings never take effect.
function isLegacyGeneratedDockerfile(text) {
  return /^FROM node:22-alpine\r?\nWORKDIR \/app\r?\nCOPY \. \.\r?\nRUN mkdir -p \/app\/data/.test(text);
}

// Single-line shell fragment for RUN (newlines would start new Dockerfile instructions)
function oneLine(cmd) {
  return String(cmd).replace(/\r?\n/g, ' ').trim();
}

export function generateDockerfile(appDir, port, options = {}) {
  const buildLine = options.build ? `RUN ${oneLine(options.build)}\n` : '';
  // JSON exec form: quotes and special characters in the start command are escaped correctly
  const shellCmd = (cmd) => `CMD ${JSON.stringify(['sh', '-c', oneLine(cmd)])}`;

  if (fs.existsSync(path.join(appDir, 'package.json'))) {
    const startLine = options.start ? shellCmd(options.start) : 'CMD ["npm", "start"]';
    return `# Erzeugt von SnapHost
FROM node:22-alpine
WORKDIR /app
COPY . .
RUN mkdir -p /app/data && if [ -f package-lock.json ]; then npm ci; else npm install; fi
${buildLine}ENV PORT=${port}
ENV NODE_ENV=production
EXPOSE ${port}
${startLine}
`;
  }

  if (fs.existsSync(path.join(appDir, 'server.js')) || fs.existsSync(path.join(appDir, 'app.js'))) {
    const startFile = fs.existsSync(path.join(appDir, 'server.js')) ? 'server.js' : 'app.js';
    const startLine = options.start ? shellCmd(options.start) : `CMD ["node", "${startFile}"]`;
    return `# Erzeugt von SnapHost
FROM node:22-alpine
WORKDIR /app
COPY . .
RUN mkdir -p /app/data
${buildLine}ENV PORT=${port}
ENV NODE_ENV=production
EXPOSE ${port}
${startLine}
`;
  }

  throw new Error('Kein Dockerfile oder package.json/server.js für interaktive App gefunden.');
}

class DockerService {
  constructor() {
    this.isAvailable = false;
    try {
      this.docker = new Docker({ socketPath: config.dockerSocket });
      this.checkConnection();
    } catch (err) {
      console.warn('[Docker] Docker-Initialisierung fehlgeschlagen:', err.message);
    }
  }

  async checkConnection() {
    try {
      await this.docker.ping();
      this.isAvailable = true;
      console.log(`[Docker] Erfolgreich verbunden mit Docker Daemon (${config.dockerSocket})`);
      await this.ensureNetwork();
    } catch (err) {
      this.isAvailable = false;
      console.warn(`[Docker] Docker Daemon nicht erreichbar (${config.dockerSocket}). Statische Seiten funktionieren trotzdem. Für interaktive Apps bitte Docker starten.`);
    }
  }

  async ensureNetwork() {
    if (!this.isAvailable) return;
    try {
      const networks = await this.docker.listNetworks();
      const exists = networks.some(n => n.Name === config.dockerNetwork);
      if (!exists) {
        await this.docker.createNetwork({
          Name: config.dockerNetwork,
          Driver: 'bridge'
        });
        console.log(`[Docker] Netzwerk '${config.dockerNetwork}' erfolgreich erstellt.`);
      }
    } catch (err) {
      console.error(`[Docker] Fehler beim Erstellen des Netzwerks '${config.dockerNetwork}':`, err.message);
    }
  }

  /**
   * Build image from app directory and run container.
   * `port` is the port INSIDE the container (container_port); the returned
   * `internalPort` is the dynamic host port on 127.0.0.1 used by the proxy.
   */
  async buildAndRun(appId, appDir, port = 3000, options = {}) {
    if (!this.isAvailable) {
      throw new Error('Docker ist auf diesem Host nicht verfügbar oder nicht gestartet.');
    }

    port = parseInt(port, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) port = 3000;

    const containerName = `snaphost-app-${appId}`;
    const imageName = `snaphost-img-${appId}:latest`;

    // 1. Use the app's own Dockerfile, or generate one. Generated Dockerfiles live in
    //    GENERATED_DOCKERFILE and are rebuilt every time, so changed start/build
    //    commands or ports take effect on rebuild.
    const userDockerfile = path.join(appDir, 'Dockerfile');
    if (fs.existsSync(userDockerfile) && isLegacyGeneratedDockerfile(fs.readFileSync(userDockerfile, 'utf-8'))) {
      fs.rmSync(userDockerfile, { force: true });
    }

    let dockerfileName = 'Dockerfile';
    if (!fs.existsSync(userDockerfile)) {
      fs.writeFileSync(path.join(appDir, GENERATED_DOCKERFILE), generateDockerfile(appDir, port, options), 'utf-8');
      dockerfileName = GENERATED_DOCKERFILE;
      console.log(`[Docker] Dockerfile für App ${appId} automatisch erzeugt.`);
    }

    // 2. Build Docker Image
    console.log(`[Docker] Starte Build für ${imageName}...`);
    const tarStream = tar.pack(appDir);
    const buildStream = await this.docker.buildImage(tarStream, {
      t: imageName,
      dockerfile: dockerfileName
    });

    // Wait for build to finish while capturing logs
    const buildLogs = [];
    await new Promise((resolve, reject) => {
      this.docker.modem.followProgress(
        buildStream,
        (err, res) => {
          try {
            fs.writeFileSync(path.join(path.dirname(appDir), 'build.log'), buildLogs.join(''), 'utf-8');
          } catch (_) {}
          if (dockerfileName === GENERATED_DOCKERFILE) {
            fs.rmSync(path.join(appDir, GENERATED_DOCKERFILE), { force: true });
          }
          if (err) {
            const tail = buildLogs.slice(-12).join('');
            return reject(new Error(`Docker Build fehlgeschlagen:\n${tail || err.message}`));
          }
          resolve(res);
        },
        (progress) => {
          if (progress.stream) {
            buildLogs.push(progress.stream);
            process.stdout.write(`[Docker Build ${appId}] ${progress.stream}`);
          }
          if (progress.error) {
            buildLogs.push(`ERROR: ${progress.error}\n`);
            console.error(`[Docker Build Error ${appId}]`, progress.error);
          }
        }
      );
    });

    // 3. Remove old container if one exists with this name
    try {
      const oldContainer = this.docker.getContainer(containerName);
      await oldContainer.stop().catch(() => {});
      await oldContainer.remove().catch(() => {});
    } catch (_) {}

    // Ensure persistent data directory exists for this app
    const appDataDir = path.join(config.appsDir, appId, 'data');
    if (!fs.existsSync(appDataDir)) {
      fs.mkdirSync(appDataDir, { recursive: true });
    }

    // Prepare container environment with persistent storage paths
    const customEnv = options.env && typeof options.env === 'object'
      ? Object.entries(options.env).map(([k, v]) => `${k}=${v}`)
      : [];

    const storageEnv = [
      'DATA_DIR=/app/data',
      'DATABASE_PATH=/app/data/app.db',
      'DATABASE_URL=file:/app/data/app.db',
      'SQLITE_DB=/app/data/app.db'
    ];

    const envVars = [`PORT=${port}`, 'NODE_ENV=production', ...storageEnv, ...customEnv];

    // 4. Create and start the container
    console.log(`[Docker] Starte Container ${containerName} mit persistentem /data-Volume...`);
    const container = await this.docker.createContainer({
      Image: imageName,
      name: containerName,
      Env: envVars,
      ExposedPorts: {
        [`${port}/tcp`]: {}
      },
      HostConfig: {
        Binds: [
          `${appDataDir}:/app/data`,
          `${appDataDir}:/data`
        ],
        PortBindings: {
          [`${port}/tcp`]: [{ HostIp: '127.0.0.1', HostPort: '' }]
        },
        NetworkMode: config.dockerNetwork,
        Memory: config.dockerMemoryLimit,
        NanoCpus: Math.round(config.dockerCpuLimit * 1e9),
        PidsLimit: config.dockerPidsLimit,
        SecurityOpt: ['no-new-privileges'],
        RestartPolicy: {
          Name: 'on-failure',
          MaximumRetryCount: 3
        }
      }
    });

    await container.start();
    console.log(`[Docker] Container ${containerName} läuft erfolgreich.`);

    // Inspect container to resolve the dynamic host port or bridge IP
    let internalHost = '127.0.0.1';
    let internalPort = port;

    try {
      const inspect = await container.inspect();
      const portBindings = inspect.NetworkSettings?.Ports?.[`${port}/tcp`];
      if (portBindings && portBindings.length > 0 && portBindings[0].HostPort) {
        internalHost = '127.0.0.1';
        internalPort = parseInt(portBindings[0].HostPort, 10);
      } else {
        const net = inspect.NetworkSettings?.Networks?.[config.dockerNetwork] || Object.values(inspect.NetworkSettings?.Networks || {})[0];
        if (net && net.IPAddress) {
          internalHost = net.IPAddress;
          internalPort = port;
        }
      }
    } catch (inspectErr) {
      console.warn(`[Docker] Inspect nach Start fehlgeschlagen:`, inspectErr.message);
    }

    console.log(`[Docker] Routing für ${containerName}: http://${internalHost}:${internalPort}`);

    return {
      containerId: container.id,
      containerName,
      internalHost,
      internalPort,
      containerPort: port
    };
  }

  /**
   * Resolve live host & port for a running container
   */
  async getContainerEndpoint(containerIdOrName, fallbackPort = 3000) {
    if (!this.isAvailable || !containerIdOrName) return null;
    try {
      const container = this.docker.getContainer(containerIdOrName);
      const inspect = await container.inspect();
      if (!inspect.State.Running) return null;

      // 1. Check for bound host port on 127.0.0.1 (the app's own container port first)
      const ports = inspect.NetworkSettings?.Ports || {};
      const own = ports[`${fallbackPort}/tcp`];
      if (own && own.length > 0 && own[0].HostPort) {
        return { host: own[0].HostIp && own[0].HostIp !== '0.0.0.0' ? own[0].HostIp : '127.0.0.1', port: parseInt(own[0].HostPort, 10) };
      }
      for (const [portSpec, bindings] of Object.entries(ports)) {
        if (bindings && bindings.length > 0 && bindings[0].HostPort) {
          return {
            host: bindings[0].HostIp || '127.0.0.1',
            port: parseInt(bindings[0].HostPort, 10)
          };
        }
      }

      // 2. Check for container bridge IP
      const networks = inspect.NetworkSettings?.Networks || {};
      const net = networks[config.dockerNetwork] || Object.values(networks)[0];
      if (net && net.IPAddress) {
        return {
          host: net.IPAddress,
          port: fallbackPort
        };
      }

      return null;
    } catch (err) {
      return null;
    }
  }

  /**
   * Stop and remove container
   */
  async stopAndRemove(containerIdOrName) {
    if (!this.isAvailable || !containerIdOrName) return;
    try {
      const container = this.docker.getContainer(containerIdOrName);
      await container.stop({ t: 5 }).catch(() => {});
      await container.remove({ v: true, force: true }).catch(() => {});
      console.log(`[Docker] Container ${containerIdOrName} erfolgreich gestoppt und entfernt.`);
    } catch (err) {
      console.warn(`[Docker] Hinweis beim Entfernen von ${containerIdOrName}:`, err.message);
    }
  }

  /**
   * Stop container without removing
   */
  async stop(containerIdOrName) {
    if (!this.isAvailable || !containerIdOrName) return;
    try {
      const container = this.docker.getContainer(containerIdOrName);
      await container.stop({ t: 5 }).catch(() => {});
      console.log(`[Docker] Container ${containerIdOrName} gestoppt.`);
    } catch (err) {
      console.warn(`[Docker] Fehler beim Stoppen von ${containerIdOrName}:`, err.message);
    }
  }

  /**
   * Restart container
   */
  async restart(containerIdOrName) {
    if (!this.isAvailable || !containerIdOrName) return;
    const container = this.docker.getContainer(containerIdOrName);
    await container.restart({ t: 5 });
  }

  /**
   * Get recent logs from container
   */
  async getLogs(containerIdOrName, tail = 150) {
    if (!this.isAvailable || !containerIdOrName) {
      return 'Docker ist nicht verfügbar oder Container existiert nicht.';
    }
    try {
      const container = this.docker.getContainer(containerIdOrName);
      const logBuffer = await container.logs({
        stdout: true,
        stderr: true,
        tail,
        timestamps: true
      });
      // Strip docker stream header bytes (8 bytes header per frame)
      const cleanLogs = logBuffer.toString('utf-8').replace(/[\x00-\x09\x0B-\x1F\x7F-\x9F]/g, '');
      return cleanLogs || '(Keine Logs vorhanden)';
    } catch (err) {
      return `Fehler beim Abrufen der Logs: ${err.message}`;
    }
  }

  /**
   * Get container status
   */
  async getStatus(containerIdOrName) {
    if (!this.isAvailable || !containerIdOrName) return 'stopped';
    try {
      const container = this.docker.getContainer(containerIdOrName);
      const inspect = await container.inspect();
      if (inspect.State.Running) return 'running';
      if (inspect.State.Restarting) return 'restarting';
      return 'stopped';
    } catch (err) {
      return 'stopped';
    }
  }
}

export const dockerService = new DockerService();
