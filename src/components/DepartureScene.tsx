import { useState } from 'react';
import { ACT_ONE_REGIONS, DEPARTURE_BARGAINS, type DepartureBargain } from '../data/actOne';
import { getEnemy } from '../data/enemies';
import { getCard } from '../data/cards';
import { useGame } from '../store';
import type { ActOneRegion } from '../types';
import { CoinIcon, CrownIcon, HeartIcon } from './Icons';
import { PixelEnemy } from './PixelEnemy';
import { useIsMobile } from '../hooks/useIsMobile';

export function DepartureScene() {
  const compact = useIsMobile();
  const [region, setRegion] = useState<ActOneRegion>('foundry');
  const [bargain, setBargain] = useState<DepartureBargain | null>(null);
  const depart = useGame(state => state.chooseDeparture);
  const player = useGame(state => state.player);
  const signature = { ironclad: 'bash', silent: 'neutralize', defect: 'zap', watcher: 'eruption' }[player.character];

  return (
    <main className="ash-departure" data-region={region}>
      <div className="ash-departure-inner ash-expedition-chart">
        <header className="ash-departure-header">
          <div><p>第一幕</p><h1>荒原入口</h1></div>
          <div className="ash-departure-resources">
            <span><HeartIcon color="#eca18a" />{player.hp}/{player.maxHp}</span>
            <span><CoinIcon color="#e8bc78" />{player.gold}</span>
          </div>
        </header>

        <section className="ash-expedition-regions" aria-labelledby="departure-route">
          <h2 id="departure-route">选择目的地</h2>
          <div className="ash-departure-routes">
            {(Object.keys(ACT_ONE_REGIONS) as ActOneRegion[]).map(id => {
              const route = ACT_ONE_REGIONS[id];
              return (
                <button key={id} data-region={id} className="ash-departure-route" aria-pressed={region === id} onClick={() => setRegion(id)}>
                  <span className="ash-expedition-portrait" aria-hidden="true"><PixelEnemy type={route.boss} size={compact ? 57 : 100} /></span>
                  <span className="ash-expedition-route-copy">
                    <strong>{route.title}</strong>
                    <span>{route.description}</span>
                    <span className="ash-departure-boss"><CrownIcon size={14} />{getEnemy(route.boss)?.name}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="ash-expedition-deals" aria-labelledby="departure-bargain">
          <h2 id="departure-bargain">出发前的交易</h2>
          <div className="ash-departure-bargains">
            {DEPARTURE_BARGAINS.map(choice => (
              <button key={choice.id} className="ash-departure-bargain" aria-pressed={bargain === choice.id}
                onClick={() => setBargain(bargain === choice.id ? null : choice.id)}>
                <strong>{choice.title}</strong>
                <span>{choice.id === 'temper' ? '支付 22 金币，将「' + (getCard(signature)?.name ?? '') + '」升级。' : choice.description}</span>
              </button>
            ))}
          </div>
        </section>

        <footer className="ash-departure-actions ash-expedition-actions">
          <span>{ACT_ONE_REGIONS[region].title}{bargain ? " · " + DEPARTURE_BARGAINS.find(choice => choice.id === bargain)?.title : ""}</span>
          <button className="ash-ui-button ash-ui-primary" onClick={() => depart(region, bargain)}>
            {bargain ? '确认交易并出发' : '直接出发'}
          </button>
        </footer>
      </div>
    </main>
  );
}
