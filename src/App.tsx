import { useEffect, useRef, useState } from 'react';
import { useGame } from './store';
import { ANIM, SHAKE_KEYFRAMES } from './constants/anim';
import { CharacterSelect } from './components/CharacterSelect';
import { DepartureScene } from './components/DepartureScene';
import { MapScene } from './components/MapScene';
import { CombatScene } from './components/CombatScene';
import { CombatStatusProvider } from './components/CombatStatus';
import { RewardScene } from './components/RewardScene';
import { RestScene } from './components/RestScene';
import { ShopScene } from './components/ShopScene';
import { EventScene } from './components/EventScene';
import { VictoryScene, DefeatScene, BossVictoryScene } from './components/EndScenes';
import { RelicPickupOverlay } from './components/RelicPickupOverlay';
import { isSfxEnabled, setSfxEnabled, SFX } from './utils/sfx';
import { useIsMobile } from './hooks/useIsMobile';

function App() {
  const phase = useGame(s => s.phase);
  const shake = useGame(s => s.screenShake);
  const [sfxOn, setSfxOn] = useState(isSfxEnabled());
  const isMobile = useIsMobile();
  const audioAtBottom = isMobile && phase !== 'combat' && phase !== 'map';
  const rootRef = useRef<HTMLDivElement>(null);

  const toggleSfx = () => {
    const next = !sfxOn;
    setSfxOn(next);
    setSfxEnabled(next);
    if (next) SFX.confirm();
  };

  // 屏幕震动：受创时按轻重播一次。
  // 依赖整个 shake 对象：store 每次触发都会换一个新对象（token 自增），
  // 因此「同一个对象」不会重复播；也不给容器加 key（加 key 会重挂载整棵场景树，
  // 把场景内部状态清掉）。
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !shake || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate(SHAKE_KEYFRAMES[shake.heavy ? 'heavy' : 'light'], {
      duration: shake.heavy ? ANIM.screenShakeHeavyMs : ANIM.screenShakeLightMs,
      easing: 'ease-out',
    });
  }, [shake]);

  // 场景切换：淡入（时长统一收口在 constants/anim.ts）
  useEffect(() => {
    rootRef.current?.animate([{ opacity: 0.25 }, { opacity: 1 }], {
      duration: ANIM.sceneEnterMs,
      easing: 'ease-out',
    });
  }, [phase]);

  return (
    <div
      ref={rootRef}
      className={isMobile ? 'w-screen h-screen overflow-auto' : 'w-screen h-screen overflow-hidden'}
      style={{
        // iPhone 刘海/安全区适配
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {/* 音效开关 - 右上角（移动端下移避开 HUD） */}
      <button
        onClick={toggleSfx}
        className="fixed z-50 rounded-full bg-black/60 border border-amber-700/50 text-amber-200 hover:bg-amber-900/40 transition-colors flex items-center justify-center"
        style={{
          top: audioAtBottom ? 'auto' : isMobile ? 4 : 8,
          bottom: audioAtBottom ? 8 : 'auto',
          right: 8,
          width: audioAtBottom ? 44 : 36,
          height: audioAtBottom ? 44 : 36,
          fontSize: 18,
        }}
        title={sfxOn ? '音效：开（点击关闭）' : '音效：关（点击开启）'}
      >
        {sfxOn ? '🔊' : '🔇'}
      </button>

      {phase === 'character_select' && <CharacterSelect />}
      {phase === 'departure' && <DepartureScene />}
      {phase === 'map' && <MapScene />}
      {phase === 'combat' && <CombatStatusProvider><CombatScene /></CombatStatusProvider>}
      {phase === 'reward' && <RewardScene />}
      {phase === 'rest' && <RestScene />}
      {phase === 'shop' && <ShopScene />}
      {phase === 'event' && <EventScene />}
      {phase === 'victory' && <VictoryScene />}
      {phase === 'defeat' && <DefeatScene />}
      {phase === 'boss_victory' && <BossVictoryScene />}

      {/* 遗物拾取时的选牌面板（星盘/空笼/多莉的镜子/星象仪/小房子），与阶段无关 */}
      <RelicPickupOverlay />
    </div>
  );
}

export default App;
