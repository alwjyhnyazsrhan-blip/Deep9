import React, { useCallback, useEffect, useRef, useState } from 'react';
import seaMonsterSpriteRaw from '../assets/images/sea_monster_sprite_1796418206033.jpg';
import seaMonsterWalkRaw from '../assets/images/sea_monster_walk_1796419184149.jpg';
import seaMonsterRoarRaw from '../assets/images/sea_monster_roar_1796419183833.jpg';
import seaMonsterStrikeRaw from '../assets/images/sea_monster_strike_1796419184674.jpg';
import tribeMonsterIconImg from '../assets/images/tribe_monster_icon_1796481600139.jpg';

const TRIBE_MONSTER_SPRITE_SRC = '/assets/aistudio/IMG-20261205-WA0016_a3267eb3.jpg';
import {
  FIXER_LARGE_ICON,
  FIXER_LEGENDARY_ICON,
  getShipMaxHeart,
  HarborThemeLayout,
  LUCK_PIRATE_ICON,
  normalizeShipEnergyToCargo,
  WEAPON_ATOMIC_BOMB_ICON,
  WEAPON_LARGE_MISSILE_ICON,
  WEAPON_MEDIA_BOMB_ICON,
  WEAPON_MEDIUM_MISSILE_ICON,
  WEAPON_SMALL_MISSILE_ICON,
} from '../data';
import {
  playAtomicBombDropSound,
  playAtomicBombExplosionSound,
  playLargeRocketExplosionSound,
  playLargeRocketIncomingSound,
  playMediaBombExplosionSound,
  playMediumRocketExplosionSound,
  playMediumRocketIncomingSound,
  playSmallRocketExplosionSound,
  playSmallRocketIncomingSound,
  playWaterPlungeSound,
} from '../utils/explosionSound';
import {
  removeDarkSkyAndCropMonster,
  removeWhiteBackground,
  useCutoutSpriteUrl,
  useMonsterCutoutUrl,
} from '../utils/transparentSprite';
import { MONSTER_WEAPON_CONTRIBUTION_POINTS } from '../utils/tribeProgression';
import { AtomicBombExplosion } from './AtomicBombExplosion';
import { LargeRocketExplosion } from './LargeRocketExplosion';
import { MediumRocketExplosion } from './MediumRocketExplosion';
import { AdBombStrike, FlyingNavalMissile } from './NavalRocketEffects';
import { SmallRocketExplosion } from './SmallRocketExplosion';

export type MonsterWeaponKey = 'smallRocket' | 'mediumRocket' | 'largeRocket' | 'adBomb' | 'atomicBomb';
export type MonsterActionState = 'idle' | 'walking' | 'windup' | 'strike' | 'dying';

export interface MonsterWeaponOption {
  key: MonsterWeaponKey;
  legacyKey: string;
  name: string;
  damage: number;
  icon: string;
  accent: string;
  border: string;
  bgGradient: string;
  flightMs: number;
}

export const MONSTER_WEAPON_OPTIONS: MonsterWeaponOption[] = [
  {
    key: 'smallRocket',
    legacyKey: 'small_missile',
    name: 'صاروخ صغير',
    damage: 1000,
    icon: WEAPON_SMALL_MISSILE_ICON,
    accent: '#fb923c',
    border: '#f97316',
    bgGradient: 'linear-gradient(180deg, rgba(124, 45, 18, 0.94) 0%, rgba(41, 15, 7, 0.97) 100%)',
    flightMs: 750,
  },
  {
    key: 'mediumRocket',
    legacyKey: 'medium_missile',
    name: 'صاروخ متوسط',
    damage: 5000,
    icon: WEAPON_MEDIUM_MISSILE_ICON,
    accent: '#fde047',
    border: '#eab308',
    bgGradient: 'linear-gradient(180deg, rgba(113, 63, 18, 0.94) 0%, rgba(42, 22, 6, 0.97) 100%)',
    flightMs: 900,
  },
  {
    key: 'largeRocket',
    legacyKey: 'large_missile',
    name: 'صاروخ كبير',
    damage: 10000,
    icon: WEAPON_LARGE_MISSILE_ICON,
    accent: '#38bdf8',
    border: '#0ea5e9',
    bgGradient: 'linear-gradient(180deg, rgba(12, 74, 110, 0.94) 0%, rgba(7, 30, 52, 0.97) 100%)',
    flightMs: 1200,
  },
  {
    key: 'adBomb',
    legacyKey: 'emp_bomb',
    name: 'رسالة التفجير',
    damage: 45000,
    icon: WEAPON_MEDIA_BOMB_ICON,
    accent: '#4ade80',
    border: '#22c55e',
    bgGradient: 'linear-gradient(180deg, rgba(20, 83, 45, 0.94) 0%, rgba(7, 34, 18, 0.97) 100%)',
    flightMs: 850,
  },
  {
    key: 'atomicBomb',
    legacyKey: 'nuke_bomb',
    name: 'الموت الأسود',
    damage: 70000,
    icon: WEAPON_ATOMIC_BOMB_ICON,
    accent: '#f87171',
    border: '#ef4444',
    bgGradient: 'linear-gradient(180deg, rgba(127, 29, 29, 0.94) 0%, rgba(45, 10, 10, 0.97) 100%)',
    flightMs: 1350,
  },
];

export const TRIBE_RAID_GROUP_REWARDS = [
  { key: 'atomicBomb', label: 'قنبلة الموت الأسود', qty: 1, icon: WEAPON_ATOMIC_BOMB_ICON, accent: '#f87171' },
  { key: 'adBomb', label: 'رسالة التفجير', qty: 1, icon: WEAPON_MEDIA_BOMB_ICON, accent: '#4ade80' },
  { key: 'fixer_epic', label: 'مصلح يصلح كل السفن', qty: 1, icon: FIXER_LEGENDARY_ICON, accent: '#facc15' },
  { key: 'fixer_lg', label: 'مصلح كبير', qty: 1, icon: FIXER_LARGE_ICON, accent: '#38bdf8' },
  { key: 'luck', label: 'حظ', qty: 1, icon: LUCK_PIRATE_ICON, accent: '#a7f3d0' },
] as const;

export interface MonsterWeaponVisualEffect {
  id: number;
  weaponKey: MonsterWeaponKey;
  phase: 'flying' | 'impact';
  targetX: string;
  targetY: string;
  surfaceY: string;
  damage: number;
  accent: string;
}

export interface MonsterHitPopup {
  id: number;
  damage: number;
  accent: string;
  offsetX: number;
}

export interface MonsterShipStrikeState {
  id: number;
  shipId: string;
  shipName: string;
  shipX: number;
  shipY: number;
  damage: number;
  shipDestroyed: boolean;
}

export interface MonsterRewards {
  gold: number;
  gems: number;
  exp: number;
}

export interface UseDeepSeaMonsterBattleParams {
  isOpen: boolean;
  onClose: () => void;
  shipsRef: React.MutableRefObject<any[]>;
  setShips: React.Dispatch<React.SetStateAction<any[]>>;
  weapons: Record<string, number>;
  setWeapons: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  ownHarborLayout: HarborThemeLayout;
  monsterLevel: number;
  portDestroyed: boolean;
  onMonsterDefeated: (defeatedLevel: number, rewards: MonsterRewards, didKillLocally?: boolean) => void;
  onAllShipsDestroyed: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  tribeId?: string;
  onWeaponConsumed?: (info: {
    weaponKey: MonsterWeaponKey;
    legacyKey: string;
    nextWeapons: Record<string, number>;
  }) => void;
  onMonsterWeaponContribution?: (info: {
    weaponKey: MonsterWeaponKey;
    weaponName: string;
    damage: number;
    pointsEarned: number;
    isKill: boolean;
  }) => void;
  onMonsterStrike?: (strike: MonsterShipStrikeState) => void;
  sharedMonster?: { level: number; hp: number; maxHp: number } | null;
  hasTribe?: boolean;
  onSoloAttackPerformed?: () => void;
  canAttackMonsterToday?: () => boolean;
  isTribeRaid?: boolean;
}

export const getMonsterWeaponQty = (
  weapons: Record<string, number> | undefined | null,
  key: MonsterWeaponKey,
  legacyKey: string
): number => {
  if (!weapons) return 0;
  const primary = Number(weapons[key]);
  const legacy = Number(weapons[legacyKey]);
  if (Number.isFinite(primary) && primary > 0) return primary;
  if (Number.isFinite(legacy) && legacy > 0) return legacy;
  return Number.isFinite(primary) ? Math.max(0, primary) : Number.isFinite(legacy) ? Math.max(0, legacy) : 0;
};

const parsePercent = (val: string | number | undefined, fallback: number): number => {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseFloat(val);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
};

export function useDeepSeaMonsterBattle({
  isOpen,
  onClose,
  shipsRef,
  setShips,
  weapons,
  setWeapons,
  ownHarborLayout,
  monsterLevel,
  portDestroyed,
  onMonsterDefeated,
  onAllShipsDestroyed,
  showToast,
  tribeId,
  hasTribe,
  onWeaponConsumed,
  onMonsterWeaponContribution,
  onMonsterStrike,
  onSoloAttackPerformed,
  canAttackMonsterToday,
  sharedMonster = null,
  isTribeRaid = false,
}: UseDeepSeaMonsterBattleParams) {
  // Snapshot the active encounter level ONLY when the battle opens so defeating
  // the monster and incrementing monsterLevel in parent never respawns a new boss mid-victory.
  const [encounterLevel, setEncounterLevel] = useState<number>(monsterLevel);
  const maxHp = 1_100_000;

  const [monsterHp, setMonsterHp] = useState<number>(maxHp);
  const [battleOutcome, setBattleOutcome] = useState<'active' | 'victory' | 'defeat'>('active');
  const [showOutcomeModal, setShowOutcomeModal] = useState<boolean>(false);
  // Spawn from the open sea on the right, facing left (-1) toward the ships' front bows
  const [monsterPos, setMonsterPos] = useState<{ x: number; y: number }>({ x: 84, y: 58 });
  const [monsterFacing, setMonsterFacing] = useState<1 | -1>(-1);
  const [monsterAction, setMonsterAction] = useState<MonsterActionState>('idle');
  const [isMonsterShaking, setIsMonsterShaking] = useState<boolean>(false);
  const [monsterHitPopups, setMonsterHitPopups] = useState<MonsterHitPopup[]>([]);
  const [monsterStrike, setMonsterStrike] = useState<MonsterShipStrikeState | null>(null);
  const [weaponEffects, setWeaponEffects] = useState<MonsterWeaponVisualEffect[]>([]);
  const [lastRewards, setLastRewards] = useState<MonsterRewards | null>(null);
  const [sessionTribePoints, setSessionTribePoints] = useState<number>(0);
  const [playerAttackCount, setPlayerAttackCount] = useState<number>(0);

  const prevIsOpenRef = useRef<boolean>(false);
  const encounterLevelRef = useRef<number>(monsterLevel);
  const monsterHpRef = useRef<number>(maxHp);
  const battleOutcomeRef = useRef<'active' | 'victory' | 'defeat'>('active');
  const monsterPosRef = useRef<{ x: number; y: number }>({ x: 84, y: 58 });
  const strikeIndexRef = useRef<number>(0);
  const attackLockRef = useRef<number>(0);
  const holdMoveUntilRef = useRef<number>(0);
  const playerAttackCountRef = useRef<number>(0);
  const pendingTimersRef = useRef<number[]>([]);
  const effectSeqRef = useRef<number>(1);
  const tribeIdRef = useRef<string>(tribeId || '');
  tribeIdRef.current = tribeId || '';
  const weaponsRef = useRef<Record<string, number>>(weapons || {});
  useEffect(() => {
    weaponsRef.current = weapons || {};
  }, [weapons]);
  const onMonsterDefeatedRef = useRef(onMonsterDefeated);
  onMonsterDefeatedRef.current = onMonsterDefeated;
  const onAllShipsDestroyedRef = useRef(onAllShipsDestroyed);
  onAllShipsDestroyedRef.current = onAllShipsDestroyed;
  const onWeaponConsumedRef = useRef(onWeaponConsumed);
  onWeaponConsumedRef.current = onWeaponConsumed;
  const onMonsterWeaponContributionRef = useRef(onMonsterWeaponContribution);
  onMonsterWeaponContributionRef.current = onMonsterWeaponContribution;
  const onMonsterStrikeRef = useRef(onMonsterStrike);
  onMonsterStrikeRef.current = onMonsterStrike;
  const onSoloAttackPerformedRef = useRef(onSoloAttackPerformed);
  onSoloAttackPerformedRef.current = onSoloAttackPerformed;
  const canAttackMonsterTodayRef = useRef(canAttackMonsterToday);
  canAttackMonsterTodayRef.current = canAttackMonsterToday;
  const hasFiredInCurrentBattleRef = useRef<boolean>(false);
  const hasTribeRef = useRef(hasTribe);
  hasTribeRef.current = hasTribe;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isTribeRaidRef = useRef<boolean>(isTribeRaid);
  isTribeRaidRef.current = isTribeRaid;

  // Preload & process all 4 Deep Sea Monster poses plus the Tribe Monster cutout so battle entry has 0ms lag
  useEffect(() => {
    [seaMonsterSpriteRaw, seaMonsterWalkRaw, seaMonsterRoarRaw, seaMonsterStrikeRaw].forEach((src) => {
      void removeWhiteBackground(src).then((cutout) => {
        const img = new Image();
        img.src = cutout;
      });
    });
    void removeDarkSkyAndCropMonster(TRIBE_MONSTER_SPRITE_SRC).then((cutout) => {
      const img = new Image();
      img.src = cutout;
    });
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      pendingTimersRef.current = pendingTimersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    pendingTimersRef.current.push(id);
    return id;
  }, []);

  const clearAllScheduledTimers = useCallback(() => {
    pendingTimersRef.current.forEach((id) => window.clearTimeout(id));
    pendingTimersRef.current = [];
  }, []);

  // Only initialize/reset when `isOpen` transitions false -> true (or closes true -> false)
  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (!isOpen) {
      clearAllScheduledTimers();
      battleOutcomeRef.current = 'active';
      setWeaponEffects([]);
      setMonsterHitPopups([]);
      setMonsterStrike(null);
      setMonsterAction('idle');
      setIsMonsterShaking(false);
      setShowOutcomeModal(false);
      setSessionTribePoints(0);
      playerAttackCountRef.current = 0;
      setPlayerAttackCount(0);
      hasFiredInCurrentBattleRef.current = false;
      return;
    }

    if (!wasOpen && isOpen) {
      clearAllScheduledTimers();
      hasFiredInCurrentBattleRef.current = false;
      const activeLevel = sharedMonster ? sharedMonster.level : monsterLevel;
      encounterLevelRef.current = activeLevel;
      setEncounterLevel(activeLevel);

      const nextMax = sharedMonster && sharedMonster.hp > 0 ? Math.min(1_100_000, sharedMonster.hp) : 1_100_000;
      monsterHpRef.current = nextMax;
      setMonsterHp(nextMax);
      battleOutcomeRef.current = 'active';
      setBattleOutcome('active');
      setShowOutcomeModal(false);

      const startPos = { x: 84, y: 58 };
      monsterPosRef.current = startPos;
      setMonsterPos(startPos);
      setMonsterFacing(-1);
      setMonsterAction('idle');
      setIsMonsterShaking(false);
      setMonsterHitPopups([]);
      setMonsterStrike(null);
      setWeaponEffects([]);
      setLastRewards(null);
      setSessionTribePoints(0);
      playerAttackCountRef.current = 0;
      setPlayerAttackCount(0);
      strikeIndexRef.current = 0;
      holdMoveUntilRef.current = 0;

      // Dramatic water surge when emerging from the deep ocean in front of the harbor
      playWaterPlungeSound();
      window.dispatchEvent(
        new CustomEvent('spawn-pirate-particles', {
          detail: { x: startPos.x, y: startPos.y + 4, type: 'water-splash', count: 28 },
        })
      );
    }
  }, [isOpen, monsterLevel, sharedMonster, clearAllScheduledTimers]);

  // Keep open Harbor Deep Sea Monster HP/level synchronized with shared Tribe Monster state
  useEffect(() => {
    if (!isOpen || !sharedMonster || battleOutcome !== 'active' || battleOutcomeRef.current !== 'active') return;

    if (sharedMonster.level > encounterLevelRef.current) {
      battleOutcomeRef.current = 'victory';
      setBattleOutcome('victory');
      monsterHpRef.current = 0;
      setMonsterHp(0);
      setMonsterAction('dying');
      setMonsterStrike(null);
      playWaterPlungeSound();
      const pos = monsterPosRef.current;
      window.dispatchEvent(
        new CustomEvent('spawn-pirate-particles', {
          detail: { x: pos.x, y: pos.y + 4, type: 'water-splash', count: 36 },
        })
      );
      const defeatedLvl = encounterLevelRef.current;
      const rewards: MonsterRewards = {
        gold: 0,
        gems: 0,
        exp: 500 * defeatedLvl,
      };
      setLastRewards(rewards);
      onMonsterDefeatedRef.current(defeatedLvl, rewards, false);
      scheduleTimer(() => {
        setShowOutcomeModal(true);
      }, 1250);
      return;
    }

    if (sharedMonster.level === encounterLevelRef.current && sharedMonster.hp < monsterHpRef.current) {
      monsterHpRef.current = sharedMonster.hp;
      setMonsterHp(sharedMonster.hp);
    }
  }, [isOpen, battleOutcome, sharedMonster, scheduleTimer]);

  // Real-time in-harbor walking + wind-up + hand-claw strike loop (starts ONLY after player lands 2 attacks!)
  useEffect(() => {
    if (!isOpen || portDestroyed || battleOutcome !== 'active' || playerAttackCount < 2) return;

    let cancelled = false;
    let cycleTimeoutId: number | null = null;

    // Ships are anchored by top-left corner (`left`, `top`) with ~22% horizontal span and ~22% height.
    // Front bow is at `left + 20%`, hull waterline center is at `top + 11%`.
    const getShipBowCoords = (ship: any) => {
      const dock = ownHarborLayout.docks[ship.id] || { l: ship.left, t: ship.top };
      const fish = ownHarborLayout.fishSpots[ship.id] || { l: ship.left, t: ship.top };
      const leftStr = ship.moving ? ship.left : (ship.status === 'fishing' ? fish.l : dock.l);
      const topStr = ship.moving ? ship.top : (ship.status === 'fishing' ? fish.t : dock.t);
      const baseLeft = parsePercent(leftStr, 42);
      const baseTop = parsePercent(topStr, 52);
      const facingLeft = typeof ship.scaleX === 'number' && ship.scaleX < 0;
      return {
        bowX: facingLeft ? baseLeft + 4 : baseLeft + 20,
        hullY: baseTop + 11,
      };
    };

    const runCycle = () => {
      if (cancelled || battleOutcomeRef.current !== 'active' || monsterHpRef.current <= 0) return;

      const currentShips = shipsRef.current || [];
      const activeIndices: number[] = [];
      currentShips.forEach((s: any, idx: number) => {
        if (s?.exists === false) return;
        const norm = normalizeShipEnergyToCargo(s, false);
        const maxH = getShipMaxHeart(norm);
        const curH = typeof norm.heart === 'number' ? Math.min(norm.heart, maxH) : maxH;
        if (curH > 0) activeIndices.push(idx);
      });

      if (activeIndices.length === 0) {
        battleOutcomeRef.current = 'defeat';
        setBattleOutcome('defeat');
        onAllShipsDestroyedRef.current();
        return;
      }

      const pickPos = strikeIndexRef.current % activeIndices.length;
      const targetIdx = activeIndices[pickPos];
      const chosenShip = normalizeShipEnergyToCargo(currentShips[targetIdx], false);
      const chosenId = chosenShip.id || `s${targetIdx + 1}`;
      const bow = getShipBowCoords(chosenShip);

      // Always approach from the sea IN FRONT of the ship's bow (right of the bow, facing left = -1)
      const desiredX = Math.max(44, Math.min(86, bow.bowX + 9));
      const desiredY = Math.max(38, Math.min(84, bow.hullY + 2));
      const now = Date.now();
      const isHeldByIncomingWeapon = now < holdMoveUntilRef.current;

      const executeHandStrike = (shipIndex: number, expectedShipId: string) => {
        if (cancelled || battleOutcomeRef.current !== 'active' || monsterHpRef.current <= 0) return;

        // Phase 1: Roaring wind-up raising both giant clawed arms overhead (380ms)
        setMonsterFacing(-1);
        setMonsterAction('windup');
        playWaterPlungeSound();

        cycleTimeoutId = window.setTimeout(() => {
          if (cancelled || battleOutcomeRef.current !== 'active' || monsterHpRef.current <= 0) return;

          const liveShips = shipsRef.current || [];
          let liveIdx = liveShips.findIndex((s: any) => s?.exists !== false && s?.id === expectedShipId);
          if (liveIdx < 0) liveIdx = shipIndex;
          const rawTarget = liveShips[liveIdx];
          if (!rawTarget || rawTarget.exists === false) {
            setMonsterAction('idle');
            cycleTimeoutId = window.setTimeout(runCycle, 450);
            return;
          }

          const normTarget = normalizeShipEnergyToCargo(rawTarget, false);
          const shipMaxH = getShipMaxHeart(normTarget);
          const curH = typeof normTarget.heart === 'number' ? Math.min(normTarget.heart, shipMaxH) : shipMaxH;
          if (curH <= 0) {
            setMonsterAction('idle');
            strikeIndexRef.current += 1;
            cycleTimeoutId = window.setTimeout(runCycle, 400);
            return;
          }

          const strikeDamage = isTribeRaidRef.current ? 5_000 : 10_000;
          const newHeart = Math.max(0, curH - strikeDamage);
          const shipDestroyed = newHeart <= 0;

          const updatedShips = liveShips.map((s: any, idx: number) => {
            const norm = normalizeShipEnergyToCargo(s, false);
            const mH = getShipMaxHeart(norm);
            if (idx === liveIdx) {
              return {
                ...norm,
                maxHeart: mH,
                heart: newHeart,
                energySyncedToCargo: true,
                ...(shipDestroyed ? { moving: false, status: 'docked' } : {}),
              };
            }
            return norm;
          });

          shipsRef.current = updatedShips;
          setShips(updatedShips);

          const freshBow = getShipBowCoords(normTarget);
          setMonsterFacing(freshBow.bowX <= monsterPosRef.current.x ? -1 : 1);
          // Phase 2: Aggressive two-handed claw slam directly onto the ship's bow!
          const strikePayload: MonsterShipStrikeState = {
            id: Date.now(),
            shipId: normTarget.id || expectedShipId,
            shipName: normTarget.name || `سفينة #${liveIdx + 1}`,
            shipX: freshBow.bowX,
            shipY: freshBow.hullY,
            damage: strikeDamage,
            shipDestroyed,
          };
          setMonsterAction('strike');
          setMonsterStrike(strikePayload);
          onMonsterStrikeRef.current?.(strikePayload);

          playMediumRocketExplosionSound();

          // Real ocean spray & impact explosion particles right on the ship's bow
          window.dispatchEvent(
            new CustomEvent('spawn-pirate-particles', {
              detail: { x: freshBow.bowX, y: freshBow.hullY + 2, type: 'water-splash', count: 24 },
            })
          );
          window.dispatchEvent(
            new CustomEvent('spawn-pirate-particles', {
              detail: {
                x: freshBow.bowX,
                y: freshBow.hullY - 1,
                type: shipDestroyed ? 'destroy' : 'explosion',
                count: shipDestroyed ? 32 : 20,
              },
            })
          );

          scheduleTimer(() => {
            if (!cancelled && battleOutcomeRef.current === 'active') {
              setMonsterAction('idle');
            }
          }, 560);

          scheduleTimer(() => {
            if (!cancelled) {
              setMonsterStrike((prev) => (prev && prev.shipId === (normTarget.id || expectedShipId) ? null : prev));
            }
          }, 1500);

          const anyRemainingAlive = updatedShips.some(
            (s: any) => s?.exists !== false && typeof s.heart === 'number' && s.heart > 0
          );
          if (!anyRemainingAlive) {
            battleOutcomeRef.current = 'defeat';
            setBattleOutcome('defeat');
            onAllShipsDestroyedRef.current();
            return;
          }

          strikeIndexRef.current += 1;
          cycleTimeoutId = window.setTimeout(runCycle, 1550);
        }, 380);
      };

      const distance = Math.hypot(desiredX - monsterPosRef.current.x, desiredY - monsterPosRef.current.y);
      if (!isHeldByIncomingWeapon && distance > 2) {
        // Sprite base faces RIGHT (+1), so moving/facing LEFT toward the ship uses -1
        setMonsterFacing(desiredX <= monsterPosRef.current.x ? -1 : 1);
        setMonsterAction('walking');
        monsterPosRef.current = { x: desiredX, y: desiredY };
        setMonsterPos({ x: desiredX, y: desiredY });

        window.dispatchEvent(
          new CustomEvent('spawn-pirate-particles', {
            detail: { x: desiredX, y: desiredY + 4, type: 'water-splash', count: 16 },
          })
        );

        cycleTimeoutId = window.setTimeout(() => {
          if (cancelled || battleOutcomeRef.current !== 'active') return;
          executeHandStrike(targetIdx, chosenId);
        }, 980);
      } else {
        setMonsterFacing(-1);
        cycleTimeoutId = window.setTimeout(() => {
          if (cancelled || battleOutcomeRef.current !== 'active') return;
          executeHandStrike(targetIdx, chosenId);
        }, 420);
      }
    };

    cycleTimeoutId = window.setTimeout(runCycle, 350);

    return () => {
      cancelled = true;
      if (cycleTimeoutId !== null) window.clearTimeout(cycleTimeoutId);
    };
  }, [isOpen, portDestroyed, battleOutcome, playerAttackCount, ownHarborLayout, shipsRef, setShips, scheduleTimer]);

  // If the monster destroys all of the player's ships, sink and vanish from the harbor cleanly
  useEffect(() => {
    if (!isOpen || battleOutcome !== 'defeat') return;

    const sinkTimer = window.setTimeout(() => {
      setMonsterAction('dying');
      setMonsterStrike(null);
      playWaterPlungeSound();
      const pos = monsterPosRef.current;
      window.dispatchEvent(
        new CustomEvent('spawn-pirate-particles', {
          detail: { x: pos.x, y: pos.y + 4, type: 'water-splash', count: 34 },
        })
      );
    }, 380);

    const closeTimer = window.setTimeout(() => {
      onCloseRef.current();
    }, 1500);

    return () => {
      window.clearTimeout(sinkTimer);
      window.clearTimeout(closeTimer);
    };
  }, [isOpen, battleOutcome]);

  const applyWeaponDamageToMonster = useCallback(
    (weapon: MonsterWeaponOption) => {
      if (battleOutcomeRef.current !== 'active' || monsterHpRef.current <= 0) return;

      const popupId = effectSeqRef.current++;
      setIsMonsterShaking(true);
      setMonsterHitPopups((prev) => [
        ...prev.slice(-4),
        {
          id: popupId,
          damage: weapon.damage,
          accent: weapon.accent,
          offsetX: Math.round((Math.random() - 0.5) * 70),
        },
      ]);

      scheduleTimer(() => setIsMonsterShaking(false), 380);
      scheduleTimer(() => {
        setMonsterHitPopups((prev) => prev.filter((p) => p.id !== popupId));
      }, 1050);

      const pos = monsterPosRef.current;
      window.dispatchEvent(
        new CustomEvent('spawn-pirate-particles', {
          detail: {
            x: pos.x,
            y: pos.y,
            type: weapon.damage >= 10_000 ? 'destroy' : 'explosion',
            count: weapon.damage >= 45_000 ? 34 : 20,
          },
        })
      );

      const prevHp = monsterHpRef.current;
      const actualDamage = Math.min(prevHp, weapon.damage);
      const nextHp = Math.max(0, prevHp - weapon.damage);
      monsterHpRef.current = nextHp;
      setMonsterHp(nextHp);

      const nextAttackCount = playerAttackCountRef.current + 1;
      playerAttackCountRef.current = nextAttackCount;
      setPlayerAttackCount(nextAttackCount);

      const isKill = nextHp <= 0;
      if ((tribeIdRef.current || '').trim()) {
        const pts = MONSTER_WEAPON_CONTRIBUTION_POINTS[weapon.key] || 0;
        if (pts > 0) {
          setSessionTribePoints((prev) => prev + pts);
          onMonsterWeaponContributionRef.current?.({
            weaponKey: weapon.key,
            weaponName: weapon.name,
            damage: actualDamage,
            pointsEarned: pts,
            isKill,
          });
        }
      }

      if (isKill) {
        // Kill monster permanently for this encounter: stop all attacks, sink & vanish!
        battleOutcomeRef.current = 'victory';
        setBattleOutcome('victory');
        setMonsterAction('dying');
        setMonsterStrike(null);
        playWaterPlungeSound();
        window.dispatchEvent(
          new CustomEvent('spawn-pirate-particles', {
            detail: { x: pos.x, y: pos.y + 4, type: 'water-splash', count: 36 },
          })
        );

        const defeatedLvl = encounterLevelRef.current;
        const rewards: MonsterRewards = {
          gold: 0,
          gems: 0,
          exp: 500 * defeatedLvl,
        };
        setLastRewards(rewards);
        onMonsterDefeatedRef.current(defeatedLvl, rewards, true);
        scheduleTimer(() => {
          setShowOutcomeModal(true);
        }, 1250);
      }
    },
    [scheduleTimer]
  );

  const handleFireWeapon = useCallback(
    (weapon: MonsterWeaponOption) => {
      const activeTribeId = (tribeIdRef.current || '').trim();
      if (!activeTribeId && !hasTribeRef.current) {
        showToast('⚠️ لا يمكن مواجهة أو مهاجمة وحش الأعماق إلا إذا كنت منضماً إلى قبيلة!', 'warning');
        return;
      }

      if (battleOutcomeRef.current !== 'active' || monsterHpRef.current <= 0) return;

      if (!hasFiredInCurrentBattleRef.current && canAttackMonsterTodayRef.current && !canAttackMonsterTodayRef.current()) {
        onCloseRef.current?.();
        return;
      }

      const now = Date.now();
      if (now - attackLockRef.current < 180) return;
      attackLockRef.current = now;

      const liveWeapons = weaponsRef.current || {};
      const currentQty = getMonsterWeaponQty(liveWeapons, weapon.key, weapon.legacyKey);

      if (currentQty <= 0) {
        showToast(`❌ لا تملك ${weapon.name} في مخزنك! يمكنك شراؤه من المتجر.`, 'error');
        return;
      }

      const nextQty = Math.max(0, currentQty - 1);
      const nextWeapons: Record<string, number> = {
        ...liveWeapons,
        [weapon.key]: nextQty,
        ...(liveWeapons[weapon.legacyKey] !== undefined ? { [weapon.legacyKey]: nextQty } : {}),
      };
      weaponsRef.current = nextWeapons;
      setWeapons(nextWeapons);
      onWeaponConsumedRef.current?.({
        weaponKey: weapon.key,
        legacyKey: weapon.legacyKey,
        nextWeapons,
      });
      hasFiredInCurrentBattleRef.current = true;
      onSoloAttackPerformedRef.current?.();

      holdMoveUntilRef.current = Math.max(holdMoveUntilRef.current, now + weapon.flightMs + 260);

      const curPos = monsterPosRef.current;
      const targetX = `${curPos.x.toFixed(1)}%`;
      const targetY = `${Math.max(22, curPos.y - 3).toFixed(1)}%`;
      const surfaceY = `${Math.max(18, curPos.y - 12).toFixed(1)}%`;
      const effectId = effectSeqRef.current++;

      setWeaponEffects((prev) => [
        ...prev,
        {
          id: effectId,
          weaponKey: weapon.key,
          phase: 'flying',
          targetX,
          targetY,
          surfaceY,
          damage: weapon.damage,
          accent: weapon.accent,
        },
      ]);

      if (weapon.key === 'smallRocket') {
        playSmallRocketIncomingSound();
        scheduleTimer(() => {
          playSmallRocketExplosionSound();
          setWeaponEffects((prev) =>
            prev.map((eff) => (eff.id === effectId ? { ...eff, phase: 'impact' } : eff))
          );
          applyWeaponDamageToMonster(weapon);
        }, weapon.flightMs);
      } else if (weapon.key === 'mediumRocket') {
        playMediumRocketIncomingSound();
        scheduleTimer(() => {
          playMediumRocketExplosionSound();
          setWeaponEffects((prev) =>
            prev.map((eff) => (eff.id === effectId ? { ...eff, phase: 'impact' } : eff))
          );
          applyWeaponDamageToMonster(weapon);
        }, weapon.flightMs);
      } else if (weapon.key === 'largeRocket') {
        playLargeRocketIncomingSound();
        scheduleTimer(() => {
          playLargeRocketExplosionSound();
          setWeaponEffects((prev) =>
            prev.map((eff) => (eff.id === effectId ? { ...eff, phase: 'impact' } : eff))
          );
          applyWeaponDamageToMonster(weapon);
        }, weapon.flightMs);
      } else if (weapon.key === 'atomicBomb') {
        playAtomicBombDropSound();
      }
    },
    [setWeapons, showToast, scheduleTimer, applyWeaponDamageToMonster]
  );

  const handleDetonateWeaponEffect = useCallback(
    (effectId: number, weaponKey: MonsterWeaponKey) => {
      const weapon = MONSTER_WEAPON_OPTIONS.find((w) => w.key === weaponKey);
      if (!weapon) return;
      if (weaponKey === 'adBomb') {
        playMediaBombExplosionSound();
      } else if (weaponKey === 'atomicBomb') {
        playAtomicBombExplosionSound();
      }
      setWeaponEffects((prev) =>
        prev.map((eff) => (eff.id === effectId ? { ...eff, phase: 'impact' } : eff))
      );
      applyWeaponDamageToMonster(weapon);
    },
    [applyWeaponDamageToMonster]
  );

  const handleRemoveWeaponEffect = useCallback((effectId: number) => {
    setWeaponEffects((prev) => prev.filter((eff) => eff.id !== effectId));
  }, []);

  const monsterHpPct = monsterHp <= 0 ? 0 : Math.max(2, Math.min(100, Math.round((monsterHp / maxHp) * 100)));

  return {
    isOpen,
    onClose,
    monsterLevel: encounterLevel,
    monsterHp,
    maxHp,
    monsterHpPct,
    battleOutcome,
    showOutcomeModal,
    monsterPos,
    monsterFacing,
    monsterAction,
    isMonsterShaking,
    monsterHitPopups,
    monsterStrike,
    weaponEffects,
    lastRewards,
    weapons,
    hasTribe: Boolean((tribeId || '').trim()),
    sessionTribePoints,
    playerAttackCount,
    handleFireWeapon,
    handleDetonateWeaponEffect,
    handleRemoveWeaponEffect,
  };
}

interface DeepSeaMonsterMapSpriteProps {
  isOpen: boolean;
  monsterLevel: number;
  monsterHp: number;
  maxHp: number;
  monsterHpPct: number;
  battleOutcome: 'active' | 'victory' | 'defeat';
  monsterPos: { x: number; y: number };
  monsterFacing: 1 | -1;
  monsterAction: MonsterActionState;
  isMonsterShaking: boolean;
  monsterHitPopups: MonsterHitPopup[];
  monsterStrike: MonsterShipStrikeState | null;
  isTribeRaid?: boolean;
}

export const DeepSeaMonsterMapSprite: React.FC<DeepSeaMonsterMapSpriteProps> = ({
  isOpen,
  monsterLevel,
  monsterHp,
  maxHp,
  monsterHpPct,
  battleOutcome,
  monsterPos,
  monsterFacing,
  monsterAction,
  isMonsterShaking,
  monsterHitPopups,
  monsterStrike,
  isTribeRaid = false,
}) => {
  const idleUrl = useCutoutSpriteUrl(seaMonsterSpriteRaw);
  const walkUrl = useCutoutSpriteUrl(seaMonsterWalkRaw);
  const roarUrl = useCutoutSpriteUrl(seaMonsterRoarRaw);
  const strikeUrl = useCutoutSpriteUrl(seaMonsterStrikeRaw);
  const tribeMonsterUrl = useMonsterCutoutUrl(TRIBE_MONSTER_SPRITE_SRC);

  if (!isOpen) return null;

  const isDefeated = battleOutcome === 'victory' || monsterHp <= 0 || monsterAction === 'dying';
  const currentPoseUrl = isTribeRaid
    ? tribeMonsterUrl
    : monsterAction === 'walking'
    ? walkUrl
    : monsterAction === 'windup'
    ? roarUrl
    : monsterAction === 'strike'
    ? strikeUrl
    : idleUrl;

  const lungeOffsetPx =
    monsterAction === 'strike'
      ? monsterFacing === -1
        ? -54
        : 54
      : monsterAction === 'windup'
      ? monsterFacing === -1
        ? 14
        : -14
      : 0;

  return (
    <>
      <style>{`
        @keyframes sea-monster-idle-bob {
          0%, 100% { transform: translateY(0px) rotate(-1deg) scale(1); }
          50% { transform: translateY(-9px) rotate(1.5deg) scale(1.03); }
        }
        @keyframes sea-monster-walk-stride {
          0% { transform: translateY(0px) rotate(-3deg) scale(1.02); }
          25% { transform: translateY(-14px) rotate(2.5deg) scale(1.05); }
          50% { transform: translateY(2px) rotate(4deg) scale(1.01); }
          75% { transform: translateY(-12px) rotate(-2.5deg) scale(1.05); }
          100% { transform: translateY(0px) rotate(-3deg) scale(1.02); }
        }
        @keyframes sea-monster-windup-roar {
          0% { transform: translateY(0px) scale(1); }
          60% { transform: translateY(-16px) rotate(-6deg) scale(1.09); }
          100% { transform: translateY(-12px) rotate(-5deg) scale(1.08); }
        }
        @keyframes sea-monster-hand-slam {
          0% { transform: translateY(-12px) rotate(-5deg) scale(1.1); }
          45% { transform: translateY(10px) rotate(12deg) scale(1.16); }
          100% { transform: translateY(2px) rotate(6deg) scale(1.08); }
        }
        @keyframes sea-monster-hit-shake {
          0%, 100% { transform: translate(0, 0) scale(1); }
          20% { transform: translate(-12px, 5px) scale(0.94); }
          45% { transform: translate(11px, -6px) scale(0.97); }
          70% { transform: translate(-8px, 4px) scale(0.95); }
        }
        @keyframes sea-monster-dmg-float {
          0% { opacity: 0; transform: translate(-50%, 10px) scale(0.65); }
          18% { opacity: 1; transform: translate(-50%, -12px) scale(1.14); }
          80% { opacity: 1; transform: translate(-50%, -44px) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -66px) scale(0.92); }
        }
        @keyframes sea-monster-ripple {
          0% { transform: translate(-50%, -50%) scale(0.72); opacity: 0.88; }
          100% { transform: translate(-50%, -50%) scale(1.42); opacity: 0; }
        }
        @keyframes ship-claw-slash {
          0% { opacity: 0; transform: translate(-50%, -50%) scale(0.45) rotate(-18deg); }
          25% { opacity: 1; transform: translate(-50%, -50%) scale(1.28) rotate(4deg); }
          100% { opacity: 0; transform: translate(-50%, -68%) scale(1.38) rotate(10deg); }
        }
      `}</style>

      {/* Live Sea Monster In Front of the Ships (zIndex: 20 > .ship zIndex: 12) */}
      <div
        style={{
          position: 'absolute',
          left: `${monsterPos.x}%`,
          top: `${monsterPos.y}%`,
          transform: isDefeated
            ? 'translate(-50%, 18%) scale(0.35)'
            : `translate(calc(-50% + ${lungeOffsetPx}px), -60%)`,
          opacity: isDefeated ? 0 : 1,
          transition: isDefeated
            ? 'transform 0.95s ease-in, opacity 0.9s ease-in'
            : 'left 0.98s ease-in-out, top 0.98s ease-in-out, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
          zIndex: 20,
          pointerEvents: 'none',
          width: isTribeRaid ? '285px' : '275px',
          height: isTribeRaid ? '295px' : '275px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Churning ocean water ring around monster base */}
        {!isDefeated && (
          <>
            <div
              style={{
                position: 'absolute',
                left: '50%',
                bottom: '16px',
                width: '220px',
                height: '60px',
                borderRadius: '50%',
                border: '3px solid rgba(125, 211, 252, 0.78)',
                background: 'radial-gradient(ellipse at center, rgba(56, 189, 248, 0.4) 0%, transparent 72%)',
                animation: 'sea-monster-ripple 1.4s ease-out infinite',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: '50%',
                bottom: '16px',
                width: '185px',
                height: '48px',
                borderRadius: '50%',
                border: '2.5px solid rgba(255, 255, 255, 0.68)',
                animation: 'sea-monster-ripple 1.4s ease-out 0.6s infinite',
                pointerEvents: 'none',
              }}
            />
          </>
        )}

        {/* Floating Mini Boss Name + HP Bar Above Monster Head */}
        {!isDefeated && (
          <div
            dir="rtl"
            style={{
              position: 'absolute',
              top: '-24px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: '205px',
              background: 'rgba(6, 13, 28, 0.92)',
              border: '2px solid #38bdf8',
              borderRadius: '12px',
              padding: '4px 8px',
              boxShadow: '0 6px 16px rgba(0, 0, 0, 0.85)',
              zIndex: 5,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                fontWeight: '900',
                color: '#fde047',
                marginBottom: '3px',
                fontFamily: 'Cairo, sans-serif',
              }}
            >
              <span>{isTribeRaid ? `🔱 وحش القبيلة (م.${monsterLevel})` : `🌊 وحش الأعماق (م.${monsterLevel})`}</span>
              <span style={{ color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>
                {monsterHpPct}%
              </span>
            </div>
            <div
              style={{
                width: '100%',
                height: '8px',
                borderRadius: '999px',
                background: '#090d16',
                border: '1px solid rgba(248, 113, 113, 0.75)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${monsterHpPct}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background: 'linear-gradient(90deg, #dc2626 0%, #f97316 55%, #facc15 100%)',
                  transition: 'width 0.25s ease',
                }}
              />
            </div>
            <div
              style={{
                textAlign: 'center',
                fontSize: '10.5px',
                fontWeight: '800',
                color: '#e2e8f0',
                marginTop: '2px',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              ❤️ {monsterHp.toLocaleString('en-US')} / {maxHp.toLocaleString('en-US')}
            </div>
          </div>
        )}

        {/* Monster Facing Wrapper (scaleX(-1) faces LEFT directly at the ships' bows) */}
        <div
          style={{
            width: '100%',
            height: '100%',
            transform: `scaleX(${monsterFacing})`,
            transition: 'transform 0.2s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: isTribeRaid ? '275px' : '265px',
              height: isTribeRaid ? '285px' : '265px',
              animation: isMonsterShaking
                ? 'sea-monster-hit-shake 0.35s ease-in-out'
                : monsterAction === 'walking'
                ? 'sea-monster-walk-stride 0.68s ease-in-out infinite'
                : monsterAction === 'windup'
                ? 'sea-monster-windup-roar 0.38s ease-out forwards'
                : monsterAction === 'strike'
                ? 'sea-monster-hand-slam 0.45s cubic-bezier(0.22, 1, 0.36, 1) forwards'
                : 'sea-monster-idle-bob 2s ease-in-out infinite',
              filter: isMonsterShaking
                ? 'brightness(1.6) saturate(1.45) drop-shadow(0 0 24px rgba(249, 115, 22, 0.95))'
                : monsterAction === 'strike' || monsterAction === 'windup'
                ? 'drop-shadow(0 0 24px rgba(239, 68, 68, 0.92)) drop-shadow(0 16px 18px rgba(0, 0, 0, 0.8))'
                : 'drop-shadow(0 0 16px rgba(56, 189, 248, 0.7)) drop-shadow(0 14px 16px rgba(0, 0, 0, 0.72))',
            }}
          >
            <img
              src={currentPoseUrl}
              alt={isTribeRaid ? 'وحش القبيلة' : 'وحش الأعماق'}
              width={isTribeRaid ? 275 : 265}
              height={isTribeRaid ? 285 : 265}
              draggable={false}
              referrerPolicy="no-referrer"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                display: 'block',
                userSelect: 'none',
              }}
            />
          </div>
        </div>

        {/* Floating Damage Popups Rising Off the Monster */}
        {monsterHitPopups.map((popup) => (
          <div
            key={popup.id}
            style={{
              position: 'absolute',
              left: `calc(50% + ${popup.offsetX}px)`,
              top: '20%',
              zIndex: 25,
              color: popup.accent,
              fontFamily: 'Cairo, sans-serif',
              fontSize: '30px',
              fontWeight: '900',
              textShadow: '0 3px 10px rgba(0,0,0,0.95), 0 0 16px rgba(0,0,0,0.9)',
              whiteSpace: 'nowrap',
              animation: 'sea-monster-dmg-float 1.05s ease-out forwards',
              pointerEvents: 'none',
            }}
          >
            -{popup.damage.toLocaleString('en-US')} 💥
          </div>
        ))}
      </div>

      {/* Physical Double-Claw Strike Slash & Floating Damage Directly on the Ship Bow */}
      {monsterStrike && !isDefeated && (
        <div
          key={`ship-strike-${monsterStrike.id}`}
          style={{
            position: 'absolute',
            left: `${monsterStrike.shipX}%`,
            top: `${monsterStrike.shipY}%`,
            transform: 'translate(-50%, -50%)',
            zIndex: 24,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <svg
            viewBox="0 0 140 140"
            width="135"
            height="135"
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              animation: 'ship-claw-slash 0.68s ease-out forwards',
              filter: 'drop-shadow(0 0 14px rgba(239, 68, 68, 0.98))',
            }}
          >
            <path d="M 18,22 Q 66,52 118,98" stroke="#fef08a" strokeWidth="8" strokeLinecap="round" fill="none" />
            <path d="M 32,12 Q 80,44 128,84" stroke="#ef4444" strokeWidth="7" strokeLinecap="round" fill="none" />
            <path d="M 10,44 Q 58,74 106,114" stroke="#38bdf8" strokeWidth="6" strokeLinecap="round" fill="none" />
            <path d="M 118,20 Q 72,60 22,102" stroke="#fca5a5" strokeWidth="6" strokeLinecap="round" fill="none" />
          </svg>
          <div
            style={{
              background: 'linear-gradient(135deg, rgba(185, 28, 28, 0.96), rgba(127, 29, 29, 0.96))',
              border: '2px solid #fecaca',
              borderRadius: '14px',
              padding: '4px 12px',
              color: '#ffffff',
              fontFamily: 'Cairo, sans-serif',
              fontSize: '18px',
              fontWeight: '900',
              whiteSpace: 'nowrap',
              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.85)',
              animation: 'sea-monster-dmg-float 1.25s ease-out forwards',
            }}
          >
            {monsterStrike.shipDestroyed
              ? `🔥 تحطمت ${monsterStrike.shipName}! (-${monsterStrike.damage.toLocaleString('en-US')})`
              : `-${monsterStrike.damage.toLocaleString('en-US')} 💥`}
          </div>
        </div>
      )}
    </>
  );
};

interface DeepSeaMonsterWeaponsOverlayProps {
  weaponEffects: MonsterWeaponVisualEffect[];
  onDetonateEffect: (effectId: number, weaponKey: MonsterWeaponKey) => void;
  onRemoveEffect: (effectId: number) => void;
}

export const DeepSeaMonsterWeaponsOverlay: React.FC<DeepSeaMonsterWeaponsOverlayProps> = ({
  weaponEffects,
  onDetonateEffect,
  onRemoveEffect,
}) => {
  if (weaponEffects.length === 0) return null;

  return (
    <div
      className="harbor-combat-layer"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        minWidth: '1024px',
        height: 'calc(100dvh - var(--bottom-nav-height))',
        zIndex: 95,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      {weaponEffects.map((eff) => {
        if (eff.weaponKey === 'smallRocket') {
          return eff.phase === 'flying' ? (
            <FlyingNavalMissile key={eff.id} tier="small" targetX={eff.targetX} targetY={eff.targetY} />
          ) : (
            <SmallRocketExplosion
              key={eff.id}
              x={eff.targetX}
              y={eff.targetY}
              damage={eff.damage}
              onComplete={() => onRemoveEffect(eff.id)}
            />
          );
        }

        if (eff.weaponKey === 'mediumRocket') {
          return eff.phase === 'flying' ? (
            <FlyingNavalMissile key={eff.id} tier="medium" targetX={eff.targetX} targetY={eff.targetY} />
          ) : (
            <MediumRocketExplosion
              key={eff.id}
              x={eff.targetX}
              y={eff.targetY}
              damage={eff.damage}
              onComplete={() => onRemoveEffect(eff.id)}
            />
          );
        }

        if (eff.weaponKey === 'largeRocket') {
          return eff.phase === 'flying' ? (
            <FlyingNavalMissile key={eff.id} tier="large" targetX={eff.targetX} targetY={eff.targetY} />
          ) : (
            <LargeRocketExplosion
              key={eff.id}
              x={eff.targetX}
              y={eff.targetY}
              damage={eff.damage}
              onComplete={() => onRemoveEffect(eff.id)}
            />
          );
        }

        if (eff.weaponKey === 'adBomb') {
          return (
            <AdBombStrike
              key={eff.id}
              x={eff.targetX}
              y={eff.targetY}
              onDetonate={() => onDetonateEffect(eff.id, 'adBomb')}
              onComplete={() => onRemoveEffect(eff.id)}
            />
          );
        }

        return (
          <AtomicBombExplosion
            key={eff.id}
            x={eff.targetX}
            surfaceY={eff.surfaceY}
            depthY={eff.targetY}
            onDetonate={() => onDetonateEffect(eff.id, 'atomicBomb')}
            onComplete={() => onRemoveEffect(eff.id)}
          />
        );
      })}
    </div>
  );
};

interface DeepSeaMonsterHudProps {
  isOpen: boolean;
  onClose: () => void;
  monsterLevel: number;
  monsterHp: number;
  maxHp: number;
  monsterHpPct: number;
  battleOutcome: 'active' | 'victory' | 'defeat';
  showOutcomeModal: boolean;
  monsterStrike: MonsterShipStrikeState | null;
  lastRewards: MonsterRewards | null;
  weapons: Record<string, number>;
  onFireWeapon: (weapon: MonsterWeaponOption) => void;
  hasTribe?: boolean;
  sessionTribePoints?: number;
  playerAttackCount?: number;
  isTribeRaid?: boolean;
}

export const DeepSeaMonsterHud: React.FC<DeepSeaMonsterHudProps> = ({
  isOpen,
  onClose,
  monsterLevel,
  monsterHp,
  maxHp,
  monsterHpPct,
  battleOutcome,
  showOutcomeModal,
  monsterStrike,
  lastRewards,
  weapons,
  onFireWeapon,
  hasTribe = false,
  sessionTribePoints = 0,
  playerAttackCount = 0,
  isTribeRaid = false,
}) => {
  if (!isOpen) return null;

  return (
    <div
      dir="rtl"
      style={{
        position: 'fixed',
        inset: 0,
        bottom: 'var(--bottom-nav-height)',
        zIndex: 70,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '10px 18px',
        paddingTop: 'calc(min(24vw, 15.5dvh) + 8px)',
        fontFamily: 'Cairo, sans-serif',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Compact Boss Bar Floating Cleanly Above the Open Harbor */}
      <div
        style={{
          pointerEvents: 'auto',
          width: '100%',
          maxWidth: '780px',
          margin: '0 auto',
          background: 'linear-gradient(180deg, rgba(10, 20, 40, 0.92) 0%, rgba(6, 12, 26, 0.95) 100%)',
          border: '2px solid #38bdf8',
          borderRadius: '16px',
          padding: '8px 14px',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.78), 0 0 18px rgba(56, 189, 248, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <img
              src={isTribeRaid ? tribeMonsterIconImg : '/assets/aistudio/IMG-20261204-WA0006_6d62ba68.jpg'}
              alt={isTribeRaid ? 'وحش القبيلة' : 'وحش الأعماق'}
              width={40}
              height={40}
              referrerPolicy="no-referrer"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                border: '2px solid #facc15',
                objectFit: 'cover',
                flexShrink: 0,
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '20px', fontWeight: '900', color: '#fde047', lineHeight: 1.15 }}>
                {isTribeRaid ? `وحش القبيلة في الميناء • المستوى ${monsterLevel}` : `وحش الأعماق في الميناء • المستوى ${monsterLevel}`}
              </div>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: '800',
                  color: monsterStrike ? '#fca5a5' : '#7dd3fc',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {battleOutcome === 'victory'
                  ? `🏆 انتصار ساحق! تم القضاء على ${isTribeRaid ? 'وحش القبيلة' : 'وحش الأعماق'}!`
                  : battleOutcome === 'defeat'
                  ? `💀 تحطمت جميع السفن — يختفي ${isTribeRaid ? 'وحش القبيلة' : 'وحش الأعماق'} في البحر!`
                  : monsterStrike
                  ? `🌊 يضرب الوحش [${monsterStrike.shipName}] بيديه (-${monsterStrike.damage.toLocaleString('en-US')})!`
                  : '⚔️ يتقدم الوحش أمام سفنك ويهاجمها — اقصفه بالأسلحة من الأسفل!'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              border: '2px solid #f87171',
              background: 'linear-gradient(180deg, #b91c1c 0%, #7f1d1d 100%)',
              color: '#ffffff',
              fontFamily: 'inherit',
              fontSize: '17px',
              fontWeight: '900',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {battleOutcome === 'victory' ? 'إغلاق ✕' : 'انسحاب ✕'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              flex: 1,
              height: '14px',
              borderRadius: '999px',
              background: '#090d16',
              border: '1.5px solid #ef4444',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${monsterHpPct}%`,
                height: '100%',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, #dc2626 0%, #f97316 55%, #facc15 100%)',
                transition: 'width 0.25s ease',
              }}
            />
          </div>
          <span
            style={{
              fontSize: '15px',
              fontWeight: '900',
              color: '#ffffff',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            ❤️ {monsterHp.toLocaleString('en-US')} / {maxHp.toLocaleString('en-US')}
          </span>
        </div>

        {hasTribe && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(14, 116, 144, 0.22)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '10px',
              padding: '3px 10px',
              fontSize: '13px',
              fontWeight: '900',
              color: '#a5f3fc',
            }}
          >
            <span>🛡️ مساهمتك الشخصية للقبيلة (حسب سلاحك فقط):</span>
            <span style={{ color: '#fde047', fontVariantNumeric: 'tabular-nums' }}>
              +{sessionTribePoints.toLocaleString('en-US')} نقطة تبرع
            </span>
          </div>
        )}
      </div>

      {/* Bottom Weapon Arsenal Bar Floating Above Bottom Nav */}
      {battleOutcome === 'active' && (
        <div
          style={{
            pointerEvents: 'auto',
            width: '100%',
            maxWidth: '780px',
            margin: '0 auto',
            background: 'linear-gradient(180deg, rgba(11, 19, 36, 0.92) 0%, rgba(6, 10, 20, 0.96) 100%)',
            border: '2px solid #ca8a04',
            borderRadius: '16px',
            padding: '8px 10px',
            boxShadow: '0 8px 26px rgba(0, 0, 0, 0.88)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: '900', color: '#fef08a', textAlign: 'center' }}>
            {isTribeRaid
              ? '🎯 اضغط على السلاح لإسقاطه وتفجيره على وحش القبيلة مباشرة'
              : '🎯 اضغط على السلاح لإسقاطه وتفجيره على وحش الأعماق مباشرة'}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
              gap: '7px',
            }}
          >
            {MONSTER_WEAPON_OPTIONS.map((w) => {
              const qty = getMonsterWeaponQty(weapons, w.key, w.legacyKey);
              const isDisabled = qty <= 0;
              const tribePts = MONSTER_WEAPON_CONTRIBUTION_POINTS[w.key] || 0;
              return (
                <button
                  key={w.key}
                  type="button"
                  onClick={() => onFireWeapon(w)}
                  style={{
                    background: w.bgGradient,
                    border: `2px solid ${qty > 0 ? w.border : '#475569'}`,
                    borderRadius: '12px',
                    padding: '6px 4px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '3px',
                    cursor: 'pointer',
                    opacity: isDisabled ? 0.52 : 1,
                    boxShadow: qty > 0 ? `0 4px 12px rgba(0,0,0,0.6), 0 0 10px ${w.border}44` : 'none',
                    transition: 'transform 0.14s ease',
                    fontFamily: 'inherit',
                  }}
                >
                  <img
                    src={w.icon}
                    alt={w.name}
                    width={42}
                    height={42}
                    referrerPolicy="no-referrer"
                    style={{ width: '42px', height: '42px', objectFit: 'contain' }}
                  />
                  <div style={{ fontSize: '13.5px', fontWeight: '900', color: '#ffffff', lineHeight: 1.1 }}>
                    {w.name}
                  </div>
                  <div style={{ fontSize: '12.5px', fontWeight: '900', color: w.accent }}>
                    -{w.damage.toLocaleString('en-US')} 💥
                  </div>
                  {hasTribe && (
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: '900',
                        color: '#bae6fd',
                        background: 'rgba(14, 116, 144, 0.35)',
                        border: '1px solid rgba(56, 189, 248, 0.45)',
                        borderRadius: '6px',
                        padding: '0 5px',
                      }}
                    >
                      +{tribePts} قبيلة
                    </div>
                  )}
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: '900',
                      color: qty > 0 ? '#dcfce7' : '#fca5a5',
                      background: qty > 0 ? 'rgba(22, 163, 74, 0.35)' : 'rgba(127, 29, 29, 0.45)',
                      border: `1px solid ${qty > 0 ? '#4ade80' : '#ef4444'}`,
                      borderRadius: '8px',
                      padding: '1px 7px',
                    }}
                  >
                    {qty.toLocaleString('en-US')}x
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Victory / Defeat Result Modal Shown After Final Explosion */}
      {showOutcomeModal && battleOutcome !== 'active' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 16, 0.72)',
            backdropFilter: 'blur(3px)',
            WebkitBackdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            pointerEvents: 'auto',
            zIndex: 110,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '520px',
              background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.98) 0%, rgba(7, 13, 28, 0.99) 100%)',
              border: battleOutcome === 'victory' ? '3px solid #4ade80' : '3px solid #ef4444',
              borderRadius: '22px',
              padding: '24px 20px',
              textAlign: 'center',
              boxShadow: '0 16px 48px rgba(0, 0, 0, 0.92)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            {battleOutcome === 'victory' ? (
              <>
                <div style={{ fontSize: isTribeRaid ? '26px' : '30px', fontWeight: '900', color: '#fde047' }}>
                  {isTribeRaid
                    ? `🏆 تم القضاء على وحش القبيلة في النفير الجماعي (المستوى ${monsterLevel})!`
                    : `🏆 تم القضاء على وحش الأعماق (المستوى ${monsterLevel})!`}
                </div>
                {lastRewards && lastRewards.exp > 0 && (
                  <div style={{ fontSize: '18px', fontWeight: '900', color: '#86efac' }}>
                    نقاط الخبرة: +{lastRewards.exp.toLocaleString('en-US')} XP
                  </div>
                )}
                {isTribeRaid && (
                  <div
                    style={{
                      width: '100%',
                      background: 'rgba(15, 23, 42, 0.85)',
                      border: '1.5px solid rgba(250, 204, 21, 0.55)',
                      borderRadius: '14px',
                      padding: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: '900', color: '#bae6fd' }}>
                      🛡️ حصل كل عضو في القبيلة على مكافأة النفير الجماعي:
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        gap: '8px',
                      }}
                    >
                      {TRIBE_RAID_GROUP_REWARDS.map((rew, idx) => (
                        <div
                          key={rew.key}
                          style={{
                            gridColumn: idx === TRIBE_RAID_GROUP_REWARDS.length - 1 ? '1 / -1' : undefined,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '7px 10px',
                            borderRadius: '10px',
                            background: 'rgba(30, 41, 59, 0.9)',
                            border: `1.5px solid ${rew.accent}66`,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                            <img
                              src={rew.icon}
                              alt={rew.label}
                              width={28}
                              height={28}
                              referrerPolicy="no-referrer"
                              style={{ width: '28px', height: '28px', objectFit: 'contain', flexShrink: 0 }}
                            />
                            <span style={{ fontSize: '14px', fontWeight: '900', color: '#f8fafc' }}>
                              {rew.label}
                            </span>
                          </div>
                          <span style={{ fontSize: '15px', fontWeight: '900', color: rew.accent, flexShrink: 0 }}>
                            ×{rew.qty}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    marginTop: '6px',
                    padding: '10px 26px',
                    borderRadius: '12px',
                    border: '2px solid #86efac',
                    background: 'linear-gradient(180deg, #16a34a 0%, #15803d 100%)',
                    color: '#ffffff',
                    fontFamily: 'inherit',
                    fontSize: '20px',
                    fontWeight: '900',
                    cursor: 'pointer',
                  }}
                >
                  ⚓ العودة للميناء
                </button>
              </>
            ) : (
              <>
                <div style={{ fontSize: '28px', fontWeight: '900', color: '#fca5a5' }}>
                  {isTribeRaid
                    ? '💀 دمر وحش القبيلة جميع سفن أسطولك!'
                    : '💀 دمر وحش الأعماق جميع سفن أسطولك!'}
                </div>
                <div style={{ fontSize: '18px', fontWeight: '800', color: '#e2e8f0' }}>
                  عد إلى الميناء وقم بإصلاح السفن من ورشة الصيانة ثم واجه الوحش مجدداً.
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    marginTop: '6px',
                    padding: '10px 26px',
                    borderRadius: '12px',
                    border: '2px solid #fca5a5',
                    background: 'linear-gradient(180deg, #dc2626 0%, #991b1b 100%)',
                    color: '#ffffff',
                    fontFamily: 'inherit',
                    fontSize: '20px',
                    fontWeight: '900',
                    cursor: 'pointer',
                  }}
                >
                  🔧 العودة للميناء وإصلاح السفن
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
