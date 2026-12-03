// Seeded RNG — Mulberry32 for deterministic randomness
export class RNG {
  private state: number;

  constructor(seed: number) {
    this.state = seed;
  }

  next(): number {
    this.state |= 0;
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Integer in [min, max]
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  // Float in [min, max)
  float(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }

  // Pick random element from array
  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }

  // Shuffle array in place (Fisher-Yates)
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // Chance 0-1
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  // 获取当前内部状态（用于序列化/恢复）
  getState(): number {
    return this.state;
  }

  // 设置内部状态（用于从存档恢复）
  setState(newState: number): void {
    this.state = newState >>> 0;
  }
}

export function generateSeed(): number {
  return Math.floor(Math.random() * 2147483647);
}

/**
 * 把玩家输入的种子字符串稳定地映射成数值种子（FNV-1a 32 位）。
 * 用途：原版「Set Seed」——同一字符串 + 同一角色/飞升 = 同一张地图与同一串随机结果。
 * 纯字符串种子没有平台差异，比直接 parseInt 更接近原版（原版种子是字母数字混排）。
 */
export function seedFromLabel(label: string): number {
  const text = label.trim().toUpperCase();
  const numeric = /^\d{1,10}$/.test(text) ? Number(text) : -1;
  if (numeric >= 0 && numeric < 2147483647) return numeric;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // 落到 1..2147483646，与 generateSeed 的值域保持一致
  return (hash % 2147483646) + 1;
}
