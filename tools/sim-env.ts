// 无头验证环境垫片：给 Node 补一个最小 localStorage。
// 必须在 import '../src/store' 之前导入 —— 否则 store 里的存档读写会走 try/catch
// 静默降级，存档相关的断言会变成永真的空操作（vacuous test）。
//
// 只在验证器里用，不进 src。

class MemoryStorage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(String(key), String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
}

const g = globalThis as unknown as { localStorage?: Storage };

if (!g.localStorage) {
  g.localStorage = new MemoryStorage() as unknown as Storage;
}

export {};
