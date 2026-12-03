import { useGame } from '../store';
import { CrownIcon, SkullIcon, TrophyIcon } from './Icons';
import { useIsMobile } from '../hooks/useIsMobile';

export function VictoryScene() {
  const score = useGame(s => s.score);
  const goToCharacterSelect = useGame(s => s.goToCharacterSelect);
  const act = useGame(s => s.act);
  const isMobile = useIsMobile();
  const seedLabel = useGame(s => s.seedLabel);
  const startGame = useGame(s => s.startGame);
  const character = useGame(s => s.player.character);
  const ascension = useGame(s => s.ascension);
  const mode = useGame(s => s.player.runMode);

  return (
    <div className="ash-room ash-outcome w-screen h-screen flex flex-col items-center justify-center" data-room="outcome">
      <div className="ash-room-symbol" aria-hidden="true"><TrophyIcon size={isMobile ? 42 : 68} /></div>
      <h1 className={`${isMobile ? 'text-3xl' : 'text-5xl'} font-bold text-yellow-400 mb-3`} style={{ textShadow: '0 2px 8px black' }}>
        胜利！
      </h1>
      <p className="text-white mb-1 text-sm">你完成了荒原远征。</p>
      <p className="text-gray-400 mb-1 text-sm">完成第 {act} 幕</p>
      <p className={`${isMobile ? 'text-lg' : 'text-2xl'} text-yellow-300 mb-5`}>最终分数: {score}</p>
      <div className="flex gap-3 items-center">
        <button
          className="ash-ui-button ash-ui-primary"
          onClick={goToCharacterSelect}
        >
          返回主菜单
        </button>
        {seedLabel && (
          <button
            className="sts-retry-seed px-4 py-2 bg-black/40 hover:bg-black/60 text-gray-200 rounded border border-gray-600 text-sm"
            onClick={() => startGame(character, ascension, seedLabel, mode, true)}
          >
            同种子重来（{seedLabel}）
          </button>
        )}
      </div>
    </div>
  );
}

export function DefeatScene() {
  const score = useGame(s => s.score);
  const floor = useGame(s => s.floor);
  const act = useGame(s => s.act);
  const goToCharacterSelect = useGame(s => s.goToCharacterSelect);
  const isMobile = useIsMobile();
  const seedLabel = useGame(s => s.seedLabel);
  const startGame = useGame(s => s.startGame);
  const character = useGame(s => s.player.character);
  const ascension = useGame(s => s.ascension);
  const mode = useGame(s => s.player.runMode);

  return (
    <div className="ash-room ash-outcome w-screen h-screen flex flex-col items-center justify-center" data-room="outcome">
      <div className="ash-room-symbol" aria-hidden="true"><SkullIcon size={isMobile ? 42 : 68} /></div>
      <h1 className={`${isMobile ? 'text-3xl' : 'text-5xl'} font-bold text-red-500 mb-3`} style={{ textShadow: '0 2px 8px black' }}>
        你倒下了
      </h1>
      <p className="text-white mb-1 text-sm">第 {act} 幕 · 第 {floor} 层</p>
      <p className={`${isMobile ? 'text-lg' : 'text-2xl'} text-gray-300 mb-5`}>分数: {score}</p>
      <div className="flex gap-3 items-center">
        <button
          className="ash-ui-button ash-ui-primary"
          onClick={goToCharacterSelect}
        >
          再来一次
        </button>
        {seedLabel && (
          <button
            className="sts-retry-seed px-4 py-2 bg-black/40 hover:bg-black/60 text-gray-200 rounded border border-gray-600 text-sm"
            onClick={() => startGame(character, ascension, seedLabel, mode, true)}
          >
            同种子重来（{seedLabel}）
          </button>
        )}
      </div>
    </div>
  );
}

export function BossVictoryScene() {
  const score = useGame(s => s.score);
  const act = useGame(s => s.act);
  const nextAct = useGame(s => s.nextAct);
  const isMobile = useIsMobile();

  return (
    <div className="ash-room ash-outcome w-screen h-screen flex flex-col items-center justify-center" data-room="outcome">
      <div className="ash-room-symbol" aria-hidden="true"><CrownIcon size={isMobile ? 42 : 68} /></div>
      <h1 className={`${isMobile ? 'text-3xl' : 'text-5xl'} font-bold text-orange-400 mb-3`} style={{ textShadow: '0 2px 8px black' }}>
        第 {act} 幕通关
      </h1>
      <p className="text-white mb-1 text-sm">你击败了 Boss！</p>
      <p className={`${isMobile ? 'text-lg' : 'text-2xl'} text-gray-300 mb-5`}>当前分数: {score}</p>
      <button
        className="ash-ui-button ash-ui-primary"
        onClick={nextAct}
      >
        进入第 {act + 1} 幕
      </button>
    </div>
  );
}
