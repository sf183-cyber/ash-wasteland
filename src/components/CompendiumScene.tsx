// 资料页：跑局统计 + 卡牌图鉴
// 入口在角色选择页；纯只读，不改任何游戏状态。
import { useMemo, useState } from 'react';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { ALL_CARDS } from '../data/cards';
import { RELICS } from '../data/relics';
import { EVENTS } from '../data/events';
import { ENEMIES } from '../data/enemies';
import { POTIONS } from '../data/potions';
import { CHARACTERS } from '../data/characters';
import { MAX_ASCENSION } from '../engine/ascension';
import type { CardDef, CharacterId } from '../types';

const TYPE_LABELS: Record<string, string> = {
  attack: '攻击',
  skill: '技能',
  power: '能力',
  status: '状态',
  curse: '诅咒',
};

const RARITY_LABELS: Record<string, string> = {
  basic: '基础',
  common: '普通',
  uncommon: '罕见',
  rare: '稀有',
  special: '特殊',
};

const RARITY_COLORS: Record<string, string> = {
  basic: '#8a8580',
  common: '#a0a8b0',
  uncommon: '#4a9dd4',
  rare: '#d4c04a',
  special: '#9a6ad4',
};

const CHAR_LABELS: Record<string, string> = {
  ironclad: '铁甲战士',
  silent: '静默猎手',
  defect: '缺陷机器人',
  watcher: '观者',
  colorless: '无色',
  status: '状态',
  curse: '诅咒',
  special: '特殊',
};

type CharFilter = CharacterId | 'colorless' | 'all';

export function CompendiumScene({ onClose }: { onClose: () => void }) {
  const isMobile = useIsMobile();
  const [tab, setTab] = useState<'stats' | 'cards'>('stats');

  useKeyboardShortcuts(true, { onEscape: onClose, captureEscape: true });

  return (
    <div className="fixed inset-0 z-50 overflow-auto" style={{ background: 'linear-gradient(180deg, #12100d 0%, #1a1512 60%, #0d0b09 100%)' }}>
      <div className="sticky top-0 z-10 bg-black/70 backdrop-blur border-b border-iron/40">
        <div className={`mx-auto ${isMobile ? 'px-2' : 'px-4'} py-2 flex items-center gap-3`} style={{ maxWidth: 1100 }}>
          <h2 className="text-lg font-bold text-gold" style={{ fontFamily: 'var(--font-serif)' }}>资料</h2>
          <button
            className={`sts-compendium-tab-stats px-3 py-1 rounded text-xs transition-colors ${tab === 'stats' ? 'bg-ember/25 text-ember border border-ember/50' : 'text-parchment-dark hover:text-parchment border border-transparent'}`}
            onClick={() => setTab('stats')}
          >
            统计
          </button>
          <button
            className={`sts-compendium-tab-cards px-3 py-1 rounded text-xs transition-colors ${tab === 'cards' ? 'bg-ember/25 text-ember border border-ember/50' : 'text-parchment-dark hover:text-parchment border border-transparent'}`}
            onClick={() => setTab('cards')}
          >
            卡牌图鉴
          </button>
          <div className="flex-1" />
          <button
            className="sts-compendium-close px-3 py-1 rounded border border-iron/60 text-parchment-dark hover:text-ember hover:border-ember/60 text-xs transition-colors"
            onClick={onClose}
          >
            返回 ✕
          </button>
        </div>
      </div>

      <div className={`mx-auto ${isMobile ? 'px-2 py-3' : 'px-4 py-5'}`} style={{ maxWidth: 1100 }}>
        {tab === 'stats' ? <StatsPanel /> : <CardCompendium isMobile={isMobile} />}
      </div>
    </div>
  );
}

function StatRow({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-iron/30 py-1.5">
      <span className="text-xs text-parchment-dark">{label}{hint && <span className="ml-2 text-iron text-[10px]">{hint}</span>}</span>
      <span className="text-sm text-parchment font-bold">{value}</span>
    </div>
  );
}

function StatsPanel() {
  const meta = useGame(s => s.meta);

  const runs = meta.totalWins + meta.totalDeaths;
  const winRate = runs > 0 ? Math.round((meta.totalWins / runs) * 100) : 0;
  const content = useMemo(() => ({
    cards: ALL_CARDS.length,
    relics: RELICS.length,
    events: EVENTS.length,
    enemies: ENEMIES.length,
    potions: POTIONS.length,
  }), []);

  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
      <div className="panel p-4">
        <h3 className="text-sm font-bold text-gold mb-2">跑局记录</h3>
        <StatRow label="总局数" value={runs} />
        <StatRow label="胜利" value={meta.totalWins} />
        <StatRow label="死亡" value={meta.totalDeaths} />
        <StatRow label="胜率" value={`${winRate}%`} />
        <StatRow label="最深到达层数" value={meta.highestFloor} />
        <StatRow label="最佳分数" value={meta.bestScore} />
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-bold text-gold mb-2">飞升进度</h3>
        {CHARACTERS.map(c => {
          const unlock = Math.min(MAX_ASCENSION, meta.ascension?.[c.id] ?? 0);
          const cleared = meta.ascension?.[c.id] ? (meta.ascension[c.id] ?? 0) : 0;
          return (
            <div key={c.id} className="flex items-center gap-2 py-1.5 border-b border-iron/30">
              <span className="text-xs text-parchment w-24">{CHAR_LABELS[c.id] ?? c.id}</span>
              <div className="flex-1 h-2 rounded bg-black/50 overflow-hidden">
                <div
                  className="h-full rounded"
                  style={{ width: `${(unlock / MAX_ASCENSION) * 100}%`, background: c.color }}
                />
              </div>
              <span className="text-[11px] text-parchment-dark w-20 text-right">
                已解锁 A{unlock}
              </span>
              <span className="text-[11px] text-gold w-16 text-right">最高 A{cleared}</span>
            </div>
          );
        })}
        <div className="text-[10px] text-iron mt-2">用任一角色击败第三幕 Boss 即解锁下一级飞升。</div>
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-bold text-gold mb-2">内容规模</h3>
        <StatRow label="卡牌" value={content.cards} />
        <StatRow label="遗物" value={content.relics} />
        <StatRow label="事件" value={content.events} />
        <StatRow label="敌人" value={content.enemies} />
        <StatRow label="药水" value={content.potions} />
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-bold text-gold mb-2">已解锁角色</h3>
        <div className="flex flex-wrap gap-2">
          {CHARACTERS.map(c => {
            const unlocked = meta.unlockedCharacters.includes(c.id);
            return (
              <span
                key={c.id}
                className="px-2 py-1 rounded border text-xs"
                style={{
                  borderColor: unlocked ? c.color : '#3a3630',
                  color: unlocked ? c.color : '#6a6560',
                  background: unlocked ? `${c.color}18` : 'transparent',
                }}
              >
                {unlocked ? c.name : '未解锁'}
              </span>
            );
          })}
        </div>
        <div className="text-[10px] text-iron mt-3">
          分数计入规则：每个战斗节点 +elite/boss 加成，通关额外加分；最佳分数在胜利时刷新。
        </div>
      </div>
    </div>
  );
}

function CardCompendium({ isMobile }: { isMobile: boolean }) {
  const [char, setChar] = useState<CharFilter>('all');
  const [type, setType] = useState<string>('all');
  const [rarity, setRarity] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [showUpgraded, setShowUpgraded] = useState(true);

  const cards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_CARDS.filter(c => {
      if (char !== 'all' && c.character !== char) return false;
      if (type !== 'all' && c.type !== type) return false;
      if (rarity !== 'all' && c.rarity !== rarity) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.id.includes(q)) return false;
      return true;
    }).sort((a, b) => {
      if (a.character !== b.character) return String(a.character).localeCompare(String(b.character));
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return a.cost - b.cost || a.name.localeCompare(b.name, 'zh');
    });
  }, [char, type, rarity, query]);

  const chip = (active: boolean) =>
    `px-2 py-0.5 rounded text-[11px] border transition-colors ${
      active
        ? 'border-ember/60 bg-ember/20 text-ember'
        : 'border-iron/50 text-parchment-dark hover:text-parchment'
    }`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select
          className="sts-filter-char bg-black/40 border border-iron/60 rounded px-2 py-1 text-xs text-parchment"
          value={char}
          onChange={e => setChar(e.target.value as CharFilter)}
        >
          <option value="all">全部角色</option>
          <option value="ironclad">铁甲战士</option>
          <option value="silent">静默猎手</option>
          <option value="defect">缺陷机器人</option>
          <option value="watcher">观者</option>
          <option value="colorless">无色</option>
          <option value="status">状态</option>
          <option value="curse">诅咒</option>
        </select>

        <div className="flex gap-1">
          <button className={`sts-filter-type-all ${chip(type === 'all')}`} onClick={() => setType('all')}>全类型</button>
          {Object.entries(TYPE_LABELS).map(([k, v]) => (
            <button key={k} className={`sts-filter-type-${k} ${chip(type === k)}`} onClick={() => setType(k)}>{v}</button>
          ))}
        </div>

        <div className="flex gap-1">
          <button className={`sts-filter-rarity-all ${chip(rarity === 'all')}`} onClick={() => setRarity('all')}>全稀有度</button>
          {Object.entries(RARITY_LABELS).map(([k, v]) => (
            <button key={k} className={`sts-filter-rarity-${k} ${chip(rarity === k)}`} onClick={() => setRarity(k)}>{v}</button>
          ))}
        </div>

        <input
          className="bg-black/40 border border-iron/60 rounded px-2 py-1 text-xs text-parchment w-36"
          placeholder="搜索卡名"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <button className={`sts-filter-upgraded ${chip(showUpgraded)}`} onClick={() => setShowUpgraded(v => !v)}>
          {showUpgraded ? '显示升级效果' : '仅基础效果'}
        </button>
        <span className="text-[11px] text-iron ml-auto">共 {cards.length} 张</span>
      </div>

      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${isMobile ? 132 : 176}px, 1fr))` }}
      >
        {cards.map(c => (
          <CardTile key={c.id} card={c} showUpgraded={showUpgraded} />
        ))}
      </div>
      {cards.length === 0 && (
        <div className="text-xs text-parchment-dark py-8 text-center">没有符合条件的卡牌。</div>
      )}
    </div>
  );
}

function CardTile({ card, showUpgraded }: { card: CardDef; showUpgraded: boolean }) {
  const color = RARITY_COLORS[card.rarity] ?? '#a0a8b0';
  const upCost = card.costOverrideOnUpgrade;
  const upDesc = card.upgradedDescription;
  const upKeywords = card.upgradedKeywords;
  const hasUpgrade = upDesc !== undefined || upCost !== undefined || card.upgradedEffects
    || upKeywords !== undefined || card.infiniteUpgrades;

  const kw = [
    ...(card.keywords ? Object.keys(card.keywords) : []),
    ...(upKeywords ? Object.keys(upKeywords).filter(k => !(card.keywords as Record<string, unknown> | undefined)?.[k]) : []),
  ];

  return (
    <div className="rounded-md border bg-black/30 p-2 flex flex-col" style={{ borderColor: color }}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-bold px-1.5 rounded bg-blue-700/70 text-white">
          {card.cost === -1 ? 'X' : card.cost}
          {showUpgraded && upCost !== undefined && (
            <span className="text-yellow-300"> → {upCost === -1 ? 'X' : upCost}</span>
          )}
        </span>
        <span className="text-[9px]" style={{ color }}>{RARITY_LABELS[card.rarity] ?? card.rarity}</span>
      </div>
      <div className="text-xs font-bold text-parchment mb-0.5">{card.name}</div>
      <div className="text-[9px] text-parchment-dark mb-1">
        {TYPE_LABELS[card.type] ?? card.type} · {CHAR_LABELS[card.character] ?? card.character}
      </div>
      <div className="text-[10px] text-parchment-dark leading-snug flex-1 whitespace-pre-wrap">
        {card.description}
      </div>
      {showUpgraded && hasUpgrade && upDesc && (
        <div className="text-[10px] text-yellow-300/90 leading-snug mt-1 pt-1 border-t border-iron/40 whitespace-pre-wrap">
          {card.name}+：{upDesc}
        </div>
      )}
      {showUpgraded && hasUpgrade && !upDesc && (
        <div className="text-[10px] text-yellow-300/90 leading-snug mt-1 pt-1 border-t border-iron/40">
          {card.name}+：{upCost !== undefined ? `费用 ${upCost === -1 ? 'X' : upCost}` : '数值提升'}
          {card.infiniteUpgrades ? '（可无限升级）' : ''}
        </div>
      )}
      {kw.length > 0 && (
        <div className="text-[9px] text-iron mt-1">{kw.join(' · ')}</div>
      )}
    </div>
  );
}
