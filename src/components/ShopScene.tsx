import { useGame } from '../store';
import { useState } from 'react';
import { useIsMobile } from '../hooks/useIsMobile';
import type { CardDef } from '../types';

const RARITY_COLORS: Record<string, string> = {
  common: '#dcdcdc',
  uncommon: '#3498db',
  rare: '#f1c40f',
  special: '#9b59b6',
};

export function ShopScene() {
  const shop = useGame(s => s.shopState);
  const player = useGame(s => s.player);
  const buyCard = useGame(s => s.buyCard);
  const buyRelic = useGame(s => s.buyRelic);
  const buyPotion = useGame(s => s.buyPotion);
  const removeCardAtShop = useGame(s => s.removeCardAtShop);
  const leaveShop = useGame(s => s.leaveShop);
  const isMobile = useIsMobile();

  const [removeMode, setRemoveMode] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  if (!shop) return null;

  if (removeMode) {
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center overflow-auto" style={{ background: 'radial-gradient(ellipse at center, #4e2a2a 0%, #2e1a1a 100%)' }}>
        <h2 className={`${isMobile ? 'text-xl' : 'text-3xl'} text-white mb-4`}>选择要移除的卡牌</h2>
        <div className={`grid ${isMobile ? 'grid-cols-4 gap-2' : 'grid-cols-5 gap-3'} max-w-4xl max-h-[60vh] overflow-y-auto p-4`}>
          {player.deck.map(card => (
            <button
              key={card.uid}
              className={`${isMobile ? 'w-24 h-32' : 'w-32 h-44'} sts-shop-card rounded border-2 bg-gray-900 p-2 flex flex-col text-white hover:scale-105 hover:border-red-500 transition-all`}
              style={{ borderColor: '#7f8c8d' }}
              onClick={() => {
                removeCardAtShop(card.uid);
                setRemoveMode(false);
              }}
            >
              <div className="text-xs font-bold">{card.name}{card.upgraded ? '+' : ''}</div>
              <div className="text-[9px] text-gray-400 mt-1">{card.cost}费 {card.type}</div>
              <div className="text-[9px] text-gray-300 mt-1 flex-1 overflow-hidden">{card.description}</div>
            </button>
          ))}
        </div>
        <button className="mt-4 text-gray-400 hover:text-white" onClick={() => setRemoveMode(false)}>
          返回
        </button>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen overflow-auto" style={{ background: 'radial-gradient(ellipse at center, #4e3a2a 0%, #2e1a1a 100%)' }}>
      <div className={`${isMobile ? 'max-w-full p-3' : 'max-w-6xl mx-auto p-6'}`}>
        {/* 头部 */}
        <div className="flex justify-between items-center mb-4">
          <h2 className={`${isMobile ? 'text-xl' : 'text-3xl'} text-yellow-400 font-bold`}>商店</h2>
          <div className="text-white">💰 {player.gold}</div>
        </div>

        {/* 卡牌 */}
        <h3 className="text-white text-lg mb-2">卡牌</h3>
        <div className="flex gap-3 mb-6 flex-wrap">
          {shop.cards.map((card, i) => (
            card ? (
              <ShopCard
                key={i}
                card={card}
                price={shop.cardPrices[i]}
                canAfford={player.gold >= shop.cardPrices[i]}
                onBuy={() => buyCard(i)}
                small={isMobile}
              />
            ) : (
              <div key={i} className={`${isMobile ? 'w-24 h-32' : 'w-32 h-44'} rounded border-2 border-gray-700 bg-gray-900/50 flex items-center justify-center text-gray-600 text-xs`}>
                已售出
              </div>
            )
          ))}
        </div>

        {/* 遗物 */}
        <h3 className="text-white text-lg mb-2">遗物</h3>
        <div className="flex gap-3 mb-6 flex-wrap">
          {shop.relics.map((relic, i) => (
            <button
              key={i}
              className={`${isMobile ? 'w-32 h-24' : 'w-40 h-32'} rounded border-2 border-purple-500 bg-purple-900/30 p-2 flex flex-col text-white hover:bg-purple-800/50 transition-all`}
              style={{ opacity: player.gold >= shop.relicPrices[i] ? 1 : 0.5 }}
              disabled={player.gold < shop.relicPrices[i]}
              onClick={() => buyRelic(i)}
            >
              <div className="text-sm font-bold">{relic.name}</div>
              <div className="text-[9px] text-gray-300 flex-1 mt-1 overflow-hidden">{relic.description}</div>
              <div className="text-yellow-400 text-sm font-bold mt-1">💰 {shop.relicPrices[i]}</div>
            </button>
          ))}
        </div>

        {/* 药水 */}
        <h3 className="text-white text-lg mb-2">药水</h3>
        <div className="flex gap-3 mb-6 flex-wrap">
          {shop.potions.map((potion, i) => (
            <button
              key={i}
              className={`${isMobile ? 'w-24 h-32' : 'w-32 h-40'} rounded border-2 border-green-500 bg-green-900/30 p-2 flex flex-col text-white hover:bg-green-800/50 transition-all`}
              style={{
                opacity: player.gold >= shop.potionPrices[i] && player.potions.length < player.potionSlots ? 1 : 0.5
              }}
              disabled={player.gold < shop.potionPrices[i] || player.potions.length >= player.potionSlots}
              onClick={() => buyPotion(i)}
            >
              <span className={isMobile ? 'text-2xl' : 'text-3xl'}>🧪</span>
              <div className="text-sm font-bold mt-1">{potion.name}</div>
              <div className="text-[9px] text-gray-300 flex-1 mt-1 overflow-hidden">{potion.description}</div>
              <div className="text-yellow-400 text-sm font-bold mt-1">💰 {shop.potionPrices[i]}</div>
            </button>
          ))}
        </div>

        {/* 删卡 */}
        <h3 className="text-white text-lg mb-2">服务</h3>
        <button
          className={`${isMobile ? 'w-40 h-20' : 'w-48 h-24'} rounded border-2 border-red-500 bg-red-900/30 p-2 flex flex-col items-center justify-center text-white hover:bg-red-800/50 transition-all disabled:opacity-50`}
          disabled={shop.removeCardUsed || player.gold < shop.removeCardPrice}
          onClick={() => setRemoveMode(true)}
        >
          <div className="text-sm font-bold">移除一张卡牌</div>
          <div className="text-yellow-400 text-sm mt-1">💰 {shop.removeCardPrice}</div>
          {shop.removeCardUsed && <div className="text-[10px] text-gray-400 mt-1">已使用</div>}
        </button>

        {/* 离开 */}
        <div className="mt-6 text-center">
          <button
            className={`bg-gray-700 hover:bg-gray-600 text-white rounded border border-white/30 ${isMobile ? 'sts-mobile-btn px-6 py-2' : 'px-8 py-2'}`}
            style={isMobile ? { minHeight: 44 } : undefined}
            onClick={() => setShowLeaveConfirm(true)}
          >
            离开商店
          </button>
        </div>
      </div>

      {/* 离开商店确认对话框 */}
      {showLeaveConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(4px)' }}
          onClick={() => setShowLeaveConfirm(false)}
        >
          <div
            className="flex flex-col items-center p-6 rounded-lg border-2"
            style={{
              background: 'linear-gradient(180deg, #1c1916 0%, #151210 100%)',
              borderColor: '#c9a45c',
              boxShadow: '0 0 24px rgba(201, 164, 92, 0.4)',
              maxWidth: isMobile ? '90vw' : '400px',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div className="text-3xl mb-3">⚠️</div>
            <h3 className="text-lg font-bold text-white mb-2">确认离开商店？</h3>
            <p className="text-sm text-gray-400 mb-5 text-center">未购买的商品将不会保留，下次进入商店将刷新商品。</p>
            <div className="flex gap-3">
              <button
                className={`px-4 py-2 rounded border border-gray-600 text-gray-300 hover:bg-gray-700 transition-all ${isMobile ? 'sts-mobile-btn' : ''}`}
                style={isMobile ? { minHeight: 44 } : undefined}
                onClick={() => setShowLeaveConfirm(false)}
              >
                再看看
              </button>
              <button
                className={`px-4 py-2 rounded border-2 border-red-500 bg-red-700 text-white hover:bg-red-600 transition-all ${isMobile ? 'sts-mobile-btn' : ''}`}
                style={isMobile ? { minHeight: 44 } : undefined}
                onClick={() => { setShowLeaveConfirm(false); leaveShop(); }}
              >
                确认离开
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShopCard({ card, price, canAfford, onBuy, small }: { card: CardDef; price: number; canAfford: boolean; onBuy: () => void; small?: boolean }) {
  const color = RARITY_COLORS[card.rarity] || RARITY_COLORS.common;
  return (
    <button
      className={`${small ? 'sts-shop-card w-24 h-32' : 'sts-shop-card w-32 h-44'} rounded-md border-2 bg-gray-900 p-2 flex flex-col text-white hover:scale-105 transition-all`}
      style={{ borderColor: color, opacity: canAfford ? 1 : 0.5 }}
      disabled={!canAfford}
      onClick={onBuy}
    >
      <div className="flex justify-between items-center mb-1">
        <span className="text-xs font-bold bg-blue-600 px-1.5 rounded">{card.cost}</span>
        <span className="text-[9px]" style={{ color }}>{card.rarity}</span>
      </div>
      <div className="text-xs font-bold mb-1">{card.name}</div>
      <div className="text-[9px] text-gray-300 flex-1 overflow-hidden">{card.description}</div>
      <div className="text-[8px] text-gray-500">{card.type}</div>
      <div className="text-yellow-400 text-sm font-bold mt-1">💰 {price}</div>
    </button>
  );
}
