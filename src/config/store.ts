import { chmod, copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_SCHEMA_VERSION, configSchema, defaultConfig, type Config } from './schema.ts';

export interface ConfigStore {
  load(): Promise<Config>;
  save(config: Config): Promise<void>;
}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

// schemaVersion n → n+1. Empty until the first change to the file format.
const MIGRATIONS: Record<number, Migration> = {};

/**
 * config.json in the data volume. Written atomically (temp file + rename) and
 * readable by the owner only: it holds device tokens and source credentials.
 */
export class FileConfigStore implements ConfigStore {
  private readonly dir: string;
  private readonly path: string;

  constructor(dir: string) {
    this.dir = dir;
    this.path = join(dir, 'config.json');
  }

  async load(): Promise<Config> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        const fresh = defaultConfig();
        await this.save(fresh);
        return fresh;
      }
      throw error;
    }
    let raw = JSON.parse(text) as Record<string, unknown>;
    const from = typeof raw['schemaVersion'] === 'number' ? raw['schemaVersion'] : 0;
    if (from > CONFIG_SCHEMA_VERSION) {
      throw new Error(`config.json has schemaVersion ${from}, this version only knows ${CONFIG_SCHEMA_VERSION}; restore config.json.bak-${CONFIG_SCHEMA_VERSION} or update`);
    }
    if (from < CONFIG_SCHEMA_VERSION) {
      await copyFile(this.path, `${this.path}.bak-${from}`);
      for (let v = from; v < CONFIG_SCHEMA_VERSION; v++) {
        const migrate = MIGRATIONS[v];
        if (!migrate) throw new Error(`no migration from config schemaVersion ${v}`);
        raw = migrate(raw);
      }
    }
    const config = configSchema.parse(raw);
    if (from < CONFIG_SCHEMA_VERSION) await this.save(config);
    return config;
  }

  async save(config: Config): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.path}.tmp`;
    await writeFile(tmp, `${JSON.stringify(configSchema.parse(config), null, 2)}\n`, { mode: 0o600 });
    await chmod(tmp, 0o600);
    await rename(tmp, this.path);
  }
}

export class MemoryConfigStore implements ConfigStore {
  private config: Config;

  constructor(config: Config = defaultConfig({})) {
    this.config = config;
  }

  async load(): Promise<Config> {
    return structuredClone(this.config);
  }

  async save(config: Config): Promise<void> {
    this.config = structuredClone(configSchema.parse(config));
  }
}
