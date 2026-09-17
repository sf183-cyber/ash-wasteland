import { useGame } from '../store';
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

  return (
    <div className="w-screen h-screen flex flex-col items-center justify-center" style={{ background: 'radial-gradient(ellipse at center, #2a4e2a 0%, #1a2e1a 100%)' }}>
      <div className={`${isMobile ? 'text-5xl mb-3' : 'text-8xl mb-6'}`}>🏆</div>
      <h1 className={`${isMobile ? 'text-3xl' : 'text-5xl'} font-bold text-yellow-400 mb-3`} style={{ textShadow: '0 2px 8px black' }}>
        胜利！
      </h1>
      <p className="text-white mb-1 text-sm">你征服了杀戮尖塔！</p>
      <p className="text-gray-400 mb-1 text-sm">完成 Act {act}</p>
      <p className={`${isMobile ? 'text-lg' : 'text-2xl'} text-yellow-300 mb-5`}>最终分数: {score}</p>
      <div className="flex gap-3 items-center">
        <button
          className="px-6 py-2 bg-yellow-700 hover:bg-yellow-600 text-white rounded font-bold"
          onClick={goToCharacterSelect}
        >
          返回主菜单
        </button>
        {seedLabel && (
          <button
            className="sts-retry-seed px-4 py-2 bg-black/40 hover:bg-black/60 text-gray-200 rounded border border-gray-600 text-sm"
            onClick={() => startGame(character, ascension, seedLabel)}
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

  return (
    <div className="w-screen h-screen flex flex-col items-center justify-center" style={{ background: 'radial-gradient(ellipse at center, #4e2a2a 0%, #2e1a1a 100%)' }}>
      <div className={`${isMobile ? 'text-5xl mb-3' : 'text-8xl mb-6'}`}>💀</div>
      <h1 className={`${isMobile ? 'text-3xl' : 'text-5xl'} font-bold text-red-500 mb-3`} style={{ textShadow: '0 2px 8px black' }}>
        你倒下了
      </h1>
      <p className="text-white mb-1 text-sm">Act {act} · 楼层 {floor}</p>
      <p className={`${isMobile ? 'text-lg' : 'text-2xl'} text-gray-300 mb-5`}>分数: {score}</p>
      <div className="flex gap-3 items-center">
        <button
          className="px-6 py-2 bg-red-800 hover:bg-red-700 text-white rounded font-bold"
          onClick={goToCharacterSelect}
        >
          再来一次
        </button>
        {seedLabel && (
          <button
            className="sts-retry-seed px-4 py-2 bg-black/40 hover:bg-black/60 text-gray-200 rounded border border-gray-600 text-sm"
            onClick={() => startGame(character, ascension, seedLabel)}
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
    <div className="w-screen h-screen flex flex-col items-center justify-center" style={{ background: 'radial-gradient(ellipse at center, #4e3a2a 0%, #2e1a1a 100%)' }}>
      <div className={`${isMobile ? 'text-5xl mb-3' : 'text-8xl mb-6'}`}>👑</div>
      <h1 className={`${isMobile ? 'text-3xl' : 'text-5xl'} font-bold text-orange-400 mb-3`} style={{ textShadow: '0 2px 8px black' }}>
        Act {act} 通关
      </h1>
      <p className="text-white mb-1 text-sm">你击败了 Boss！</p>
      <p className={`${isMobile ? 'text-lg' : 'text-2xl'} text-gray-300 mb-5`}>当前分数: {score}</p>
      <button
        className="px-6 py-2 bg-orange-700 hover:bg-orange-600 text-white rounded font-bold"
        onClick={nextAct}
      >
        进入 Act {act + 1}
      </button>
    </div>
  );
}
