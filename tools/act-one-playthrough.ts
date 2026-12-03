import './sim-env';
import { CHARACTERS } from '../src/data/characters';
import { CHARACTER_BUILDS } from '../src/data/builds';
import { getCard } from '../src/data/cards';
import {
  canPlayCard, executeOneEnemyAction, finishEnemyTurn, getBuff, getCardCost, getEnemyAttackIntent, hasBuff,
  isCombatOver, playCard, prepareEnemyTurn, removeBuff, resolveCardSelect,
} from '../src/engine/combat';
import { getAvailableNodes } from '../src/engine/mapgen';
import { computeRelicFlags } from '../src/engine/relics';
import { RNG } from '../src/rng';
import { generateCardRewards, useGame } from '../src/store';
import type { CardDef, CardInstance, CharacterId, CombatState, MapNode } from '../src/types';

const openingSeeds = 24;

function effect(card: CardInstance | CardDef) {
  return 'upgraded' in card && card.upgraded ? card.upgradedEffects ?? card.effects : card.effects;
}

function draftScore(card: CardDef, style: string[], deck: CardInstance[]): number {
  const e = card.effects;
  const count = deck.filter(entry => entry.id === card.id).length;
  const efficiency = ((e.damage ?? 0) * (e.hits ?? 1) + (e.block ?? 0) * .85) / Math.max(1, card.cost);
  return efficiency + (e.poison ?? 0) * 1.5 + (e.draw ?? 0) * 1.8 + (e.channelLightning ?? 0) * 4
    + (e.channelFrost ?? 0) * 4 + (e.focus ?? 0) * 4 + (e.strength ?? 0) * 2
    + (style.includes(card.id) ? 7 : 0) + (card.type === 'power' ? 2.5 : 0)
    - count * 5 - (card.rarity === 'basic' ? 8 : 0) - (card.type === 'curse' ? 25 : 0);
}

function pathScore(node: MapNode, hp: number, gold: number, fought: number) {
  switch (node.type) {
    case 'boss': return 12;
    case 'treasure': return 10;
    case 'rest': return hp < .78 ? 12 : 5.8;
    case 'shop': return gold >= 75 ? 8 : 1.5;
    case 'event': return hp < .5 ? 7 : 3.5;
    case 'elite': return hp > .86 && fought >= 4 ? 6.2 : -8;
    default: return fought < 6 && hp > .42 ? 7.3 : hp > .67 ? 4.8 : 2.2;
  }
}

function resolvePending(combat: CombatState, rng: RNG, style: string[]) {
  if (!combat.cardSelect) return combat;
  const sel = combat.cardSelect;
  const source = (sel as typeof sel & { source?: string }).source === 'discard' ? combat.discardPile : combat.hand;
  const worstFirst = sel.reason === 'discard' || sel.reason === 'exhaust' || sel.reason === 'remove';
  const sorted = [...source].sort((a, b) => (draftScore(a, style, []) - draftScore(b, style, [])) * (worstFirst ? 1 : -1));
  const count = sel.count < 0 ? Math.max(0, sorted.filter(card => draftScore(card, style, []) < 4).length) : sel.count;
  return resolveCardSelect({ ...combat, cardSelect: { ...sel, selected: sorted.slice(0, count).map(card => card.uid) } }, rng);
}

function harm(combat: CombatState) {
  return combat.enemies.reduce((sum, enemy) => {
    if (enemy.isDead) return sum;
    const intent = getEnemyAttackIntent(enemy, combat);
    return sum + (intent ? intent.damage * intent.hits : 0);
  }, 0);
}

function actionScore(before: CombatState, after: CombatState, card: CardInstance, style: string[]): number {
  const result = isCombatOver(after);
  if (result === 'victory') return 600;
  if (result === 'defeat') return -900;
  const incoming = harm(after);
  const hpLoss = Math.max(0, incoming - after.playerBlock);
  const oldLoss = Math.max(0, harm(before) - before.playerBlock);
  const hpRemoved = before.enemies.reduce((sum, enemy) => {
    if (enemy.isDead) return sum;
    const next = after.enemies.find(entry => entry.uid === enemy.uid);
    const dealt = enemy.currentHp - Math.max(0, next?.currentHp ?? 0);
    const blockBroken = Math.max(0, enemy.block - (next?.block ?? 0));
    const breakValue = getBuff(enemy.buffs, 'barricade') ? .88 : .53;
    return sum + Math.max(0, dealt) + (dealt >= enemy.currentHp ? 13 : 0) + blockBroken * breakValue
      + Math.min(8, next ? Math.max(0, getBuff(next.buffs, 'poison') - getBuff(enemy.buffs, 'poison')) : 0) * 1.6;
  }, 0);
  const e = effect(card);
  const wrathExposure = before.stance !== 'wrath' && after.stance === 'wrath' && hpLoss > 8
    ? Math.max(0, hpLoss - after.energy * 4) * 1.15 : 0;
  return hpRemoved + (oldLoss - hpLoss) * 1.43 + (after.playerHp - before.playerHp) * 1.7
    + (card.type === 'power' ? 5.5 : 0) + (e.channelLightning ?? 0) * 4.6 + (e.channelFrost ?? 0) * (incoming > 0 ? 4.8 : 3.6)
    + (e.channelDark ?? 0) * 3 + (e.draw ?? 0) * 1.9 + (e.strength ?? 0) * 2.7 + (e.focus ?? 0) * 4.2
    + (e.enterStance === 'calm' ? 2 : 0) + (style.includes(card.id) ? .8 : 0)
    - wrathExposure - Math.max(0, getCardCost(card, before)) * 2;
}

function fight(style: string[], maxTurns: number) {
  const run = useGame.getState();
  const rng = run.rng;
  let combat = run.combat!;
  for (let turn = 0; turn < maxTurns && !isCombatOver(combat); turn++) {
    for (let action = 0; action < 24 && !isCombatOver(combat); action++) {
      const enemies = combat.enemies.filter(enemy => !enemy.isDead && enemy.currentHp > 0);
      let best: { uid: string; target: string | null; score: number } | undefined;
      for (const card of combat.hand) {
        if (card.type === 'curse' || !canPlayCard(card, combat).ok) continue;
        const targets = card.target === 'enemy' ? enemies.map(enemy => enemy.uid) : [null];
        for (const target of targets) {
          const probe = new RNG(rng.getState());
          const played = playCard(structuredClone(combat), card.uid, target, run.player, combat.relics, probe);
          const next = resolvePending(played, probe, style);
          const score = actionScore(combat, next, card, style);
          if (!best || score > best.score) best = { uid: card.uid, target, score };
        }
      }
      if (!best || best.score <= .1) break;
      combat = resolvePending(playCard(combat, best.uid, best.target, run.player, combat.relics, rng), rng, style);
      if (combat.endTurnRequested) break;
    }
    if (isCombatOver(combat)) break;
    combat = prepareEnemyTurn({ ...combat, endTurnRequested: false }, rng);
    if (hasBuff(combat.playerBuffs, 'extra_turn')) {
      combat = { ...combat, playerBuffs: removeBuff(combat.playerBuffs, 'extra_turn') };
    } else {
      for (const enemy of combat.enemies) {
        if (isCombatOver(combat)) break;
        if (!enemy.isDead) combat = executeOneEnemyAction(combat, enemy.uid, rng);
      }
    }
    if (!isCombatOver(combat)) combat = finishEnemyTurn(combat, rng);
  }
  if (!isCombatOver(combat)) {
    const foes = combat.enemies.map(enemy => `${enemy.def.id} ${enemy.currentHp}/${enemy.maxHp}`).join(', ');
    throw new Error(`第 ${run.act} 幕第 ${run.floor} 层战斗超过 ${maxTurns} 回合，敌人 ${foes}`);
  }
  useGame.setState({ combat });
  // A fully resolved combat checkpoint takes the normal reward/defeat path immediately.
  useGame.getState().continueRun();
}

function play(character: CharacterId, seed: number, track: number, finalAct = 1) {
  const style = CHARACTER_BUILDS[character][track].cards;
  const region = seed % 2 ? 'foundry' : 'saltworks';
  const metrics = { picked: 0, skipped: 0, themed: 0, fights: 0, eliteCosts: [] as number[], potions: 0, purchased: 0, win: false, floor: 0 };
  useGame.getState().startGame(character, 0, 'ASHBALANCE' + seed, finalAct === 1 ? 'standard' : 'relaxed', true);
  useGame.getState().chooseDeparture(region, seed % 3 === 0 ? 'temper' : seed % 3 === 1 ? null : 'contract');
  for (let step = 0; step < 120 * finalAct; step++) {
    const state = useGame.getState();
    const hp = state.player.hp / state.player.maxHp;
    if (state.phase === 'defeat') { metrics.floor = state.floor; return metrics; }
    if (state.pendingRelicPickup) {
      const selection = state.pendingRelicPickup;
      if (selection.mode === 'addCardChoice') state.pickRelicAddCard(0);
      else {
        const eligible = state.player.deck.filter(card => selection.mode === 'upgrade' ? !card.upgraded || card.infiniteUpgrades : true);
        for (const card of eligible.slice(0, selection.count)) state.toggleRelicPickupCard(card.uid);
        state.confirmRelicPickup();
      }
      continue;
    }
    switch (state.phase) {
      case 'map': {
        const flags = computeRelicFlags(state.player.relics);
        const available = getAvailableNodes(state.map, { anyNode: flags.freeMapTravel });
        const score = (node: MapNode) => pathScore(node, hp, state.player.gold, metrics.fights)
          + Math.max(0, ...node.edges.map(id => {
            const next = state.map.nodes.find(entry => entry.id === id);
            return next ? pathScore(next, hp, state.player.gold, metrics.fights) * .33 : 0;
          }));
        const preferred = [...available].sort((a, b) => score(b) - score(a))[0];
        if (!preferred) throw new Error('没有可继续的路线');
        state.visitNode(preferred.id);
        break;
      }
      case 'combat': {
        const which = state.map.nodes.find(node => node.current)?.type;
        const index = state.player.potions.findIndex(potion => potion?.effect.damage || ((hp < .55 || which === 'boss') && potion?.effect.heal));
        if (index >= 0 && (which === 'boss' || which === 'elite' || hp < .52)) {
          state.usePotion(index, state.combat!.enemies[0]?.uid ?? null);
          metrics.potions++;
        }
        fight(style, finalAct === 1 ? 42 : 90);
        metrics.fights++;
        const after = useGame.getState();
        if (which === 'elite') metrics.eliteCosts.push(after.phase === 'defeat'
          ? after.combat?.damageTakenThisCombat ?? 0 : after.lastCombatStats?.damageTaken ?? 0);
        break;
      }
      case 'reward': {
        const pick = [...state.rewardCards].sort((a, b) => draftScore(b, style, state.player.deck) - draftScore(a, style, state.player.deck))[0];
        if (!state.pickedRewards.cardTaken && state.rewardCards.length) {
          const threshold = state.player.deck.length < 15 ? 4.8 : state.player.deck.length < 19 ? 8.5 : 12;
          const gain = pick && draftScore(pick, style, state.player.deck) >= threshold;
          state.chooseRewardCard(gain ? pick : null);
          if (gain) {
            metrics.picked++;
            if (style.includes(pick.id)) metrics.themed++;
          } else metrics.skipped++;
        }
        useGame.getState().takeGold();
        useGame.getState().takePotion();
        useGame.getState().skipRewardPotion();
        const relicOffers = useGame.getState().rewardRelicChoices;
        if (relicOffers.length) {
          const preferred = ['cursed_key', 'fusion_hammer', 'sozu', 'calling_bell', 'black_star'];
          const choice = preferred.flatMap(id => relicOffers.filter(relic => relic.id === id))[0] ?? relicOffers[0];
          useGame.getState().takeRelic(choice.id);
        } else useGame.getState().takeRelic();
        break;
      }
      case 'rest': {
        const card = state.player.deck.filter(entry => !entry.upgraded && entry.type !== 'curse')
          .sort((a, b) => draftScore(b, style, []) - draftScore(a, style, []))[0];
        if (hp < .79 || !card) state.restHeal();
        else state.restUpgrade(card.uid);
        if (useGame.getState().phase === 'rest') state.returnToMap();
        break;
      }
      case 'shop': {
        const shop = state.shopState!;
        const offers = shop.cards.map((card, index) => ({ card, index })).filter(offer => offer.card && state.player.gold >= shop.cardPrices[offer.index]);
        const found = offers.sort((a, b) => draftScore(b.card, style, state.player.deck) - draftScore(a.card, style, state.player.deck))[0];
        if (found && draftScore(found.card, style, state.player.deck) > 7.5) {
          state.buyCard(found.index); metrics.purchased++;
        } else if (state.player.gold >= shop.removeCardPrice) {
          const removal = state.player.deck.find(card => card.type === 'curse' && card.id !== 'ascenders_bane')
            ?? state.player.deck.find(card => card.id.startsWith('strike_'));
          if (removal) state.removeCardAtShop(removal.uid);
        }
        useGame.getState().leaveShop();
        break;
      }
      case 'event': {
        if (state.eventSelect) {
          const cards = state.player.deck.filter(card => state.eventSelect!.mode === 'upgrade' ? !card.upgraded : card.id !== 'ascenders_bane');
          const sorted = [...cards].sort((a, b) => (draftScore(a, style, []) - draftScore(b, style, [])) * (state.eventSelect!.mode === 'upgrade' ? -1 : 1));
          for (const card of sorted.slice(0, state.eventSelect.count)) state.toggleEventCardSelect(card.uid);
          state.confirmEventCardSelect();
          if (useGame.getState().eventSelect) state.skipEvent();
        } else if (state.eventResult) state.closeEventResult();
        else if (state.currentEvent) {
          const viable = state.currentEvent.choices.map((choice, index) => ({ choice, index }))
            .find(({ choice }) => !choice.requires?.relic && !choice.requires?.card
              && state.player.gold >= (choice.requires?.gold ?? 0) && state.player.hp >= (choice.requires?.hp ?? 0)
              && (state.player.hp + (choice.outcome.hpChange ?? 0) > state.player.maxHp * .37)
              && (hp > .6 || !choice.outcome.enterCombat));
          if (viable) state.chooseEventChoice(viable.index);
          else state.skipEvent();
        } else state.skipEvent();
        break;
      }
      case 'boss_victory': {
        state.continueRun();
        useGame.getState().nextAct();
        const next = useGame.getState();
        if (state.act === 3) {
          if (next.phase !== 'victory' || next.meta.totalWins !== state.meta.totalWins + 1) throw new Error('最终首领后无法结算通关');
        } else if (next.act !== state.act + 1 || next.phase !== 'map') throw new Error('首领后无法跨幕');
        if (state.act === finalAct) {
          metrics.win = true;
          metrics.floor = state.floor;
          return metrics;
        }
        break;
      }
      default: throw new Error('意外阶段 ' + state.phase);
    }
  }
  throw new Error('单局不能在 120 次交互内结算');
}

function checkOpeningBalance() {
  for (const character of CHARACTERS) {
    const builds = CHARACTER_BUILDS[character.id];
    for (const [track, build] of builds.entries()) {
      if (build.cards.some(id => getCard(id)?.character !== character.id)) throw new Error('构筑卡不属于角色 ' + build.name);
      const options = generateCardRewards(character.id, new RNG(81), 0, { earlyDraft: track + 1 });
      if (new Set(options.map(card => card.id)).size !== 3 || !build.cards.includes(options[0].id)) throw new Error('定向奖励异常 ' + build.name);
    }
    const runs = [];
    for (let seed = 1; seed <= openingSeeds; seed++) {
      const track = Math.floor((seed - 1) / 2) % 2;
      try { runs.push({ seed, track, ...play(character.id, seed, track) }); }
      catch (error) { throw new Error(character.id + ' ASHBALANCE' + seed + ' · ' + String(error)); }
    }
    const winners = runs.filter(run => run.win);
    const { seed: firstSeed, track: firstTrack, ...firstResult } = runs[0];
    if (JSON.stringify(play(character.id, firstSeed, firstTrack)) !== JSON.stringify(firstResult)) {
      throw new Error(character.id + ' 同种子重复跑局的结果不同');
    }
    const sum = (value: 'picked' | 'skipped' | 'fights' | 'themed' | 'purchased') => runs.reduce((n, run) => n + run[value], 0);
    const costs = runs.flatMap(run => run.eliteCosts);
    const tracks = builds.map((build, i) => build.name + ' ' + winners.filter(run => run.track === i).length).join(' / ');
    const examples = builds.map((_, track) => winners.find(run => run.track === track)?.seed).join('/');
    console.log(character.name + ' ' + winners.length + '/' + runs.length + ' 跨幕 · ' + tracks + ' · 示例种子 ASHBALANCE+' + examples
      + ' · 选牌 ' + sum('picked') + ' / 跳过 ' + sum('skipped') + ' · 方向牌 ' + sum('themed') + ' · 商店购牌 ' + sum('purchased')
      + ' · 精英 ' + costs.length + ' 场，平均损血 ' + (costs.reduce((n, cost) => n + cost, 0) / Math.max(1, costs.length)).toFixed(1));
    if (!sum('skipped') || builds.some((_, track) => !winners.some(run => run.track === track))
      || [0, 1].some(parity => !winners.some(run => run.seed % 2 === parity))) process.exitCode = 1;
  }
}

export default function main() {
  if (!process.argv.includes('--campaign')) checkOpeningBalance();
  for (const character of ['ironclad', 'defect'] as const) {
    const probes = Array.from({ length: openingSeeds }, (_, index) => index + 1);
    const attempts = [];
    let cleared = false;
    for (const seed of probes) {
      const run = play(character, seed, seed % 2, 3);
      attempts.push([seed, run.floor]);
      if (run.win) {
        cleared = true;
        console.log(character + ' 三幕通关与跨幕读档通过 · ASHBALANCE' + seed);
        break;
      }
    }
    if (!cleared) throw new Error(character + ' 三幕通关回归的楼层 ' + JSON.stringify(attempts));
  }
}
