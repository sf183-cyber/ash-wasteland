// ============================================================
// 音效合成引擎 - 使用 Web Audio API 实时合成
// 零下载、零网络请求，适合带宽受限的云端部署
// ============================================================

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let enabled = true;

// 从 localStorage 读取偏好
try {
  const saved = localStorage.getItem('sts_sfx');
  if (saved !== null) enabled = saved === '1';
} catch {}

// 延迟初始化 AudioContext（浏览器要求用户交互后才能播放）
function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.35; // 主音量
      masterGain.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  // 浏览器策略：首次交互前 context 处于 suspended
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

export function setSfxEnabled(v: boolean) {
  enabled = v;
  try { localStorage.setItem('sts_sfx', v ? '1' : '0'); } catch {}
}

export function isSfxEnabled() {
  return enabled;
}

// ---- 基础合成工具 ----

interface ToneOpts {
  freq: number;
  duration: number;
  type?: OscillatorType;
  volume?: number;
  attack?: number;
  release?: number;
  detune?: number;
  startOffset?: number;
}

function tone({ freq, duration, type = 'sine', volume = 0.3, attack = 0.005, release = 0.05, detune = 0, startOffset = 0 }: ToneOpts) {
  const c = getCtx();
  if (!c || !masterGain) return;
  const t0 = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(volume, t0 + attack);
  g.gain.setValueAtTime(volume, t0 + duration - release);
  g.gain.linearRampToValueAtTime(0, t0 + duration);
  osc.connect(g).connect(masterGain);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

// 频率扫描（用于滑音、爆炸等）
function sweep({ fromFreq, toFreq, duration, type = 'sawtooth', volume = 0.3, startOffset = 0 }: {
  fromFreq: number; toFreq: number; duration: number; type?: OscillatorType; volume?: number; startOffset?: number;
}) {
  const c = getCtx();
  if (!c || !masterGain) return;
  const t0 = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(fromFreq, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, toFreq), t0 + duration);
  g.gain.setValueAtTime(volume, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
  osc.connect(g).connect(masterGain);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

// 噪声（用于刀光、爆炸等）
function noise({ duration, volume = 0.3, filterFreq = 1000, filterQ = 1, type = 'lowpass', startOffset = 0 }: {
  duration: number; volume?: number; filterFreq?: number; filterQ?: number; type?: BiquadFilterType; startOffset?: number;
}) {
  const c = getCtx();
  if (!c || !masterGain) return;
  const t0 = c.currentTime + startOffset;
  const bufferSize = Math.floor(c.sampleRate * duration);
  const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = filterFreq;
  filter.Q.value = filterQ;
  const g = c.createGain();
  g.gain.setValueAtTime(volume, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
  src.connect(filter).connect(g).connect(masterGain);
  src.start(t0);
  src.stop(t0 + duration + 0.02);
}

// ============================================================
// 游戏音效（每个导出函数对应一个事件）
// ============================================================

export const SFX = {
  // ---- 战斗：出牌与攻击 ----
  // 攻击牌：刀光挥砍（噪声 + 高频扫描）
  attack() {
    if (!enabled) return;
    noise({ duration: 0.18, volume: 0.25, filterFreq: 3500, filterQ: 1.5, type: 'bandpass' });
    sweep({ fromFreq: 2000, toFreq: 600, duration: 0.12, type: 'triangle', volume: 0.15 });
  },
  // 暴击/重击：低频冲击 + 噪声
  heavyAttack() {
    if (!enabled) return;
    tone({ freq: 80, duration: 0.25, type: 'square', volume: 0.4, attack: 0.001, release: 0.15 });
    noise({ duration: 0.2, volume: 0.3, filterFreq: 800, filterQ: 2 });
  },
  spellImpact(form: 'fireball' | 'beam' | 'orb' | 'shard' | 'lightning') {
    if (!enabled) return;
    if (form === 'fireball') {
      sweep({ fromFreq: 430, toFreq: 72, duration: .23, type: 'triangle', volume: .26 });
      noise({ duration: .21, volume: .19, filterFreq: 700 });
    } else if (form === 'lightning') {
      noise({ duration: .11, volume: .21, filterFreq: 3600, filterQ: 2, type: 'bandpass' });
      sweep({ fromFreq: 1580, toFreq: 470, duration: .15, type: 'sawtooth', volume: .12 });
    } else {
      const bright = form === 'beam' || form === 'shard';
      sweep({ fromFreq: bright ? 1760 : 720, toFreq: bright ? 720 : 190, duration: .18, type: 'triangle', volume: .19 });
      tone({ freq: bright ? 1320 : 410, duration: .16, type: 'sine', volume: .1, startOffset: .026 });
    }
  },
  // 防御牌：金属格挡（高频金属音）
  block() {
    if (!enabled) return;
    tone({ freq: 1200, duration: 0.15, type: 'triangle', volume: 0.2 });
    tone({ freq: 1800, duration: 0.12, type: 'sine', volume: 0.15, startOffset: 0.02 });
    noise({ duration: 0.08, volume: 0.12, filterFreq: 4000, filterQ: 3, type: 'bandpass' });
  },
  // 出牌（通用）：短促纸张声
  playCard() {
    if (!enabled) return;
    noise({ duration: 0.06, volume: 0.15, filterFreq: 2500, filterQ: 2, type: 'bandpass' });
  },
  // 抽牌：轻微翻牌声
  drawCard() {
    if (!enabled) return;
    noise({ duration: 0.05, volume: 0.1, filterFreq: 2000, filterQ: 2, type: 'bandpass' });
  },

  // ---- 伤害与死亡 ----
  // 敌人受击
  enemyHit() {
    if (!enabled) return;
    tone({ freq: 200, duration: 0.1, type: 'sawtooth', volume: 0.2, release: 0.08 });
    noise({ duration: 0.06, volume: 0.15, filterFreq: 1200, filterQ: 1 });
  },
  // 敌人死亡：低沉爆破 + 下降扫频
  enemyDeath() {
    if (!enabled) return;
    sweep({ fromFreq: 400, toFreq: 60, duration: 0.4, type: 'sawtooth', volume: 0.3 });
    noise({ duration: 0.3, volume: 0.2, filterFreq: 500, filterQ: 1 });
  },
  // 玩家受击
  playerHit() {
    if (!enabled) return;
    tone({ freq: 150, duration: 0.2, type: 'square', volume: 0.3, release: 0.12 });
    noise({ duration: 0.12, volume: 0.15, filterFreq: 600, filterQ: 1 });
  },

  // ---- 能量球（缺陷机器人）----
  orbLightning() {
    if (!enabled) return;
    // 电击：高频噪声 + 快速扫频
    noise({ duration: 0.15, volume: 0.2, filterFreq: 5000, filterQ: 3, type: 'bandpass' });
    sweep({ fromFreq: 3000, toFreq: 800, duration: 0.1, type: 'square', volume: 0.1 });
  },
  orbFrost() {
    if (!enabled) return;
    tone({ freq: 1500, duration: 0.2, type: 'sine', volume: 0.15 });
    tone({ freq: 2000, duration: 0.15, type: 'sine', volume: 0.1, startOffset: 0.05 });
  },
  orbDark() {
    if (!enabled) return;
    sweep({ fromFreq: 300, toFreq: 80, duration: 0.3, type: 'sawtooth', volume: 0.2 });
  },
  orbPlasma() {
    if (!enabled) return;
    tone({ freq: 800, duration: 0.15, type: 'sine', volume: 0.15 });
    tone({ freq: 1200, duration: 0.12, type: 'sine', volume: 0.12, startOffset: 0.03 });
  },

  // ---- 姿态（观者）----
  stanceCalm() {
    if (!enabled) return;
    tone({ freq: 523, duration: 0.3, type: 'sine', volume: 0.15 });
    tone({ freq: 659, duration: 0.3, type: 'sine', volume: 0.1, startOffset: 0.05 });
  },
  stanceWrath() {
    if (!enabled) return;
    tone({ freq: 220, duration: 0.2, type: 'sawtooth', volume: 0.25 });
    noise({ duration: 0.15, volume: 0.15, filterFreq: 1500, filterQ: 1 });
  },
  stanceDivinity() {
    if (!enabled) return;
    tone({ freq: 523, duration: 0.4, type: 'sine', volume: 0.2 });
    tone({ freq: 659, duration: 0.4, type: 'sine', volume: 0.15, startOffset: 0.06 });
    tone({ freq: 784, duration: 0.4, type: 'sine', volume: 0.15, startOffset: 0.12 });
  },

  // ---- 回合 ----
  // 玩家回合开始：清脆钟声
  turnStartPlayer() {
    if (!enabled) return;
    tone({ freq: 880, duration: 0.2, type: 'sine', volume: 0.18 });
    tone({ freq: 1108, duration: 0.25, type: 'sine', volume: 0.12, startOffset: 0.03 });
  },
  // 敌人回合开始：低沉警示
  turnStartEnemy() {
    if (!enabled) return;
    tone({ freq: 196, duration: 0.3, type: 'sawtooth', volume: 0.2, release: 0.2 });
    tone({ freq: 165, duration: 0.35, type: 'sawtooth', volume: 0.15, startOffset: 0.05 });
  },

  // ---- 奖励与金币 ----
  // 获得金币：清脆的硬币声
  coin() {
    if (!enabled) return;
    tone({ freq: 1318, duration: 0.08, type: 'triangle', volume: 0.2 });
    tone({ freq: 1760, duration: 0.12, type: 'triangle', volume: 0.18, startOffset: 0.04 });
  },
  // 获得遗物：神秘和弦
  relic() {
    if (!enabled) return;
    tone({ freq: 523, duration: 0.25, type: 'sine', volume: 0.18 });
    tone({ freq: 659, duration: 0.25, type: 'sine', volume: 0.15, startOffset: 0.06 });
    tone({ freq: 784, duration: 0.3, type: 'sine', volume: 0.15, startOffset: 0.12 });
  },
  // 获得药水：玻璃瓶音
  potion() {
    if (!enabled) return;
    tone({ freq: 1000, duration: 0.1, type: 'triangle', volume: 0.15 });
    tone({ freq: 1300, duration: 0.08, type: 'triangle', volume: 0.1, startOffset: 0.03 });
  },

  // ---- 治疗 ----
  heal() {
    if (!enabled) return;
    // 上升柔和音
    sweep({ fromFreq: 440, toFreq: 880, duration: 0.4, type: 'sine', volume: 0.18 });
    tone({ freq: 660, duration: 0.3, type: 'sine', volume: 0.12, startOffset: 0.1 });
  },

  // ---- UI 交互 ----
  // 按钮点击：短促
  click() {
    if (!enabled) return;
    tone({ freq: 800, duration: 0.04, type: 'square', volume: 0.12 });
  },
  // 确认/选中：双音上升
  confirm() {
    if (!enabled) return;
    tone({ freq: 660, duration: 0.06, type: 'square', volume: 0.12 });
    tone({ freq: 880, duration: 0.08, type: 'square', volume: 0.12, startOffset: 0.05 });
  },
  // 取消/返回：双音下降
  cancel() {
    if (!enabled) return;
    tone({ freq: 440, duration: 0.06, type: 'square', volume: 0.1 });
    tone({ freq: 330, duration: 0.08, type: 'square', volume: 0.1, startOffset: 0.05 });
  },
  // 地图节点选择
  mapNode() {
    if (!enabled) return;
    tone({ freq: 523, duration: 0.08, type: 'triangle', volume: 0.15 });
    tone({ freq: 784, duration: 0.1, type: 'triangle', volume: 0.12, startOffset: 0.03 });
  },
  // 升级卡牌：金光闪烁
  upgrade() {
    if (!enabled) return;
    sweep({ fromFreq: 660, toFreq: 1320, duration: 0.3, type: 'triangle', volume: 0.18 });
    tone({ freq: 1760, duration: 0.15, type: 'sine', volume: 0.12, startOffset: 0.15 });
  },
  // 购买：金币掉落 + 确认
  purchase() {
    if (!enabled) return;
    tone({ freq: 1318, duration: 0.08, type: 'triangle', volume: 0.18 });
    tone({ freq: 1760, duration: 0.1, type: 'triangle', volume: 0.15, startOffset: 0.05 });
    tone({ freq: 2349, duration: 0.12, type: 'sine', volume: 0.1, startOffset: 0.1 });
  },

  // ---- 结局 ----
  // 胜利：欢快和弦上升
  victory() {
    if (!enabled) return;
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => tone({ freq: f, duration: 0.5, type: 'triangle', volume: 0.2, startOffset: i * 0.12 }));
  },
  // 失败：低沉下降
  defeat() {
    if (!enabled) return;
    const notes = [330, 277, 220, 165];
    notes.forEach((f, i) => tone({ freq: f, duration: 0.5, type: 'sawtooth', volume: 0.2, startOffset: i * 0.15 }));
  },

  // ---- 其他 ----
  // 篝火休息：温暖的环境音
  rest() {
    if (!enabled) return;
    tone({ freq: 392, duration: 0.6, type: 'sine', volume: 0.15 });
    tone({ freq: 523, duration: 0.6, type: 'sine', volume: 0.1, startOffset: 0.1 });
  },
  // 事件触发：神秘音
  event() {
    if (!enabled) return;
    tone({ freq: 440, duration: 0.2, type: 'sine', volume: 0.15 });
    tone({ freq: 523, duration: 0.2, type: 'sine', volume: 0.12, startOffset: 0.08 });
    tone({ freq: 659, duration: 0.3, type: 'sine', volume: 0.1, startOffset: 0.16 });
  },
  // 进入 Boss：警示音
  bossAlert() {
    if (!enabled) return;
    tone({ freq: 110, duration: 0.5, type: 'sawtooth', volume: 0.3, release: 0.3 });
    tone({ freq: 165, duration: 0.5, type: 'sawtooth', volume: 0.2, startOffset: 0.1 });
  },
};
