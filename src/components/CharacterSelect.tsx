import { useState } from 'react';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { CHARACTERS, getExpeditionDeck, getRunResources } from '../data/characters';
import { CHARACTER_BUILDS } from '../data/builds';
import type { RunMode } from '../types';
import { TrophyIcon } from './Icons';
import { ASCENSION_DESCRIPTIONS, MAX_ASCENSION } from '../engine/ascension';
import { CompendiumScene } from './CompendiumScene';
import { PixelCharacter } from './PixelCharacter';

export function CharacterSelect() {
  const startGame = useGame(s => s.startGame);
  const continueRun = useGame(s => s.continueRun);
  const discardSavedRun = useGame(s => s.discardSavedRun);
  const savedRun = useGame(s => s.savedRunSummary);
  const meta = useGame(s => s.meta);
  const isMobile = useIsMobile();

  // 每个角色当前选中的飞升等级（点击卡片即按该等级开局）
  const [ascSel, setAscSel] = useState<Record<string, number>>({});
  // 自定义种子（空 = 随机）
  const [seedInput, setSeedInput] = useState('');
  const [runMode, setRunMode] = useState<RunMode>('standard');
  // 资料页（统计 / 卡牌图鉴）
  const [showCompendium, setShowCompendium] = useState(false);
  // 已解锁的飞升上限：通关一次解锁下一级（见 store.nextAct）
  const unlockedAsc = (id: string) =>
    Math.min(MAX_ASCENSION, (meta.ascension as Record<string, number> | undefined)?.[id] ?? 0);
  const ascOf = (id: string) => ascSel[id] ?? 0;

  const savedChar = savedRun ? CHARACTERS.find(c => c.id === savedRun.character) : null;

  if (showCompendium) return <CompendiumScene onClose={() => setShowCompendium(false)} />;

  return (
    <div className="ash-roster sts-character-select fixed inset-0 flex flex-col items-center justify-center overflow-auto">
      {/* Title */}
      <div className={`text-center ${isMobile ? 'mb-3' : 'mb-6'}`}>
        <h1
          className={`${isMobile ? 'text-2xl' : 'text-4xl'} font-bold text-ember tracking-widest`}
          style={{ fontFamily: 'var(--font-serif)', textShadow: '0 0 20px rgba(232, 98, 44, 0.4)' }}
        >
          灰烬荒原
        </h1>
        <div className="divider-diamond mt-3">
          <span className="text-gold text-xs tracking-wider">— 血誓者之途 —</span>
        </div>
      </div>

      {/* 继续上次跑局：刷新 / 误关页面后可以回到原来的进度 */}
      {savedRun && (
        <div
          className={`sts-resume-run panel ${isMobile ? 'mb-3 px-3 py-2' : 'mb-6 px-5 py-3'} flex items-center gap-3 border border-ember/40`}
        >
          <div className={`${isMobile ? 'text-[11px]' : 'text-sm'} text-parchment`}>
            <span className="text-gold">未完成的跑局</span>
            <span className="mx-2 text-iron">|</span>
            {savedChar?.name ?? savedRun.character}
            <span className="mx-2 text-iron">|</span>
            第 {savedRun.act} 幕 · 第 {savedRun.floor} 层
            <span className="mx-2 text-iron">|</span>
            ❤ {savedRun.hp}/{savedRun.maxHp}
          </div>
          <button
            className="sts-resume-btn px-3 py-1 rounded border border-ember/60 text-ember hover:bg-ember/20 transition-colors text-xs"
            onClick={() => continueRun()}
          >
            继续
          </button>
          <button
            className="sts-discard-run-btn px-3 py-1 rounded border border-iron/60 text-parchment-dark hover:bg-iron/30 transition-colors text-xs"
            onClick={() => discardSavedRun()}
          >
            放弃
          </button>
        </div>
      )}

      {/* 种子（原版 Set Seed）：留空则随机；填了就是同一张地图、同一串随机结果 */}
      <div className={`sts-seed-row flex items-center gap-2 ${isMobile ? 'mb-3' : 'mb-5'}`}>
        <label className="text-xs text-parchment-dark">种子</label>
        <input
          className={`sts-seed-input bg-black/40 border border-iron/60 rounded px-2 py-1 ${isMobile ? 'text-[11px] w-28' : 'text-xs w-40'} text-parchment tracking-wider focus:border-ember/70 outline-none`}
          placeholder="留空则随机"
          value={seedInput}
          maxLength={20}
          onChange={e => setSeedInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        />
        {seedInput && (
          <button
            className="sts-seed-clear text-[10px] text-parchment-dark hover:text-ember transition-colors"
            onClick={() => setSeedInput('')}
          >
            清除
          </button>
        )}
      </div>

      <div className="ash-run-mode" role="group" aria-label="远征难度">
        <div>
          <button className="ash-ui-button" aria-pressed={runMode === 'standard'} onClick={() => setRunMode('standard')}>标准</button>
          <button className="ash-ui-button" aria-pressed={runMode === 'relaxed'} onClick={() => setRunMode('relaxed')}>轻松</button>
        </div>
        <small>{runMode === 'standard' ? '每回合 3 能量 · 抽 5 张' : '每回合 4 能量 · 抽 6 张 · 战后额外回血'}</small>
      </div>

      <div className={`sts-char-select-grid ${isMobile ? 'mb-3' : 'mb-8'}`}>
        {CHARACTERS.map(char => (
          <div
            key={char.id}
            data-character={char.id}
            className={`sts-char-card panel ${isMobile ? 'p-3' : 'p-6'} ${isMobile ? 'w-44' : 'w-64'} cursor-pointer hover:border-ember/50 transition-all duration-200 hover:-translate-y-1 group`}
            onClick={() => startGame(char.id, ascOf(char.id), seedInput, runMode, true)}
          >
            <div className="ash-roster-portrait" aria-hidden="true">
              <PixelCharacter type={char.id} size={isMobile ? 62 : 134} />
            </div>

            <h2
              className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold text-parchment text-center`}
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              <button
                type="button"
                className="ash-character-name"
                onClick={event => {
                  event.stopPropagation();
                  startGame(char.id, ascOf(char.id), seedInput, runMode, true);
                }}
              >
                {char.name}
              </button>
            </h2>
            <div className="text-xs text-gold text-center mb-3">{CHARACTER_BUILDS[char.id].map(build => build.name).join(' · ')}</div>

            <div className={`${isMobile ? 'text-[10px]' : 'text-xs'} text-parchment-dark mb-3 text-center leading-relaxed`}>
              {char.description}
            </div>

            <div className={`flex justify-between ${isMobile ? 'text-[10px]' : 'text-xs'} text-parchment-dark border-t border-iron/50 pt-2`}>
              <span>❤ {getRunResources(char, runMode).maxHp}</span>
              <span>💰 {char.startGold}</span>
              <span>🎴 {getExpeditionDeck(char).length}张</span>
            </div>

            {/* 飞升等级选择（解锁后才显示；点卡片即按当前选中的等级开局） */}
            {unlockedAsc(char.id) > 0 && (
              <div
                className="mt-2 pt-2 border-t border-iron/50"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <button
                    className="sts-asc-dec px-2 py-0.5 text-parchment-dark hover:text-ember disabled:opacity-30 transition-colors"
                    disabled={ascOf(char.id) <= 0}
                    onClick={() => setAscSel(s => ({ ...s, [char.id]: Math.max(0, ascOf(char.id) - 1) }))}
                  >
                    ◀
                  </button>
                  <span className={`text-xs font-bold ${ascOf(char.id) > 0 ? 'text-ember' : 'text-parchment-dark'}`}>
                    飞升 {ascOf(char.id)} / {unlockedAsc(char.id)}
                  </span>
                  <button
                    className="sts-asc-inc px-2 py-0.5 text-parchment-dark hover:text-ember disabled:opacity-30 transition-colors"
                    disabled={ascOf(char.id) >= unlockedAsc(char.id)}
                    onClick={() => setAscSel(s => ({ ...s, [char.id]: Math.min(unlockedAsc(char.id), ascOf(char.id) + 1) }))}
                  >
                    ▶
                  </button>
                </div>
                {ascOf(char.id) > 0 && (
                  <div className={`${isMobile ? 'text-[9px]' : 'text-[10px]'} text-ember/80 text-center mt-1 leading-tight`}>
                    {ASCENSION_DESCRIPTIONS.find(d => d.level === ascOf(char.id))?.text ?? ''}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Meta progress */}
      <div className={`${isMobile ? 'text-[10px]' : 'text-xs'} text-parchment-dark text-center flex items-center gap-4 flex-wrap justify-center px-4`}>
        <span className="flex items-center gap-1">
          <TrophyIcon size={12} color="#c9a45c" /> 胜利: {meta.totalWins}
        </span>
        <span>死亡: {meta.totalDeaths}</span>
        <span>最高层: {meta.highestFloor}</span>
        <span>最佳: {meta.bestScore}</span>
        <span>最高飞升: {Math.max(0, ...Object.values(meta.ascension ?? {}))}</span>
      </div>
      <div className={`${isMobile ? 'text-[9px]' : 'text-[10px]'} text-iron text-center mt-2 px-4`}>
        用任一角色击败第三幕 Boss 即可解锁该角色的下一级飞升（A1–A20）
      </div>
      <button
        className="sts-compendium-btn mt-3 px-4 py-1.5 rounded border border-iron/60 text-parchment-dark hover:text-ember hover:border-ember/60 text-xs transition-colors"
        onClick={() => setShowCompendium(true)}
      >
        统计 / 卡牌图鉴
      </button>
    </div>
  );
}
