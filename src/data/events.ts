// ============================================================
// 事件池 — 杀戮尖塔风格事件
// 说明：
//   · 未标 act 的事件三幕通用；标了 act 的只在对应幕出现
//   · outcome 由 store.applyEventOutcome 统一结算（含选牌流程）
//   · removeCard / removeCards / upgradeChosenCard 会弹出选牌面板
// ============================================================
import type { GameEvent } from '../types';

export const EVENTS: GameEvent[] = [
  // ============================================================
  // 通用事件（三幕通用）
  // ============================================================
  {
    id: 'golden_idol',
    name: '黄金神像',
    flavor: '一尊古老的黄金神像矗立在遗迹深处。',
    description: '你发现了一尊价值不菲的黄金神像。取走它可能会触发陷阱，但财富的诱惑难以抵挡。',
    choices: [
      {
        text: '取走神像（获得 100 金币，但受到 10 点伤害）',
        outcome: {
          description: '你取走了神像，触发了一个机关！',
          goldChange: 100,
          hpChange: -10,
        },
      },
      {
        text: '仔细检查后再取走（获得 50 金币）',
        outcome: { description: '你小心翼翼地取走了神像。', goldChange: 50 },
      },
      {
        text: '离开神像',
        outcome: { description: '你决定不去触碰它。' },
      },
    ],
  },
  {
    id: 'healing_spring',
    name: '治愈之泉',
    flavor: '清澈的泉水散发着淡淡的光芒。',
    description: '你发现了一处神秘的治愈之泉，泉水能恢复生命力，但也有人传说它有副作用。',
    choices: [
      {
        text: '饮用泉水（回复 25% 最大生命）',
        outcome: { description: '泉水温暖了你的身体，恢复了生命力。', hpChangePercent: 25 },
      },
      {
        text: '装满水壶（获得 1 瓶药水）',
        outcome: { description: '你将泉水装入瓶中。', addRandomPotion: true },
      },
      { text: '离开', outcome: { description: '你离开了泉水。' } },
    ],
  },
  {
    id: 'mysterious_scribe',
    name: '神秘抄写员',
    flavor: '一位披着斗篷的抄写员正在记录着什么。',
    description: '抄写员提出可以帮助你升级一张卡牌，或者移除一张卡牌，但都需要付出代价。',
    choices: [
      {
        text: '支付 50 金币，升级一张卡牌（自行选择）',
        outcome: {
          description: '抄写员帮你升级了一张卡牌。',
          goldChange: -50,
          upgradeChosenCard: true,
        },
        requires: { gold: 50 },
      },
      {
        text: '支付 75 金币，移除一张卡牌（自行选择）',
        outcome: { description: '抄写员帮你移除了一张卡牌。', goldChange: -75, removeCard: true },
        requires: { gold: 75 },
      },
      { text: '婉拒离开', outcome: { description: '你婉拒了抄写员的提议。' } },
    ],
  },
  {
    id: 'cursed_tome',
    name: '诅咒之书',
    flavor: '一本散发黑暗气息的古书。',
    description: '书中记载着禁忌的力量，阅读可以获得一张随机卡牌，但会承受诅咒。',
    choices: [
      {
        text: '阅读古书（获得 1 张随机卡牌与 1 张诅咒）',
        outcome: {
          description: '你获得了力量，但也承受了诅咒。',
          addRandomCard: true,
          becomeCurse: 'regret',
        },
      },
      {
        text: '一页一页地撕下书页（获得 2 张随机卡牌，但受到 15 点伤害）',
        outcome: {
          description: '你从书中撕下了力量，代价是灼伤。',
          addRandomCard: true,
          hpChange: -15,
        },
      },
      {
        text: '烧毁古书（失去 5 点最大生命）',
        outcome: { description: '你烧毁了古书。', maxHpChange: -5 },
      },
      { text: '离开', outcome: { description: '你离开了古书。' } },
    ],
  },
  {
    id: 'wandering_merchant',
    name: '流浪商人',
    flavor: '一个背着大包裹的商人正在歇脚。',
    description: '商人愿意以优惠价格出售一些物品，也可以帮你移除一张卡牌。',
    choices: [
      {
        text: '购买药水（-35 金币，获得 1 瓶药水）',
        outcome: { description: '你从商人那里买了一瓶药水。', goldChange: -35, addRandomPotion: true },
        requires: { gold: 35 },
      },
      {
        text: '移除卡牌（-50 金币，自行选择）',
        outcome: { description: '商人帮你处理了一张卡牌。', goldChange: -50, removeCard: true },
        requires: { gold: 50 },
      },
      { text: '离开', outcome: { description: '你告别了商人。' } },
    ],
  },
  {
    id: 'ancient_altar',
    name: '古老祭坛',
    flavor: '祭坛上刻着早已失传的符文。',
    description: '祭坛能赋予你力量，但需要以生命力为代价。',
    choices: [
      {
        text: '献祭 8 点生命，获得 1 个遗物',
        outcome: { description: '祭坛发出了光芒，你获得了一件遗物。', hpChange: -8, addRandomRelic: true },
        requires: { hp: 8 },
      },
      {
        text: '献祭 3 点最大生命，获得 1 张随机卡牌',
        outcome: { description: '祭坛回应了你的祈求。', maxHpChange: -3, addRandomCard: true },
      },
      { text: '离开祭坛', outcome: { description: '你离开了祭坛。' } },
    ],
  },
  {
    id: 'fallen_adventurer',
    name: '陨落的冒险者',
    flavor: '一具冒险者的遗体，似乎刚倒下不久。',
    description: '你可以搜刮尸体获得物品，但可能会惊动附近的存在。',
    choices: [
      { text: '搜刮尸体（获得 30 金币）', outcome: { description: '你找到了一些金币。', goldChange: 30 } },
      { text: '搜查背包（获得 1 瓶药水）', outcome: { description: '你在背包中发现了一瓶药水。', addRandomPotion: true } },
      { text: '为逝者默哀（回复 5 点生命）', outcome: { description: '你为逝者默哀，内心得到了平静。', hpChange: 5 } },
    ],
  },
  {
    id: 'strange_machine',
    name: '奇异机器',
    flavor: '一台仍在运转的古老机器。',
    description: '机器上有几个按钮，似乎能产生不同的效果。',
    choices: [
      {
        text: '按下红色按钮（受到 15 点伤害，获得 1 个遗物）',
        outcome: { description: '机器喷出灼热蒸汽，但吐出了一件遗物。', hpChange: -15, addRandomRelic: true },
        requires: { hp: 15 },
      },
      { text: '按下蓝色按钮（获得 50 金币）', outcome: { description: '机器吐出了一堆金币。', goldChange: 50 } },
      { text: '按下绿色按钮（回复 15 点生命）', outcome: { description: '机器释放出治愈的光芒。', hpChange: 15 } },
      { text: '不碰机器', outcome: { description: '你谨慎地离开了机器。' } },
    ],
  },
  {
    id: 'big_fish',
    name: '巨鱼',
    flavor: '岩缝里卡着一条巨大的鱼，还在微微摆尾。',
    description: '你可以把它拖出来，也可以放任不管。',
    choices: [
      { text: '生吃鱼肉（最大生命 +5）', outcome: { description: '腥味刺鼻，但你感觉更强壮了。', maxHpChange: 5 } },
      { text: '生火烤熟（回复 1/3 最大生命）', outcome: { description: '热腾腾的鱼肉让你精神一振。', hpChangePercent: 33 } },
      { text: '用它换个好价钱（获得 1 个遗物，但获得 1 张诅咒）', outcome: { description: '有人为这条鱼出了大价钱。', addRandomRelic: true, becomeCurse: 'doubt' } },
      { text: '放它走', outcome: { description: '你把它推回了水里。' } },
    ],
  },
  {
    id: 'the_cleric',
    name: '游方僧侣',
    flavor: '一位背着药箱的僧侣正在路旁打坐。',
    description: '他愿意为你治疗，也愿意帮你净化牌组。',
    choices: [
      {
        text: '请求治疗（-35 金币，回复 25% 最大生命）',
        outcome: { description: '僧侣为你诵经，伤口愈合了。', goldChange: -35, hpChangePercent: 25 },
        requires: { gold: 35 },
      },
      {
        text: '请求净化（-75 金币，移除一张牌，自行选择）',
        outcome: { description: '僧侣从你的牌组中抽走了一张牌。', goldChange: -75, removeCard: true },
        requires: { gold: 75 },
      },
      { text: '行礼后离开', outcome: { description: '你双手合十，继续上路。' } },
    ],
  },
  {
    id: 'transmogrifier',
    name: '变形器',
    flavor: '一台布满铜锈的机器，槽口刚好能塞进一张卡牌。',
    description: '传说它能把卡牌重塑成完全不同的东西。',
    choices: [
      {
        text: '塞入一张卡牌（-50 金币，转化一张牌）',
        outcome: { description: '机器轰鸣，吐出了一张截然不同的牌。', goldChange: -50, transformCard: true },
        requires: { gold: 50 },
      },
      { text: '免费塞一张（转化一张牌，但受到 8 点伤害）', outcome: { description: '齿轮咬住了你的手指，但牌确实变了。', hpChange: -8, transformCard: true } },
      { text: '离开', outcome: { description: '你决定不冒险。' } },
    ],
  },
  {
    id: 'living_wall',
    name: '活墙',
    flavor: '通道尽头的石壁上有张模糊的脸在缓缓眨眼。',
    description: '它似乎愿意与你做一笔交易。',
    choices: [
      { text: '请它取走一张牌（移除一张牌，自行选择）', outcome: { description: '石壁张开嘴，吞下了那张牌。', removeCard: true } },
      {
        text: '请它强化一张牌（升级一张牌，自行选择）',
        outcome: { description: '石壁呼出一口热气，牌面泛出微光。', upgradeChosenCard: true },
      },
      {
        text: '请它吞掉两张牌（移除两张牌，自行选择）',
        outcome: { description: '石壁贪婪地把两张牌一起吞了下去。', removeCards: 2 },
      },
      { text: '什么都不做', outcome: { description: '你贴着墙根走了过去。' } },
    ],
  },
  {
    id: 'golden_shrine',
    name: '金色神龛',
    flavor: '一座小巧的神龛，供台上空空如也。',
    description: '投下钱币似乎会得到回应。',
    choices: [
      {
        text: '投下 100 金币（获得 2 个遗物）',
        outcome: { description: '神龛亮了两次。', goldChange: -100, addRandomRelic: true },
        requires: { gold: 100 },
      },
      {
        text: '投下 50 金币（获得 1 个遗物）',
        outcome: { description: '神龛亮了一次。', goldChange: -50, addRandomRelic: true },
        requires: { gold: 50 },
      },
      { text: '拿走供台上的东西（获得 2 张诅咒）', outcome: { description: '你搬空了神龛，指尖却开始发黑。', becomeCurse: 'shame' } },
      { text: '空手离开', outcome: { description: '你没有惊动它。' } },
    ],
  },

  // ============================================================
  // 第一幕
  // ============================================================
  {
    id: 'a1_sssserpent',
    name: '蛇之谷',
    flavor: '一条巨蛇盘踞在谷口，鳞片泛着油光。',
    description: '它用嘶嘶声向你提出交易：黄金换通行。',
    act: 1,
    choices: [
      { text: '接受施舍（获得 175 金币，获得 1 张诅咒）', outcome: { description: '金币堆在你脚边，但你的名字被记下了。', goldChange: 175, becomeCurse: 'shame' } },
      { text: '拒绝并绕路（失去 3 点生命）', outcome: { description: '你从碎石坡上滑了下去。', hpChange: -3 } },
      { text: '拔出武器（进入战斗）', outcome: { description: '巨蛇立起了身体。', enterCombat: true, combatEnemy: 'jaw_worm' } },
    ],
  },
  {
    id: 'a1_fungi',
    name: '真菌之地',
    flavor: '洞顶垂下密密麻麻的紫色孢子囊。',
    description: '有些蘑菇看起来可以吃，有些看起来会吃人。',
    act: 1,
    choices: [
      { text: '采摘（回复 15 点生命）', outcome: { description: '味道很差，但确实有用。', hpChange: 15 } },
      { text: '烤着吃（最大生命 +6，受到 6 点伤害）', outcome: { description: '蘑菇在胃里翻腾，但你觉得更结实了。', maxHpChange: 6, hpChange: -6 } },
      { text: '仔细辨认后采摘（-50 金币，获得 1 瓶药水）', outcome: { description: '你挑出了最安全的那一朵。', goldChange: -50, addRandomPotion: true }, requires: { gold: 50 } },
      { text: '绕开它们', outcome: { description: '你屏住呼吸走了过去。' } },
    ],
  },
  {
    id: 'a1_shining_light',
    name: '闪耀的灯光',
    flavor: '远处的黑暗中有一团跳动的光。',
    description: '走近才发现，那是一只正在发光的小生物。',
    act: 1,
    choices: [
      { text: '击退它（获得 75 金币）', outcome: { description: '它碎成了一把金币。', goldChange: 75 } },
      { text: '跟随它（获得 1 张随机卡牌）', outcome: { description: '它把你引到一处石缝，里面有卷轴。', addRandomCard: true } },
      { text: '观察它（回复 20 点生命）', outcome: { description: '它的光芒让你平静下来。', hpChange: 20 } },
    ],
  },
  {
    id: 'a1_looters',
    name: '盗贼巢穴',
    flavor: '三名奴隶主正围着一堆赃物分赃。',
    description: '他们没有注意到你——或者装作没有。',
    act: 1,
    choices: [
      { text: '偷袭他们（进入战斗）', outcome: { description: '你先下手为强。', enterCombat: true, combatEnemy: 'red_slaver' } },
      { text: '悄悄拿走一部分（获得 60 金币，受到 8 点伤害）', outcome: { description: '你抓了一把就跑，背后飞来一记飞刀。', goldChange: 60, hpChange: -8 } },
      { text: '退回去', outcome: { description: '你决定不冒这个险。' } },
    ],
  },
  {
    id: 'a1_dead_adventurer',
    name: '散落的行囊',
    flavor: '一辆翻倒的矿车横在轨道上，行囊散了一地。',
    description: '里面或许有能用的东西。',
    act: 1,
    choices: [
      { text: '翻找行囊（获得 1 张随机卡牌，受到 4 点伤害）', outcome: { description: '你找到了一张卷起来的牌，也割破了手。', addRandomCard: true, hpChange: -4 } },
      { text: '拆下矿车的铁件（获得 30 金币）', outcome: { description: '铁件能卖不少钱。', goldChange: 30 } },
      { text: '修好矿车（升级一张牌，自行选择）', outcome: { description: '你用矿车的油把一张牌擦拭一新。', upgradeChosenCard: true } },
    ],
  },
  {
    id: 'a1_beggar',
    name: '老乞丐',
    flavor: '一个衣衫褴褛的老人伸出手，掌心有一枚锈迹斑斑的硬币。',
    description: '他既不说话，也不移开视线。',
    act: 1,
    choices: [
      { text: '给他 75 金币（获得 1 个遗物）', outcome: { description: '他把那枚硬币塞进你手里，转身就不见了。', goldChange: -75, addRandomRelic: true }, requires: { gold: 75 } },
      { text: '给他 10 点生命（获得 1 瓶药水）', outcome: { description: '他割破你的手指，往瓶子里接了几滴血。', hpChange: -10, addRandomPotion: true } },
      { text: '不理他', outcome: { description: '你从他身边绕了过去。' } },
    ],
  },
  {
    id: 'a1_trap',
    name: '陷阱通道',
    flavor: '狭窄的甬道两侧布满了细密的孔洞。',
    description: '地面上的脚印只到一半就消失了。',
    act: 1,
    choices: [
      { text: '硬闯（受到 12 点伤害）', outcome: { description: '针雨泼了下来。', hpChange: -12 } },
      { text: '贴地爬行（受到 4 点伤害，获得 40 金币）', outcome: { description: '你摸到了前人留下的钱袋。', hpChange: -4, goldChange: 40 } },
      { text: '拆掉机关（获得 1 个遗物）', outcome: { description: '你拆下一块泛着金属光泽的零件。', addRandomRelic: true, hpChange: -6 } },
    ],
  },
  {
    id: 'a1_cursed_chest',
    name: '被封印的箱子',
    flavor: '箱子上的符文还在隐隐流动。',
    description: '打开它需要付出一点代价。',
    act: 1,
    choices: [
      { text: '强行打开（获得 1 个遗物，获得 1 张诅咒）', outcome: { description: '箱子弹开，一股冷气窜进你的手臂。', addRandomRelic: true, becomeCurse: 'pain' } },
      { text: '用血解开封印（失去 6 点最大生命，获得 1 个遗物）', outcome: { description: '符文的血槽吸饱了你的生命。', maxHpChange: -6, addRandomRelic: true } },
      { text: '不去碰它', outcome: { description: '你退开了。' } },
    ],
  },
  {
    id: 'a1_ghost_council',
    name: '幽灵议会',
    flavor: '四道半透明的身影围坐在一张圆桌旁，桌上摆着你的一叠牌。',
    description: '它们愿意帮你改动牌组，但每项服务都要收取代价。',
    act: 1,
    choices: [
      { text: '强化（升级一张牌，自行选择）', outcome: { description: '幽灵的手抚过牌面。', upgradeChosenCard: true } },
      { text: '移除（失去 5 点最大生命，移除一张牌，自行选择）', outcome: { description: '一张牌在你眼前化为灰烬。', maxHpChange: -5, removeCard: true } },
      { text: '转化（-60 金币，转化一张牌）', outcome: { description: '牌面扭曲成了另一个模样。', goldChange: -60, transformCard: true }, requires: { gold: 60 } },
      { text: '告辞', outcome: { description: '身影们同时点头。' } },
    ],
  },
  {
    id: 'a1_abandoned_camp',
    name: '废弃营地',
    flavor: '篝火还有余温，帐篷里却没有人。',
    description: '有人刚刚离开，而且走得很急。',
    act: 1,
    choices: [
      { text: '搜刮帐篷（获得 45 金币与 1 瓶药水）', outcome: { description: '你把能带走的都带走了。', goldChange: 45, addRandomPotion: true } },
      { text: '在火边休息（回复 20% 最大生命）', outcome: { description: '你靠着余温睡了一会儿。', hpChangePercent: 20 } },
      { text: '循着脚印追上去（进入战斗）', outcome: { description: '脚印尽头是一道转过身来的黑影。', enterCombat: true, combatEnemy: 'cultist' } },
    ],
  },
  {
    id: 'a1_old_soldier',
    name: '老兵',
    flavor: '一位断臂的老兵坐在石阶上磨刀。',
    description: '"教会你一点东西，总比我带进坟墓强。"',
    act: 1,
    choices: [
      { text: '接受指点（升级一张牌，自行选择）', outcome: { description: '他只看了一眼就指出了你的破绽。', upgradeChosenCard: true } },
      { text: '买下他的刀（-45 金币，获得 1 个遗物）', outcome: { description: '刀很旧，但握在手里很稳。', goldChange: -45, addRandomRelic: true }, requires: { gold: 45 } },
      { text: '和他喝一杯（最大生命 +4）', outcome: { description: '劣酒下肚，浑身发热。', maxHpChange: 4 } },
    ],
  },

  // ============================================================
  // 第二幕
  // ============================================================
  {
    id: 'a2_vampires',
    name: '吸血鬼',
    flavor: '三只苍白的生物从钟楼阴影中走出来。',
    description: '"把血给我们，我们就给你新的牙齿。"',
    act: 2,
    choices: [
      {
        text: '接受契约（失去 8 点最大生命，获得「迅捷打击」与 1 张随机卡牌）',
        outcome: { description: '你的犬齿变得又尖又长。', maxHpChange: -8, addCard: 'swift_strike', addRandomCard: true },
        requires: { hp: 20 },
      },
      { text: '拒绝并反抗（进入战斗）', outcome: { description: '它们嘶吼着扑了上来。', enterCombat: true, combatEnemy: 'blue_slaver' } },
      { text: '转身就跑', outcome: { description: '你跑得比想象中快。' } },
    ],
  },
  {
    id: 'a2_library',
    name: '远古图书馆',
    flavor: '书架高得望不到顶，尘埃在光柱里翻滚。',
    description: '这里的藏书可以让你变得更强大，也可以让你丢掉一些东西。',
    act: 2,
    choices: [
      { text: '阅读（-60 金币，升级一张牌，自行选择）', outcome: { description: '书页上写着你必须知道的东西。', goldChange: -60, upgradeChosenCard: true }, requires: { gold: 60 } },
      { text: '抄写（获得 1 张随机卡牌）', outcome: { description: '你抄下了一段有用的内容。', addRandomCard: true } },
      { text: '撕下一页带走（获得 1 张诅咒）', outcome: { description: '书本能记住是谁撕的。', becomeCurse: 'normality' } },
      { text: '只是看看', outcome: { description: '你什么也没带走。' } },
    ],
  },
  {
    id: 'a2_mask_merchant',
    name: '面具商人',
    flavor: '一张张面具悬挂在摊位上，每一张都微微侧着头。',
    description: '"面具不贵，只是戴上以后会有点吵。"',
    act: 2,
    choices: [
      { text: '买下面具（-75 金币，获得遗物「微笑面具」）', outcome: { description: '你把面具收了起来，它还在小声说话。', goldChange: -75, addRelic: 'smiling_mask' }, requires: { gold: 75 } },
      { text: '买下另一张（-140 金币，获得 1 个稀有遗物）', outcome: { description: '更贵的面具果然更安静一些。', goldChange: -140, addRandomRelic: true }, requires: { gold: 140 } },
      { text: '什么也不买', outcome: { description: '你注意到摊主自己没戴面具。' } },
    ],
  },
  {
    id: 'a2_arena',
    name: '角斗场',
    flavor: '沙地中央有一圈还没干的血迹，看台上坐满了沉默的观众。',
    description: '规则很简单：活下来，就有奖赏。',
    act: 2,
    choices: [
      { text: '上场（进入战斗）', outcome: { description: '铁门在你身后落了下来。', enterCombat: true, combatEnemy: 'gremlin_nob' } },
      { text: '押注自己（-50 金币，进入战斗）', outcome: { description: '赌注已经下好，你必须赢。', goldChange: -50, enterCombat: true, combatEnemy: 'green_louse' }, requires: { gold: 50 } },
      { text: '离场', outcome: { description: '观众发出了失望的嘘声。' } },
    ],
  },
  {
    id: 'a2_nest',
    name: '巨巢',
    flavor: '岩壁上挂着一个巨大的卵囊，里面有东西在蠕动。',
    description: '卵壳里有金属的反光。',
    act: 2,
    choices: [
      { text: '伸手去掏（获得 90 金币，受到 12 点伤害）', outcome: { description: '你被蜇了，但钱拿到了。', goldChange: 90, hpChange: -12 } },
      { text: '砸开卵囊（获得 1 个遗物，受到 6 点伤害）', outcome: { description: '卵液里裹着一件旧装备。', addRandomRelic: true, hpChange: -6 } },
      { text: '离开', outcome: { description: '你退出了这个房间。' } },
    ],
  },
  {
    id: 'a2_druggist',
    name: '药剂师',
    flavor: '一位戴着厚镜片的药剂师正在摇晃试管。',
    description: '"买一瓶吧，我保证不爆炸——今天。"',
    act: 2,
    choices: [
      { text: '买燃烧药剂（-50 金币，获得火焰药水）', outcome: { description: '瓶子烫得拿不住。', goldChange: -50, addPotion: 'fire_potion' }, requires: { gold: 50 } },
      { text: '买一瓶不明药剂（-35 金币，获得 1 瓶随机药水）', outcome: { description: '它的标签被撕掉了。', goldChange: -35, addRandomPotion: true }, requires: { gold: 35 } },
      { text: '帮他试药（获得 1 瓶药水，受到 10 点伤害）', outcome: { description: '你的舌头麻了半个时辰，但得到了一瓶药。', hpChange: -10, obtainPotion: true } },
      { text: '不买', outcome: { description: '药剂师耸了耸肩。' } },
    ],
  },
  {
    id: 'a2_forgotten_altar',
    name: '被遗忘的祭坛',
    flavor: '祭坛上摆着几件早已风化的供品。',
    description: '它似乎在等一个人来取走它们。',
    act: 2,
    choices: [
      { text: '取走供品（获得 1 个遗物，但遗物会损坏一件）', outcome: { description: '你拿走了一件，另一件在你手里碎成了粉末。', addRandomRelic: true, damageEquipment: true } },
      { text: '献上金币（-80 金币，最大生命 +8）', outcome: { description: '你的身体被重新塑形。', goldChange: -80, maxHpChange: 8 }, requires: { gold: 80 } },
      { text: '合掌退开', outcome: { description: '你没有打扰它。' } },
    ],
  },
  {
    id: 'a2_crypt',
    name: '地下墓穴',
    flavor: '一排排石棺整齐地嵌在墙里，其中一具没有盖子。',
    description: '空棺里铺着一层薄薄的灰。',
    act: 2,
    choices: [
      { text: '检查空棺（获得 1 张随机卡牌）', outcome: { description: '棺底刻着一段招式口诀。', addRandomCard: true } },
      { text: '撬开其他石棺（获得 120 金币，获得 1 张诅咒）', outcome: { description: '财宝和诅咒一起涌了出来。', goldChange: 120, becomeCurse: 'decay' } },
      { text: '在棺中睡一觉（回复 25% 最大生命）', outcome: { description: '你睡得很沉，也很冷。', hpChangePercent: 25 } },
      { text: '离开墓穴', outcome: { description: '你快步走了出去。' } },
    ],
  },
  {
    id: 'a2_witchs_hut',
    name: '女巫小屋',
    flavor: '屋里飘出草药和铁锈混在一起的味道。',
    description: '女巫正在熬一锅看起来很危险的东西。',
    act: 2,
    choices: [
      { text: '喝下药汤（回复 30% 最大生命，获得 1 张状态牌）', outcome: { description: '你浑身发热，脑子里嗡嗡作响。', hpChangePercent: 30, becomeStatus: 'wound' } },
      { text: '买下她的配方（-90 金币，升级一张牌，自行选择）', outcome: { description: '配方写在一张脏纸上，但确实有用。', goldChange: -90, upgradeChosenCard: true }, requires: { gold: 90 } },
      { text: '请她净化牌组（移除两张牌，自行选择）', outcome: { description: '她把两张牌丢进了锅里，锅子发出尖叫。', removeCards: 2 } },
    ],
  },
  {
    id: 'a2_coffin',
    name: '悬空的棺材',
    flavor: '一口棺材用铁链吊在通道正中，铁链已经锈得快断了。',
    description: '它挡住了你的路。',
    act: 2,
    choices: [
      { text: '砸开它（受到 10 点伤害，获得 1 个遗物）', outcome: { description: '棺材落地摔碎，里面掉出一件旧物。', hpChange: -10, addRandomRelic: true } },
      { text: '放下来仔细检查（获得 65 金币）', outcome: { description: '陪葬的金币还在。', goldChange: 65 } },
      { text: '从上面爬过去（获得 1 张随机卡牌）', outcome: { description: '棺盖上钉着一张牌。', addRandomCard: true } },
    ],
  },

  // ============================================================
  // 第三幕
  // ============================================================
  {
    id: 'a3_falling_altar',
    name: '坠落的祭坛',
    flavor: '一块巨大的石板从穹顶压下来，只差一线就砸到你。',
    description: '石板上刻着一行字：献出你所珍视的。',
    act: 3,
    choices: [
      { text: '献出金币（失去 150 金币，最大生命 +10）', outcome: { description: '石板缓缓升起。', goldChange: -150, maxHpChange: 10 }, requires: { gold: 150 } },
      { text: '献出一件遗物（失去一件遗物，最大生命 +12）', outcome: { description: '你的遗物被石板吞了进去。', damageEquipment: true, maxHpChange: 12 } },
      { text: '献出一张牌（移除一张牌，自行选择，最大生命 +6）', outcome: { description: '牌面在石板上燃尽。', removeCard: true, maxHpChange: 6 } },
      { text: '转身就跑', outcome: { description: '石板在你身后轰然落下。', hpChange: -6 } },
    ],
  },
  {
    id: 'a3_mind_bloom',
    name: '心灵绽放',
    flavor: '空气中飘着细小的孢子，吸进去以后脑子里开始有别人的声音。',
    description: '那些声音在向你索要一样东西。',
    act: 3,
    choices: [
      { text: '让它们进来（最大生命 +8，获得 1 张诅咒）', outcome: { description: '声音安静了，但它们留下了印记。', maxHpChange: 8, becomeCurse: 'normality' } },
      { text: '屏住呼吸冲过去（受到 14 点伤害）', outcome: { description: '你的肺在燃烧。', hpChange: -14 } },
      { text: '张开嘴大口吸入（获得 2 张随机卡牌，最大生命 -6）', outcome: { description: '你听到了很多东西。', addRandomCard: true, maxHpChange: -6 } },
    ],
  },
  {
    id: 'a3_twin_sentinels',
    name: '双生哨兵',
    flavor: '两尊金属雕像同时转动头颅，对准了你。',
    description: '它们的眼睛开始充能。',
    act: 3,
    choices: [
      { text: '正面突破（进入战斗）', outcome: { description: '雕像的眼睛亮到了极致。', enterCombat: true, combatEnemy: 'sentry' } },
      { text: '贴着墙溜过去（受到 9 点伤害，获得 55 金币）', outcome: { description: '你从充能光束下面滑了过去，还顺手捡了点东西。', hpChange: -9, goldChange: 55 } },
      { text: '拆解它们的核心（获得 1 个遗物，受到 12 点伤害）', outcome: { description: '核心还在发烫。', hpChange: -12, addRandomRelic: true } },
    ],
  },
  {
    id: 'a3_clockwork_merchant',
    name: '发条商人',
    flavor: '一个用齿轮驱动的小摊位正吱呀作响地朝你挪过来。',
    description: '摊主是个发条人偶，它的嘴一开一合："买…买…买…"',
    act: 3,
    choices: [
      { text: '买下纪念品（-120 金币，获得 1 个稀有遗物）', outcome: { description: '人偶把东西递给你，然后卡住了。', goldChange: -120, addRandomRelic: true }, requires: { gold: 120 } },
      { text: '买下它的备件（-60 金币，获得 1 个遗物）', outcome: { description: '零件上还沾着机油。', goldChange: -60, addRandomRelic: true }, requires: { gold: 60 } },
      { text: '拆了它（获得 100 金币，获得 1 张状态牌）', outcome: { description: '齿轮散了一地，有一枚卡进了你的包里。', goldChange: 100, becomeStatus: 'void' } },
    ],
  },
  {
    id: 'a3_dark_depths',
    name: '黑暗深渊',
    flavor: '脚下的路突然断开，下面是望不到底的黑色。',
    description: '对岸有一件东西在发光。',
    act: 3,
    choices: [
      { text: '跳过去（承受 50% 最大生命伤害，获得 1 个遗物）', outcome: { description: '你抓住了边缘，肋骨断了一根。', hpChangePercent: -50, addRandomRelic: true }, requires: { hp: 30 } },
      { text: '绕远路（获得 1 张随机卡牌）', outcome: { description: '绕路花了很多时间，但你捡到了一张牌。', addRandomCard: true } },
      { text: '原路返回（什么也不做）', outcome: { description: '发光的东西永远留在了对岸。' } },
    ],
  },
  {
    id: 'a3_prophecy',
    name: '先知的预感',
    flavor: '一个蒙着眼睛的人伸出手，掌心朝上。',
    description: '"我可以告诉你接下来会死在哪里。"',
    act: 3,
    choices: [
      { text: '听他说完（获得 1 个遗物，最大生命 -5）', outcome: { description: '他说的每个字都在消耗你。', addRandomRelic: true, maxHpChange: -5 } },
      { text: '请他指点招式（升级两张牌，自行选择）', outcome: { description: '他逐帧纠正了你的动作。', upgradeChosenCard: true } },
      { text: '拒绝（获得 40 金币）', outcome: { description: '他往你手里塞了几枚硬币，说这是封口费。', goldChange: 40 } },
    ],
  },
  {
    id: 'a3_time_mirror',
    name: '时空之镜',
    flavor: '镜子里站着一个和你一模一样的自己。',
    description: '它先动了一下。',
    act: 3,
    choices: [
      { text: '打碎镜子（进入战斗）', outcome: { description: '碎片里每一片都在动。', enterCombat: true, combatEnemy: 'lagavulin' } },
      { text: '和它对掌（获得 1 张随机卡牌，获得 1 张诅咒）', outcome: { description: '你感觉少了一部分自己。', addRandomCard: true, becomeCurse: 'parasite' } },
      { text: '把一张牌丢进去（转化一张牌）', outcome: { description: '牌进去以后，镜面波纹还在扩散。', transformCard: true } },
    ],
  },
  {
    id: 'a3_giant_mushroom',
    name: '巨型菌丝体',
    flavor: '一整面墙都是活着的菌丝，随你的心跳一起收缩。',
    description: '它在往外渗一种发光的汁液。',
    act: 3,
    choices: [
      { text: '喝下汁液（回复 35% 最大生命）', outcome: { description: '温热的液体流进胃里，你差点吐出来，但伤口合上了。', hpChangePercent: 35 } },
      { text: '割下菌块（最大生命 +7，获得 1 张状态牌）', outcome: { description: '你的皮肤下面开始有东西在动。', maxHpChange: 7, becomeStatus: 'wound' } },
      { text: '烧掉它（获得 1 个遗物，受到 15 点伤害）', outcome: { description: '菌丝尖叫着退去，露出墙里藏着的东西。', addRandomRelic: true, hpChange: -15 } },
    ],
  },
  {
    id: 'a3_feast',
    name: '亡者之宴',
    flavor: '长桌上摆满了丰盛的食物，桌边坐着一排沉默的食客。',
    description: '没有人抬头看你，但空位是给你留的。',
    act: 3,
    choices: [
      { text: '坐下一起吃（回复 40% 最大生命，获得 1 张诅咒）', outcome: { description: '食物很美味，你一直吃到撑。', hpChangePercent: 40, becomeCurse: 'decay' } },
      { text: '把食物收进背包（获得 2 瓶药水）', outcome: { description: '食客们没有反应。', obtainPotion: true, addRandomPotion: true } },
      { text: '推倒长桌（进入战斗）', outcome: { description: '所有头颅同时抬了起来。', enterCombat: true, combatEnemy: 'fungi_beast' } },
    ],
  },
  {
    id: 'a3_heart_corridor',
    name: '心之回廊',
    flavor: '两侧的墙壁里嵌满了缓慢搏动的心脏。',
    description: '每往前走一步，它们就跳得更快。',
    act: 3,
    choices: [
      { text: '快步通过（受到 18 点伤害）', outcome: { description: '你的心跳和墙壁同步了，非常痛。', hpChange: -18 } },
      { text: '献出一张牌（移除一张牌，自行选择）', outcome: { description: '一张牌被吸进了墙壁。', removeCard: true } },
      { text: '献出两件遗物（移除两件遗物，最大生命 +15）', outcome: { description: '你留下了两件东西，换回了一颗更强的心脏。', damageEquipment: true, maxHpChange: 15 } },
    ],
  },
  {
    id: 'a3_soul_altar',
    name: '灵魂祭坛',
    flavor: '祭坛上方悬浮着一团灰白色的雾。',
    description: '它认得你，虽然你们从未见过。',
    act: 3,
    choices: [
      { text: '献上鲜血（失去 6 点最大生命，获得 1 个稀有遗物）', outcome: { description: '雾变淡了一些。', maxHpChange: -6, addRandomRelic: true }, requires: { hp: 30 } },
      { text: '交出灵魂的一部分（获得 1 张随机卡牌，获得 1 张诅咒）', outcome: { description: '你感觉自己轻了一点。', addRandomCard: true, becomeCurse: 'injury' } },
      { text: '静静站着（获得 1 瓶随机药水）', outcome: { description: '雾凝成了一小瓶东西，落进你手里。', addRandomPotion: true } },
    ],
  },
];

export function getRandomEvent(rng?: { next: () => number }): GameEvent | undefined {
  if (EVENTS.length === 0) return undefined;
  const idx = rng
    ? Math.floor(rng.next() * EVENTS.length)
    : Math.floor(Math.random() * EVENTS.length);
  return EVENTS[idx];
}
