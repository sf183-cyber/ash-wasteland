import { Card } from './Card';
// 遗物「拾取时」的选牌面板
// 触发源：星盘（转化并升级 3 张）/ 空笼（移除 2 张）/ 多莉的镜子（复制 1 张）/
//         星象仪（升级 5 张）/ 小房子（从 3 张候选里加 1 张）
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';

export function RelicPickupOverlay() {
  const pickup = useGame(s => s.pendingRelicPickup);
  const deck = useGame(s => s.player.deck);
  const toggle = useGame(s => s.toggleRelicPickupCard);
  const confirm = useGame(s => s.confirmRelicPickup);
  const pickAdd = useGame(s => s.pickRelicAddCard);
  const isMobile = useIsMobile();

  if (!pickup) return null;

  // ---- 小房子：三选一加入牌组 ----
  if (pickup.mode === 'addCardChoice') {
    return (
      <Shell title={pickup.title} prompt={pickup.prompt} isMobile={isMobile}>
        <div className={`flex ${isMobile ? 'gap-2' : 'gap-4'}`}>
          {pickup.choices.map((card, i) => (
            <button key={card.id + i} className="ash-pick-card" onClick={() => pickAdd(i)}>
              <Card card={card} small={isMobile} />
            </button>
          ))}
        </div>
      </Shell>
    );
  }

  // ---- 其余：从牌组里多选 ----
  // 只有「升级」需要过滤掉已升级的牌，其余模式整副牌组都可选
  const eligible = pickup.mode === 'upgrade'
    ? deck.filter(c => !c.upgraded && !c.infiniteUpgrades)
    : deck;
  const selected = pickup.selected;
  const canConfirm = selected.length === pickup.count;

  return (
    <Shell title={pickup.title} prompt={pickup.prompt} isMobile={isMobile}>
      <div className="text-xs text-gray-400 mb-2">
        已选 {selected.length} / {pickup.count}
      </div>
      <div className={`grid ${isMobile ? 'grid-cols-4 gap-2' : 'grid-cols-5 gap-3'} w-full max-h-[55vh] overflow-y-auto p-1`}>
        {eligible.map(card => {
          const isSelected = selected.includes(card.uid);
          const isDisabled = !isSelected && selected.length >= pickup.count;
          return (
            <button key={card.uid} className="ash-pick-card" aria-pressed={isSelected}
              disabled={isDisabled} onClick={() => toggle(card.uid)}>
              <Card card={card} selected={isSelected} disabled={isDisabled} small={isMobile} />
            </button>
          );
        })}
      </div>
      <button
        className={`mt-4 px-6 py-2 rounded-lg border-2 font-bold transition-all ${
          canConfirm
            ? 'bg-yellow-700 hover:bg-yellow-600 border-yellow-400 text-white'
            : 'bg-gray-800 border-gray-600 text-gray-500 cursor-not-allowed'
        }`}
        style={isMobile ? { minHeight: 44 } : undefined}
        disabled={!canConfirm}
        onClick={confirm}
      >
        确认（{selected.length}/{pickup.count}）
      </button>
    </Shell>
  );
}

function Shell({
  title, prompt, isMobile, children,
}: {
  title: string;
  prompt: string;
  isMobile: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 overflow-auto p-4">
      <h2 className={`${isMobile ? 'text-xl' : 'text-3xl'} text-yellow-400 font-bold mb-1`}>{title}</h2>
      <p className="text-gray-400 mb-4 text-sm">{prompt}</p>
      {children}
    </div>
  );
}
