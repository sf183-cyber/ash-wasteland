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
import { Card } from './Card';
import { CARD_RARITIES, CARD_TYPES } from '../data/cardArt';

const CHAR_LABELS = {
  ironclad: '铁甲战士', silent: '静默猎手', defect: '缺陷机器人', watcher: '观者',
  colorless: '无色', status: '状态', curse: '诅咒', special: '特殊',
};

export function CompendiumScene({ onClose }: { onClose: () => void }) {
  const isMobile = useIsMobile();
  const [tab, setTab] = useState<'stats' | 'cards'>('stats');

  useKeyboardShortcuts(true, { onEscape: onClose, captureEscape: true });

  return (
    <div className="ash-compendium fixed inset-0 z-50 overflow-auto" style={{ background: 'linear-gradient(180deg, #12100d 0%, #1a1512 60%, #0d0b09 100%)' }}>
      <div className="sticky top-0 z-10 bg-black/70 backdrop-blur border-b border-iron/40">
        <div className={`mx-auto ${isMobile ? 'px-2' : 'px-4'} py-2 flex items-center gap-3`} style={{ maxWidth: 1280 }}>
          <h2 className="text-lg font-bold text-gold" style={{ fontFamily: 'var(--font-serif)' }}>荒原档案</h2>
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

      <div className={`mx-auto ${isMobile ? 'px-2 py-3' : 'px-4 py-5'}`} style={{ maxWidth: 1280 }}>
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

const PAGE_SIZE = 36;

function CardCompendium({ isMobile }: { isMobile: boolean }) {
  const [character, setCharacter] = useState('all');
  const [type, setType] = useState('all');
  const [rarity, setRarity] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [page, setPage] = useState(0);
  const [upgraded, setUpgraded] = useState(false);

  const cards = useMemo(() => {
    const search = query.trim().toLowerCase();
    return ALL_CARDS.filter(card => (
      (character === 'all' || card.character === character)
      && (type === 'all' || card.type === type)
      && (rarity === 'all' || card.rarity === rarity)
      && (!search || [card.name, card.id, card.description, card.upgradedDescription].some(value => value?.toLowerCase().includes(search)))
    ));
  }, [character, type, rarity, query]);
  const visible = cards.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected = visible.find(card => card.id === selectedId) ?? visible[0];
  const pageCount = Math.max(1, Math.ceil(cards.length / PAGE_SIZE));
  const canUpgrade = !!(selected?.upgradedEffects || selected?.upgradedDescription || selected?.costOverrideOnUpgrade !== undefined || selected?.upgradedKeywords);
  const filter = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(0);
    setSelectedId('');
  };
  const selectPage = (index: number) => {
    setPage(index);
    setSelectedId('');
  };

  return (
    <section className="ash-catalog" aria-label="卡牌图鉴">
      <div className="ash-catalog-toolbar">
        <label className="ash-catalog-search">
          <span>搜索</span>
          <input placeholder="卡名、编号或效果" value={query} onChange={e => filter(setQuery, e.target.value)} />
        </label>
        <label className="ash-catalog-filter">
          <span>角色</span>
          <select className="sts-filter-char" value={character} onChange={e => filter(setCharacter, e.target.value)}>
            <option value="all">全部角色</option>
            {Object.entries(CHAR_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="ash-catalog-filter">
          <span>类型</span>
          <select className="ash-catalog-type" value={type} onChange={e => filter(setType, e.target.value)}>
            <option value="all">全类型</option>
            {Object.entries(CARD_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="ash-catalog-filter">
          <span>稀有度</span>
          <select className="ash-catalog-rarity" value={rarity} onChange={e => filter(setRarity, e.target.value)}>
            <option value="all">全稀有度</option>
            {Object.entries(CARD_RARITIES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <output aria-live="polite" className="ash-catalog-count">共 {cards.length} 张</output>
      </div>

      {selected ? (
        <div className="ash-catalog-body">
          <div className="ash-catalog-list">
            <div className="ash-catalog-grid">
              {visible.map(card => (
                <button key={card.id} className="ash-pick-card ash-catalog-entry" aria-pressed={selected.id === card.id} onClick={() => {
                  setSelectedId(card.id);
                  setUpgraded(false);
                }}>
                  <Card card={card} small={isMobile} selected={selected.id === card.id} />
                </button>
              ))}
            </div>
            {pageCount > 1 && (
              <nav className="ash-catalog-pages" aria-label="卡牌分页">
                <button className="ash-ui-button" disabled={page === 0} onClick={() => selectPage(page - 1)}>上一页</button>
                <span>{page + 1} / {pageCount}</span>
                <button className="ash-ui-button" disabled={page + 1 >= pageCount} onClick={() => selectPage(page + 1)}>下一页</button>
              </nav>
            )}
          </div>
          <aside className="ash-catalog-detail" aria-label="选中卡牌详情">
            <div className="ash-catalog-detail-inner">
              <Card card={selected} detail upgraded={upgraded && canUpgrade} />
              <p className="ash-catalog-detail-source">{CHAR_LABELS[selected.character]} · {CARD_TYPES[selected.type]} · {CARD_RARITIES[selected.rarity]}</p>
              {canUpgrade && (
                <div className="ash-catalog-upgrade" role="group" aria-label="查看卡牌版本">
                  <button className="ash-ui-button" aria-pressed={!upgraded} onClick={() => setUpgraded(false)}>基础</button>
                  <button className="ash-ui-button sts-filter-upgraded" aria-pressed={upgraded} onClick={() => setUpgraded(true)}>升级</button>
                </div>
              )}
              {upgraded && canUpgrade && <p className="ash-catalog-detail-copy">基础效果 · {selected.description}</p>}
            </div>
          </aside>
        </div>
      ) : <p className="ash-catalog-empty">没有符合条件的卡牌。</p>}
    </section>
  );
}
