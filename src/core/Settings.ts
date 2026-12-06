export interface SettingsData {
  sound: boolean;
  invertTurn: boolean;
  quality: 'high' | 'low';
  use3dgs: boolean;
  mode: 'turf' | 'target';
}

const KEY = 'chroma-splash.settings.v1';

const DEFAULT: SettingsData = {
  sound: true,
  invertTurn: false,
  quality: 'high',
  use3dgs: false,
  mode: 'turf',
};

export class Settings {
  readonly data: SettingsData;

  constructor() {
    this.data = { ...DEFAULT, ...this.read() };
  }

  private read(): Partial<SettingsData> {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Partial<SettingsData>) : {};
    } catch {
      return {};
    }
  }

  set<K extends keyof SettingsData>(key: K, value: SettingsData[K]): void {
    this.data[key] = value;
    this.save();
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // 忽略存储失败
    }
  }
}
