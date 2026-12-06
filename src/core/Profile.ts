/** 本地成长存档。无后端、无账号，符合个人开发者可交付范围。 */
export interface ProfileData {
  level: number;
  xp: number;
  totalGames: number;
  wins: number;
  bestCoverage: number;
  totalHits: number;
  tutorialDone: boolean;
}

const KEY = 'chroma-splash.profile.v1';

const DEFAULT: ProfileData = {
  level: 1,
  xp: 0,
  totalGames: 0,
  wins: 0,
  bestCoverage: 0,
  totalHits: 0,
  tutorialDone: false,
};

export interface Reward {
  xpGained: number;
  levelsGained: number;
  newBest: boolean;
}

export class Profile {
  readonly data: ProfileData;

  constructor() {
    this.data = { ...DEFAULT, ...this.read() };
  }

  private read(): Partial<ProfileData> {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Partial<ProfileData>) : {};
    } catch {
      return {};
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // 隐私模式下 localStorage 不可用，静默降级为单局会话。
    }
  }

  get xpForNextLevel(): number {
    return 120 + (this.data.level - 1) * 60;
  }

  recordResult(coverage: number, hits: number, victory: boolean): Reward {
    const xpGained = Math.round(coverage * 100) + hits * 3 + (victory ? 50 : 0);
    const newBest = coverage > this.data.bestCoverage;
    this.data.xp += xpGained;
    this.data.totalGames++;
    this.data.wins += victory ? 1 : 0;
    this.data.totalHits += hits;
    this.data.bestCoverage = Math.max(this.data.bestCoverage, coverage);

    let levelsGained = 0;
    while (this.data.xp >= this.xpForNextLevel) {
      this.data.xp -= this.xpForNextLevel;
      this.data.level++;
      levelsGained++;
    }
    this.save();
    return { xpGained, levelsGained, newBest };
  }

  markTutorialDone(): void {
    this.data.tutorialDone = true;
    this.save();
  }

  reset(): void {
    Object.assign(this.data, DEFAULT);
    this.save();
  }
}
