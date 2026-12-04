export interface TribeLevelRule {
  level: number;
  numberAr: string;
  title: string;
  pointsRequired: number;
  maxMembers: number;
  icon: string;
  accentColor: string;
  bonusDesc: string;
}

export const MAX_TRIBE_LEVEL = 5;

export const TRIBE_LEVEL_RULES: TribeLevelRule[] = [
  {
    level: 1,
    numberAr: '١',
    title: 'مستوى القبيلة الأول',
    pointsRequired: 100_000,
    maxMembers: 8,
    icon: '⚓',
    accentColor: '#ca8a04',
    bonusDesc: 'سعة التحالف ٨ أعضاء • الهدف المطلوب للترقية: 100,000 نقطة قوة.',
  },
  {
    level: 2,
    numberAr: '٢',
    title: 'مستوى القبيلة الثاني',
    pointsRequired: 200_000,
    maxMembers: 9,
    icon: '🌊',
    accentColor: '#38bdf8',
    bonusDesc: 'سعة التحالف ٩ أعضاء • الهدف المطلوب للترقية: 200,000 نقطة قوة.',
  },
  {
    level: 3,
    numberAr: '٣',
    title: 'مستوى القبيلة الثالث',
    pointsRequired: 300_000,
    maxMembers: 10,
    icon: '🛡️',
    accentColor: '#a855f7',
    bonusDesc: 'سعة التحالف ١٠ أعضاء • الهدف المطلوب للترقية: 300,000 نقطة قوة.',
  },
  {
    level: 4,
    numberAr: '٤',
    title: 'مستوى القبيلة الرابع',
    pointsRequired: 400_000,
    maxMembers: 11,
    icon: '⚔️',
    accentColor: '#06b6d4',
    bonusDesc: 'سعة التحالف ١١ عضواً • الهدف المطلوب للترقية: 400,000 نقطة قوة.',
  },
  {
    level: 5,
    numberAr: '٥',
    title: 'مستوى القبيلة الخامس',
    pointsRequired: 500_000,
    maxMembers: 12,
    icon: '👑',
    accentColor: '#eab308',
    bonusDesc: 'أقصى مستوى للقبيلة: سعة ١٢ عضواً • القوة المستهدفة 500,000 نقطة.',
  },
];

export const TRIBE_PVP_POINTS = {
  blackDeathNuke: 210,
  detonationMessage: 135,
  largeRocket: 10,
  mediumRocket: 5,
  smallRocket: 1,
} as const;

export const TRIBE_POINT_SOURCES: Array<{
  id: string;
  order: string;
  title: string;
  subtitle: string;
  icon: string;
}> = [
  {
    id: 'monster',
    order: '1-',
    title: 'مهاجمة وحش القبيلة',
    subtitle: 'تعاون مع أعضاء قبيلتك في مهاجمة وحش القبيلة لكسب نقاط قوة فورية ومكافآت القضاء عليه.',
    icon: '🐙',
  },
  {
    id: 'donate',
    order: '2-',
    title: 'تبرع بذهب للقبيلة',
    subtitle: 'كل ١ ذهب تتبرع به لخزينة القبيلة يضيف +١ نقطة مباشرة إلى قوة القبيلة.',
    icon: '🪙',
  },
  {
    id: 'pvp',
    order: '3-',
    title: 'مهاجمة لاعبين من خارج القبيلة (تبرعات القبيلة فقط)',
    subtitle: 'تُضاف هذه النقاط إلى تبرعات القبيلة فقط وليس لقوة القبيلة: قنبلة الموت الأسود (+210)، رسالة التفجير (+135)، صاروخ كبير (+10)، صاروخ متوسط (+5)، صاروخ صغير (+1).',
    icon: '⚔️',
  },
];

export const getTribeMaxMembers = (level: number = 1): number => {
  const safeLvl = Math.min(MAX_TRIBE_LEVEL, Math.max(1, Number(level) || 1));
  return 7 + safeLvl; // L1=8, L2=9, L3=10, L4=11, L5=12
};

export const getTribeLevelTarget = (level: number = 1): number => {
  const safeLvl = Math.min(MAX_TRIBE_LEVEL, Math.max(1, Number(level) || 1));
  return safeLvl * 100_000; // L1=100k, L2=200k, L3=300k, L4=400k, L5=500k
};

export const getTribeLevelFromPower = (power: number = 0): number => {
  const safePower = Math.max(0, Number(power) || 0);
  if (safePower >= 400_000) return 5;
  if (safePower >= 300_000) return 4;
  if (safePower >= 200_000) return 3;
  if (safePower >= 100_000) return 2;
  return 1;
};

export interface TribeMonsterAttackLog {
  id: string;
  attackerId: string;
  attackerName: string;
  damage: number;
  pointsEarned: number;
  weaponLabel: string;
  isKill?: boolean;
  time: string;
}

export interface TribeMonsterState {
  level: number;
  name: string;
  icon: string;
  hp: number;
  maxHp: number;
  defeatsCount: number;
  lastAttackAt?: string;
  lastAttackerName?: string;
  lastDamage?: number;
  attackLog?: TribeMonsterAttackLog[];
}

const MONSTER_ROSTER: Array<{ name: string; icon: string }> = [
  { name: 'كراكن الأعماق المظلمة', icon: '🐙' },
  { name: 'أفعى الخنادق السحيقة', icon: '🐍' },
  { name: 'قرش البحار المدرع', icon: '🦈' },
  { name: 'تنين المحيط الأسطوري', icon: '🐉' },
  { name: 'حبار العواصف العملاق', icon: '🦑' },
];

export const createTribeMonster = (monsterLevel: number = 1, defeatsCount: number = 0): TribeMonsterState => {
  const safeLvl = Math.max(1, Number(monsterLevel) || 1);
  const template = MONSTER_ROSTER[(safeLvl - 1) % MONSTER_ROSTER.length];
  const maxHp = 50_000 * safeLvl;
  return {
    level: safeLvl,
    name: template.name,
    icon: template.icon,
    hp: maxHp,
    maxHp,
    defeatsCount,
    attackLog: [],
  };
};

export const normalizeTribeMonster = (rawMonster: any): TribeMonsterState => {
  if (!rawMonster || typeof rawMonster !== 'object') {
    return createTribeMonster(1, 0);
  }
  const lvl = Math.max(1, Number(rawMonster.level) || 1);
  const template = MONSTER_ROSTER[(lvl - 1) % MONSTER_ROSTER.length];
  const maxHp = Math.max(10_000, Number(rawMonster.maxHp) || 50_000 * lvl);
  const hp = Math.max(0, Math.min(maxHp, typeof rawMonster.hp === 'number' ? rawMonster.hp : maxHp));
  return {
    level: lvl,
    name: rawMonster.name || template.name,
    icon: rawMonster.icon || template.icon,
    hp: hp === 0 ? maxHp : hp,
    maxHp,
    defeatsCount: Math.max(0, Number(rawMonster.defeatsCount) || 0),
    lastAttackAt: rawMonster.lastAttackAt,
    lastAttackerName: rawMonster.lastAttackerName,
    lastDamage: rawMonster.lastDamage,
    attackLog: Array.isArray(rawMonster.attackLog) ? rawMonster.attackLog.slice(0, 15) : [],
  };
};
