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
