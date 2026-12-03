import { CatalogImage, prepareCatalogImages } from './CatalogImage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Text, TextInput } from './typography';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  CaseBattleFormat,
  CaseBattleMode,
  CaseContainer,
  InventoryItem,
  RARITIES,
  ThemeMode,
} from '../types/cs2';
import { INITIAL_CASES as CS2_CASES, rollSkinFromCase } from '../data/cs2Database';
import { playClickSound, playDropSound, playTickSound } from '../utils/soundManager';
import { THEMES } from './LiquidGlassUI';

export interface BattleScenario {
  name: string;
  caseIds: string[];
  format: CaseBattleFormat;
  mode: CaseBattleMode;
  fast: boolean;
}

export interface BattleRecord extends BattleScenario {
  ruleExplanation?: string;
  id: string;
  date: number;
  cost: number;
  participants: BattleParticipant[];
  summary: { playerWon: boolean; title: string; subtitle: string };
}

interface CaseBattleArenaProps {
  history: BattleRecord[];
  scenarios: BattleScenario[];
  onSaveScenario: (scenario: BattleScenario) => void;
  balance: number;
  themeMode: ThemeMode;
  defaultFastSpin: boolean;
  onSaveBattle: (cost: number, bonus: number, items: InventoryItem[], won: boolean, record: BattleRecord) => Promise<boolean>;
  onNotify: (
    title: string,
    message: string,
    type?: 'error' | 'warning' | 'success' | 'info' | 'reward'
  ) => void;
  onBack: () => void;
}

interface BattleParticipant {
  id: string;
  name: string;
  isPlayer: boolean;
  team: 'A' | 'B' | 'C';
  drops: InventoryItem[];
  totalValue: number;
  lastDropValue: number;
}

const BOT_NAMES = [
  'Vector', 'Frost', 'Quartz', 'Atlas', 'Pixel', 'Nova', 'Echo', 'Rook',
  'Delta', 'Orbit', 'Slate', 'Spark', 'Cinder', 'Drift', 'Kite', 'Sable',
  'Mica', 'Flint', 'Cipher', 'Glint', 'Moss', 'Sonic', 'Vale', 'Onyx',
];

function participantScore(participant: BattleParticipant, mode: CaseBattleMode) {
  if (mode === 'terminal') return participant.lastDropValue;
  if (mode === 'clutch') return Math.max(0, ...participant.drops.map((item) => item.price));
  return participant.totalValue;
}
const REEL_VISIBLE_TILES = 3;
const ROOM_FORMATS: CaseBattleFormat[] = ['1v1', '1v1v1', '2v2'];
const ROOM_MODES: CaseBattleMode[] = ['normal', 'clutch', 'terminal', 'reverse', 'shared'];
const ROOM_TIERS = [
  { min: 0, max: 999.99, count: 3 },
  { min: 1000, max: 1999.99, count: 5 },
  { min: 2000, max: 2999.99, count: 5 },
  { min: 10000, max: 19999.99, count: 4 },
];
const ROOM_OPTIONS = ROOM_TIERS.map(({ min, max }) => CS2_CASES.flatMap((container) =>
  Array.from({ length: 50 }, (_, index) => ({
    container,
    rounds: index + 1,
    cost: Math.round(container.price * 100) * (index + 1) / 100,
  })).filter(({ cost }) => cost >= min && cost <= max)
));

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function createBotRoom(tier: number) {
  const options = ROOM_OPTIONS[tier];
  const roundLimit = Math.min(...options.map(({ rounds }) => rounds)) + 8;
  const option = pickRandom(options.filter(({ rounds }) => rounds <= roundLimit));
  return {
    tier,
    host: pickRandom(BOT_NAMES),
    format: pickRandom(ROOM_FORMATS),
    mode: pickRandom(ROOM_MODES),
    cases: Array.from({ length: option.rounds }, () => option.container),
    cost: option.cost,
    expiresAt: Date.now() + 25000 + Math.random() * 65000,
  };
}

const BATTLE_MODES: {
  id: CaseBattleMode;
  title: string;
  desc: string;
}[] = [
  {
    id: 'normal',
    title: 'Обычный',
    desc: 'Побеждает сторона с наибольшей общей стоимостью предметов за все раунды.',
  },
  {
    id: 'clutch',
    title: 'Клатч',
    desc: 'Побеждает сторона, которой выпал самый дорогой отдельный предмет.',
  },
  {
    id: 'terminal',
    title: 'Терминал',
    desc: 'Исход всей битвы решает только ПОСЛЕДНИЙ открытый кейс.',
  },
  {
    id: 'reverse',
    title: 'Реверс',
    desc: 'Побеждает участник, выбивший самый ДЕШЁВЫЙ дроп (меньше сумма — победа).',
  },
  {
    id: 'shared',
    title: 'Общий',
    desc: 'Общая стоимость всех выбитых скинов делится поровну между участниками.',
  },
];

export const CaseBattleArena: React.FC<CaseBattleArenaProps> = ({
  balance,
  themeMode,
  defaultFastSpin,
  onSaveBattle,
  history,
  scenarios,
  onSaveScenario,
  onNotify,
  onBack,
}) => {
  const theme = THEMES[themeMode] || THEMES.obsidian;
  const { width: viewportWidth } = useWindowDimensions();
  const wideLobby = viewportWidth >= 1050;

  const [mode, setMode] = useState<CaseBattleMode>('normal');
  const [format, setFormat] = useState<CaseBattleFormat>('1v1');
  const [fastBattle, setFastBattle] = useState<boolean>(defaultFastSpin);
  const [scenarioName, setScenarioName] = useState('');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [stage, setStage] = useState<'lobby' | 'setup' | 'review'>('lobby');
  const [minimumPrice, setMinimumPrice] = useState('');
  const [maximumPrice, setMaximumPrice] = useState('');
  const [roomFormat, setRoomFormat] = useState<CaseBattleFormat | null>(null);
  const [roomRounds, setRoomRounds] = useState<number | null>(null);
  const [priceAscending, setPriceAscending] = useState(true);
  const [roomHost, setRoomHost] = useState<string | null>(null);
  const [botRooms, setBotRooms] = useState(() => ROOM_TIERS.flatMap(
    ({ count }, tier) => Array.from({ length: ROOM_OPTIONS[tier].length ? count : 0 }, () => createBotRoom(tier))
  ));
  const [hidePremiumSlot, setHidePremiumSlot] = useState(() => Math.random() < 0.5);
  useEffect(() => {
    if (stage !== 'lobby') return;
    const refresh = () => {
      const now = Date.now();
      setBotRooms((rooms) => rooms.some((room) => room.expiresAt <= now)
        ? rooms.map((room) => room.expiresAt <= now ? createBotRoom(room.tier) : room)
        : rooms);
    };
    refresh();
    const timer = setInterval(refresh, 1000);
    const premiumTimer = setInterval(() => setHidePremiumSlot((hidden) => !hidden), 37000);
    return () => {
      clearInterval(timer);
      clearInterval(premiumTimer);
    };
  }, [stage]);
  const [selectedCases, setSelectedCases] = useState<CaseContainer[]>([]);
  const [casePickerOpen, setCasePickerOpen] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState(false);
  const [currentRound, setCurrentRound] = useState<number>(-1);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [participants, setParticipants] = useState<BattleParticipant[]>([]);
  const [battleFinished, setBattleFinished] = useState(false);
  const [winnerSummary, setWinnerSummary] = useState<{
    playerWon: boolean;
    title: string;
    subtitle: string;
    ruleExplanation?: string;
  } | null>(null);

  const reelOffset = useRef(new Animated.Value(0)).current;
  const [reelWidth, setReelWidth] = useState(0);
  const reelTileWidth = reelWidth / REEL_VISIBLE_TILES;
  const reelTranslation = useMemo(
    () => Animated.multiply(reelOffset, reelTileWidth),
    [reelOffset, reelTileWidth]
  );
  const [reels, setReels] = useState<InventoryItem[][]>([]);
  const reveal = useRef(new Animated.Value(1)).current;
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const battleToken = useRef(0);

  useEffect(() => {
    return () => {
      battleToken.current++;
      timersRef.current.forEach(clearTimeout);
      reelOffset.stopAnimation();
      reveal.stopAnimation();
    };
  }, [reveal, reelOffset]);

  const totalCost = Number(selectedCases.reduce((sum, c) => sum + c.price, 0).toFixed(2));
  const caseCounts = new Map<string, number>();
  for (const container of selectedCases) {
    caseCounts.set(container.id, (caseCounts.get(container.id) ?? 0) + 1);
  }
  const activeModeInfo = BATTLE_MODES.find((m) => m.id === mode) || BATTLE_MODES[0];

  const handleAddCase = (c: CaseContainer, count = 1) => {
    if (isRunning) return;
    if (selectedCases.length + count > 50) {
      onNotify('Лимит 50 кейсов', `В битву можно добавить максимум 50 кейсов (сейчас ${selectedCases.length}).`, 'warning');
      return;
    }
    playClickSound();
    const additions = Array.from({ length: count }, () => c);
    setSelectedCases((prev) => prev.length + count <= 50 ? [...prev, ...additions] : prev);
  };

  const handleRemoveCase = (index: number) => {
    if (isRunning) return;
    playClickSound();
    setSelectedCases((prev) => prev.filter((_, idx) => idx !== index));
  };

  const startBattle = async () => {
    if (isRunning || selectedCases.length === 0) return;
    if (balance < totalCost) {
      onNotify(
        'Недостаточно средств',
        `Для старта битвы нужно $${totalCost.toFixed(2)} (у вас $${balance.toFixed(2)}).`,
        'error'
      );
      return;
    }

    playClickSound();

    const others = BOT_NAMES.filter((name) => name !== roomHost).sort(() => Math.random() - 0.5);
    const bots = roomHost ? [roomHost, ...others] : others;
    const initialRoster: BattleParticipant[] = [
      {
        id: 'player',
        name: 'Вы',
        isPlayer: true,
        team: 'A',
        drops: [],
        totalValue: 0,
        lastDropValue: 0,
      },
    ];

    if (format === '1v1') {
      initialRoster.push({
        id: 'bot_1',
        name: bots[0],
        isPlayer: false,
        team: 'B',
        drops: [],
        totalValue: 0,
        lastDropValue: 0,
      });
    } else if (format === '1v1v1') {
      initialRoster.push(
        {
          id: 'bot_1',
          name: bots[0],
          isPlayer: false,
          team: 'B',
          drops: [],
          totalValue: 0,
          lastDropValue: 0,
        },
        {
          id: 'bot_2',
          name: bots[1],
          isPlayer: false,
          team: 'C',
          drops: [],
          totalValue: 0,
          lastDropValue: 0,
        }
      );
    } else {
      initialRoster.push(
        {
          id: 'bot_ally',
          name: `${bots[roomHost ? 1 : 0]} (Союзник)`,
          isPlayer: false,
          team: 'A',
          drops: [],
          totalValue: 0,
          lastDropValue: 0,
        },
        {
          id: 'bot_e1',
          name: bots[roomHost ? 0 : 1],
          isPlayer: false,
          team: 'B',
          drops: [],
          totalValue: 0,
          lastDropValue: 0,
        },
        {
          id: 'bot_e2',
          name: bots[2],
          isPlayer: false,
          team: 'B',
          drops: [],
          totalValue: 0,
          lastDropValue: 0,
        }
      );
    }

    const allRoundDrops: InventoryItem[][] = selectedCases.map((container) =>
      initialRoster.map(() => ({ ...rollSkinFromCase(container), sourceLabel: 'Битва кейсов · ' + container.name }))
    );

    const result = calculateBattleResult(initialRoster, allRoundDrops);
    const record: BattleRecord = {
      ruleExplanation: activeModeInfo.desc,
      id: allRoundDrops[0][0].instanceId,
      date: Date.now(),
      name: 'Битва кейсов',
      cost: totalCost,
      caseIds: selectedCases.map(({ id }) => id),
      format, mode, fast: fastBattle,
      participants: result.finalRoster,
      summary: { playerWon: result.playerWon, title: result.title, subtitle: result.subtitle },
    };
    if (!(await onSaveBattle(totalCost, result.bonus, result.items, result.playerWon, record))) return;

    setParticipants(initialRoster);
    setBattleFinished(false);
    setWinnerSummary(null);
    setIsRunning(true);
    setCurrentRound(0);

    const spinMs = reduceMotion ? 0 : fastBattle ? 780 : 1560;
    const resultHoldMs = fastBattle ? 340 : 550;
    const token = ++battleToken.current;
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];

    const prepareRound = async (round: number) => {
      const lanes = reduceMotion ? [] : allRoundDrops[round].map((drop) => [
        ...Array.from({ length: 8 }, () => rollSkinFromCase(selectedCases[round])),
        drop,
        rollSkinFromCase(selectedCases[round]),
      ]);
      await prepareCatalogImages((reduceMotion ? allRoundDrops[round] : lanes.flat()).map(({ image }) => image));
      return lanes;
    };

    const spinRound = async (roundIdx: number, prepared: ReturnType<typeof prepareRound>) => {
      const lanes = await prepared;
      if (battleToken.current !== token) return;
      setCurrentRound(roundIdx);
      setReels(lanes);
      if (!reduceMotion) {
        reelOffset.setValue(0);
        Animated.timing(reelOffset, {
          toValue: -7,
          duration: spinMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
      const nextRound = roundIdx + 1;
      const next = nextRound < selectedCases.length ? prepareRound(nextRound) : null;
      const t = setTimeout(() => {
        playTickSound();
        reveal.setValue(reduceMotion ? 1 : 0);
        if (!reduceMotion) {
          Animated.timing(reveal, { toValue: 1, duration: 200, useNativeDriver: true }).start();
        }
        setCurrentRound(roundIdx);
        setParticipants((prev) =>
          prev.map((p, pIdx) => {
            const drop = allRoundDrops[roundIdx][pIdx];
            const updatedDrops = [...p.drops, drop];
            const totalVal = Number(
              updatedDrops.reduce((s, item) => s + item.price, 0).toFixed(2)
            );
            return {
              ...p,
              drops: updatedDrops,
              totalValue: totalVal,
              lastDropValue: drop.price,
            };
          })
        );
        timersRef.current.push(setTimeout(() => {
          if (next) {
            void spinRound(nextRound, next);
          } else {
            setReels([]);
            playDropSound(result.playerWon);
            setIsRunning(false);
            setBattleFinished(true);
            setWinnerSummary({ ...result, ruleExplanation: record.ruleExplanation });
          }
        }, resultHoldMs));
      }, spinMs);
      timersRef.current.push(t);
    };
    void spinRound(0, prepareRound(0));
  };

  const calculateBattleResult = (
    baseRoster: BattleParticipant[],
    allRoundDrops: InventoryItem[][]
  ) => {
    const finalRoster: BattleParticipant[] = baseRoster.map((p, pIdx) => {
      const drops = allRoundDrops.map((r) => r[pIdx]);
      const totalValue = Number(drops.reduce((s, d) => s + d.price, 0).toFixed(2));
      const lastDropValue = drops[drops.length - 1]?.price || 0;
      return { ...p, drops, totalValue, lastDropValue };
    });

    const allBattleDrops = finalRoster.flatMap((p) => p.drops);
    const totalPoolValue = Number(
      allBattleDrops.reduce((s, d) => s + d.price, 0).toFixed(2)
    );

    let playerWon = false;
    let title = '';
    let subtitle = '';
    let bonus = 0;
    let items: InventoryItem[] = [];

    if (mode === 'shared') {
      playerWon = true;
      const equalShare = Number((totalPoolValue / finalRoster.length).toFixed(2));
      const playerOwnDrops = finalRoster[0].drops;
      const bonusCash = Number(Math.max(0, equalShare - finalRoster[0].totalValue).toFixed(2));
      items = playerOwnDrops;
      bonus = bonusCash;
      title = 'Общий дроп разделён поровну';
      subtitle = `Общий банк: $${totalPoolValue.toFixed(2)} • Ваша доля: $${equalShare.toFixed(2)}`;
    } else if (mode === 'normal' && (
      format === '2v2'
        ? Math.round(finalRoster.filter((p) => p.team === 'A').reduce((sum, p) => sum + p.totalValue, 0) * 100) ===
          Math.round(finalRoster.filter((p) => p.team === 'B').reduce((sum, p) => sum + p.totalValue, 0) * 100)
        : finalRoster.filter((p) => p.totalValue === Math.max(...finalRoster.map((entry) => entry.totalValue))).length > 1
    )) {
      bonus = totalCost;
      title = 'Ничья';
      subtitle = 'Лидеры набрали одинаковую сумму. Взнос возвращён.';
    } else if (format === '2v2') {
      const teamScore = (team: BattleParticipant['team']) => {
        const members = finalRoster.filter((p) => p.team === team);
        const scores = members.map((p) => participantScore(p, mode));
        return mode === 'clutch' ? Math.max(...scores) : scores.reduce((sum, score) => sum + score, 0);
      };
      const teamAScore = teamScore('A');
      const teamBScore = teamScore('B');

      playerWon = mode === 'reverse' ? teamAScore <= teamBScore : teamAScore >= teamBScore;
      if (playerWon) {
        const rewardItems = [...finalRoster[0].drops, ...(finalRoster[2]?.drops || [])];
        items = rewardItems;
        const wonVal = rewardItems.reduce((s, i) => s + i.price, 0);
        title = 'Победа вашей команды (2v2)';
        subtitle = `Получено ${rewardItems.length} предм. на сумму $${wonVal.toFixed(2)}`;
      } else {
        title = 'Поражение команды';
        subtitle = `Соперники набрали $${teamBScore.toFixed(2)} против ваших $${teamAScore.toFixed(2)}`;
      }
    } else {
      const scores = finalRoster.map((p) => ({
        id: p.id,
        name: p.name,
        metric: participantScore(p, mode),
      }));
      const sorted = [...scores].sort((a, b) =>
        mode === 'reverse' ? a.metric - b.metric : b.metric - a.metric
      );
      const winner = sorted[0];
      playerWon = winner.id === 'player';

      if (playerWon) {
        items = allBattleDrops;
        title = 'Победа в Битве Кейсов!';
        subtitle = `Вы забрали все ${allBattleDrops.length} скинов на сумму $${totalPoolValue.toFixed(2)}`;
      } else {
        title = `Победил ${winner.name}`;
        subtitle = `Результат соперника: $${winner.metric.toFixed(2)} (общий банк $${totalPoolValue.toFixed(2)})`;
      }
    }

    return { playerWon, title, subtitle, items, bonus, finalRoster };
  };

  const openSaved = (entry: BattleScenario, record?: BattleRecord) => {
    const cases = entry.caseIds.map((id) => CS2_CASES.find((container) => container.id === id));
    if (cases.some((container) => !container)) {
      onNotify('Кейс недоступен', 'В каталоге отсутствует кейс из этой записи.', 'warning');
      return;
    }
    setSelectedCases(cases.filter((container): container is CaseContainer => container !== undefined));
    setFormat(entry.format);
    setMode(entry.mode);
    setFastBattle(entry.fast);
    setRoomHost(null);
    setScenarioName(record ? '' : entry.name);
    setParticipants(record?.participants ?? []);
    setWinnerSummary(record ? { ...record.summary, ruleExplanation: record.ruleExplanation } : null);
    setBattleFinished(Boolean(record));
    setStage('review');
  };

  if (stage === 'lobby') {
    const min = minimumPrice.trim() ? Number(minimumPrice.replace(',', '.')) : 0;
    const max = maximumPrice.trim() ? Number(maximumPrice.replace(',', '.')) : Infinity;
    const activeRooms = hidePremiumSlot ? botRooms.slice(0, -1) : botRooms;
    const rooms = activeRooms.map((room, index) => ({ ...room, index })).filter(({ format, cost, cases }) =>
      cost >= min && cost <= max &&
      (roomFormat === null || format === roomFormat) &&
      (roomRounds === null || cases.length === roomRounds)
    ).sort((first, second) => priceAscending ? first.cost - second.cost : second.cost - first.cost);
    const showFilterChoices = <T extends string | number>(
      label: string,
      choices: T[],
      selected: T | null,
      onSelect: (choice: T | null) => void
    ) => (
      <View style={styles.filterGroup}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
        <View style={styles.filterChips}>
          {[null, ...choices].map((choice) => (
            <TouchableOpacity
              key={String(choice)}
              accessibilityRole="button"
              accessibilityState={{ selected: choice === selected }}
              onPress={() => onSelect(choice)}
              style={[styles.filterChip, {
                backgroundColor: theme.surfaceBg,
                borderColor: choice === selected ? theme.accent : theme.cardBorder,
              }]}
            >
              <Text style={{ color: choice === selected ? theme.textPrimary : theme.textSecondary, fontSize: 12 }}>
                {choice ?? 'Все'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
    return (
      <View style={styles.container}>
        <View style={[styles.headerCard, { backgroundColor: theme.cardBg, borderColor: theme.cardBorder }]}>
          <TouchableOpacity style={styles.backBtn} onPress={onBack}>
            <Ionicons name="arrow-back" size={16} color={theme.textPrimary} />
            <Text style={[styles.backBtnText, { color: theme.textPrimary }]}>Игры</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Битва кейсов</Text>
        </View>
        <View style={styles.lobbyToolbar}>
          <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Открытые комнаты</Text>
          <TouchableOpacity style={[styles.startBtn, styles.joinButton]} onPress={() => {
            setSelectedCases([]);
            setRoomHost(null);
            setParticipants([]);
            setStage('setup');
          }}>
            <Ionicons name="add" size={20} color="#FFFFFF" />
            <Text style={styles.startBtnText}>Создать битву</Text>
          </TouchableOpacity>
        </View>
        {history[0] && !archiveOpen && (
          <TouchableOpacity style={styles.filterChip} onPress={() => openSaved(history[0], history[0])}>
            <Text style={{ color: theme.textPrimary }}>Итоги последней битвы ›</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.filterChip} onPress={() => setArchiveOpen((open) => !open)}>
          <Text style={{ color: theme.textPrimary }}>{archiveOpen ? 'Скрыть архив' : 'История и сценарии'}</Text>
        </TouchableOpacity>
        {archiveOpen && (
          <View style={{ gap: 8, marginVertical: 12 }}>
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>История битв</Text>
            {history.length === 0 && <Text style={{ color: theme.textSecondary }}>История пока пуста</Text>}
            {history.map((record) => (
              <TouchableOpacity key={record.id} onPress={() => openSaved(record, record)} style={styles.filterChip}>
                <Text style={{ color: theme.textPrimary }}>{record.summary.title}</Text>
                <Text style={{ color: theme.textSecondary }}>
                  {new Date(record.date).toLocaleString('ru-RU')} · {record.format} · {record.caseIds.length} раундов · ${record.cost.toFixed(2)}
                </Text>
              </TouchableOpacity>
            ))}
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Мои сценарии</Text>
            {scenarios.map((scenario) => (
              <TouchableOpacity key={scenario.name} onPress={() => openSaved(scenario)} style={styles.filterChip}>
                <Text style={{ color: theme.textPrimary }}>{scenario.name} · {scenario.format} · {scenario.caseIds.length} раундов</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        <View style={wideLobby && styles.wideLobby}>
        <View style={wideLobby && styles.wideFilters}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>ЦЕНА ВХОДА</Text>
        <View style={styles.priceFilters}>
          <TextInput accessibilityLabel="Минимальная цена входа" placeholder="От $" placeholderTextColor={theme.textSecondary} keyboardType="decimal-pad" value={minimumPrice} onChangeText={setMinimumPrice} style={[styles.priceInput, { color: theme.textPrimary, borderColor: theme.cardBorder, backgroundColor: theme.surfaceBg }]} />
          <TextInput accessibilityLabel="Максимальная цена входа" placeholder="До $" placeholderTextColor={theme.textSecondary} keyboardType="decimal-pad" value={maximumPrice} onChangeText={setMaximumPrice} style={[styles.priceInput, { color: theme.textPrimary, borderColor: theme.cardBorder, backgroundColor: theme.surfaceBg }]} />
        </View>
        {showFilterChoices('Формат', ROOM_FORMATS, roomFormat, setRoomFormat)}
        {showFilterChoices('Число раундов', [...new Set([...activeRooms.map((room) => room.cases.length), ...(roomRounds === null ? [] : [roomRounds])])].sort((a, b) => a - b), roomRounds, setRoomRounds)}
        </View>
        <View style={wideLobby && styles.wideRooms}>
        <View style={[styles.rowBetween, styles.roomListHeader]}>
          <Text style={{ color: theme.textSecondary }}>Найдено: {rooms.length}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setPriceAscending((value) => !value)}
            style={[styles.filterChip, { backgroundColor: theme.surfaceBg, borderColor: theme.cardBorder }]}
          >
            <Text style={{ color: theme.textPrimary }}>{priceAscending ? 'Сначала дешевле' : 'Сначала дороже'}</Text>
          </TouchableOpacity>
        </View>
        {rooms.length === 0 && (
          <Text style={[styles.modeDesc, { color: theme.textSecondary }]}>По этим фильтрам нет открытых битв</Text>
        )}
        {rooms.map((room) => {
          const { index, cases, cost } = room;
          const rule = BATTLE_MODES.find((option) => option.id === room.mode)?.title;
          return (
            <View key={index} style={[styles.configCard, { backgroundColor: theme.cardBg, borderColor: theme.cardBorder }]}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>{room.host} · бот</Text>
                  <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{room.format} · {rule} · Раунды: {cases.length}</Text>
                </View>
                <Text style={{ color: theme.textSecondary, fontSize: 12 }}>Свободное место</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {cases.filter((container, slot) => cases.indexOf(container) === slot).map((container) => (
                  <View key={container.id} style={[styles.roomCase, { backgroundColor: theme.surfaceBg }]}>
                    <CatalogImage image={container.image} label={container.name} style={styles.caseSlotImg} resizeMode="contain" />
                    <Text style={{ color: theme.textSecondary, fontSize: 11 }}>×{cases.filter((item) => item === container).length}</Text>
                  </View>
                ))}
              </ScrollView>
              <View style={styles.rowBetween}>
              <Text style={styles.pScore}>${cost.toFixed(2)}</Text>
              <TouchableOpacity
                style={[styles.startBtn, styles.joinButton]}
                onPress={() => {
                  playClickSound();
                  setParticipants([]);
                  setRoomHost(room.host);
                  setFormat(room.format);
                  setMode(room.mode);
                  setFastBattle(defaultFastSpin);
                  setSelectedCases(cases);
                  setStage('review');
                }}
              >
                <Text style={styles.startBtnText}>Войти</Text>
              </TouchableOpacity>
              </View>
            </View>
          );
        })}
        </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Clean Minimalist Header */}
      <View
        style={[
          styles.headerCard,
          { backgroundColor: theme.cardBg, borderColor: theme.cardBorder },
        ]}
      >
        <TouchableOpacity
          style={[styles.backBtn, { backgroundColor: theme.surfaceBg }]}
          disabled={isRunning}
          onPress={() => {
            setParticipants([]);
            setBattleFinished(false);
            setStage(stage === 'review' ? 'setup' : 'lobby');
          }}
        >
          <Ionicons name="arrow-back" size={16} color={theme.textPrimary} />
          <Text style={[styles.backBtnText, { color: theme.textPrimary }]}>{stage === 'review' ? 'Режим' : 'Лобби'}</Text>
        </TouchableOpacity>

        <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>
          {stage === 'setup' ? 'Создание битвы' : 'Битва кейсов'}
        </Text>

        {!isRunning && <TouchableOpacity
          style={[
            styles.fastBtn,
            { backgroundColor: fastBattle ? '#EAB308' : theme.surfaceBg },
          ]}
          disabled={isRunning}
          accessibilityRole="switch"
          accessibilityState={{ checked: fastBattle, disabled: isRunning }}
          onPress={() => {
            playClickSound();
            setFastBattle((v) => !v);
          }}
        >
          <Ionicons
            name="flash"
            size={13}
            color={fastBattle ? '#111827' : theme.textSecondary}
          />
          <Text
            style={[
              styles.fastBtnText,
              { color: fastBattle ? '#111827' : theme.textSecondary },
            ]}
          >
            Быстро
          </Text>
        </TouchableOpacity>}
      </View>

      {/* Configuration Panel */}
      {!isRunning && !battleFinished && <View
        style={[
          styles.configCard,
          { backgroundColor: theme.cardBg, borderColor: theme.cardBorder },
        ]}
      >
        {stage === 'setup' ? (<>
        <Text style={[styles.label, { color: theme.textSecondary }]}>РЕЖИМ ИГРЫ</Text>
        <View style={[styles.segmentedRow, { backgroundColor: theme.surfaceBg }]}>
          {BATTLE_MODES.map((m) => {
            const active = mode === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                disabled={isRunning}
                onPress={() => {
                  playClickSound();
                  setMode(m.id);
                }}
                style={[
                  styles.segmentBtn,
                  active && { backgroundColor: theme.cardBg },
                ]}
              >
                <Text
                  style={[
                    styles.segmentBtnText,
                    { color: active ? theme.textPrimary : theme.textSecondary },
                  ]}
                >
                  {m.title}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={[styles.modeDesc, { color: theme.textSecondary }]}>
          {activeModeInfo.desc}
        </Text>

        {/* Format Row */}
        <View style={styles.rowBetween}>
          <Text style={[styles.label, { color: theme.textSecondary, marginBottom: 0 }]}>
            ФОРМАТ ПРОТИВ БОТОВ
          </Text>
          <View style={styles.formatGroup}>
            {(['1v1', '1v1v1', '2v2'] as CaseBattleFormat[]).map((f) => {
              const active = format === f;
              return (
                <TouchableOpacity
                  key={f}
                  disabled={isRunning}
                  onPress={() => {
                    playClickSound();
                    setFormat(f);
                  }}
                  style={[
                    styles.formatChip,
                    {
                      backgroundColor: active ? '#16A34A' : theme.surfaceBg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.formatChipText,
                      { color: active ? '#FFFFFF' : theme.textSecondary },
                    ]}
                  >
                    {f}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <TouchableOpacity
          accessibilityRole="switch"
          accessibilityState={{ checked: reduceMotion }}
          style={[styles.rowBetween, { paddingVertical: 12 }]}
          onPress={() => setReduceMotion((value) => !value)}
        >
          <Text style={{ color: theme.textPrimary }}>Уменьшить движение</Text>
          <Text style={{ color: theme.textSecondary }}>{reduceMotion ? 'Вкл.' : 'Выкл.'}</Text>
        </TouchableOpacity>
        {selectedCases.length > 0 && (
          <Text style={[styles.modeDesc, { color: theme.textSecondary }]}>
            В черновике: {selectedCases.length} из 50 кейсов · ${totalCost.toFixed(2)}
          </Text>
        )}
        <TouchableOpacity style={styles.startBtn} onPress={() => setCasePickerOpen(true)}>
          <Text style={styles.startBtnText}>Далее · выбрать кейсы</Text>
          <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
        </TouchableOpacity>
        </>) : (<>
        <Text style={[styles.modeDesc, { color: theme.textSecondary }]}>
          {format} · {activeModeInfo.title}
        </Text>
        {/* Cases Lineup */}
        <View style={[styles.rowBetween, { marginTop: 14, marginBottom: 8 }]}>
          <Text style={[styles.label, { color: theme.textSecondary, marginBottom: 0 }]}>
            КЕЙСЫ В БИТВЕ ({selectedCases.length}/50)
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {selectedCases.length > 0 && !isRunning && (
              <TouchableOpacity
                onPress={() => setSelectedCases([])}
                style={[styles.clearCasesBtn, { backgroundColor: theme.surfaceBg }]}
              >
                <Ionicons name="trash-outline" size={13} color={theme.textMuted} />
                <Text style={[styles.clearCasesBtnText, { color: theme.textMuted }]}>Сбросить</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              disabled={isRunning}
              onPress={() => setCasePickerOpen(true)}
              style={styles.addCaseTriggerBtn}
            >
              <Ionicons name="add" size={15} color="#FFFFFF" />
              <Text style={styles.addCaseTriggerText}>Изменить состав</Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {selectedCases.map((c, idx) => {
            const isCurrent = isRunning && currentRound === idx;
            return (
              <TouchableOpacity
                key={`${c.id}_${idx}`}
                disabled={isRunning}
                onPress={() => handleRemoveCase(idx)}
                style={[
                  styles.caseSlotCard,
                  {
                    backgroundColor: theme.surfaceBg,
                    borderColor: isCurrent ? '#EAB308' : theme.cardBorder,
                  },
                ]}
              >
                <CatalogImage
                  image={c.image} label={c.name}
                  style={styles.caseSlotImg}
                  resizeMode="contain"
                />
                <Text
                  numberOfLines={1}
                  style={[styles.caseSlotName, { color: theme.textPrimary }]}
                >
                  {c.name.replace('Кейс ', '')}
                </Text>
                <Text style={styles.caseSlotPrice}>${c.price.toFixed(2)}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Start Button */}
        <TouchableOpacity
          disabled={isRunning || selectedCases.length === 0}
          onPress={startBattle}
          style={[styles.startBtn, (isRunning || selectedCases.length === 0) && { opacity: 0.6 }]}
        >
          <MaterialCommunityIcons name="sword-cross" size={17} color="#FFFFFF" />
          <Text style={styles.startBtnText}>
            {isRunning
              ? `ОТКРЫВАЕМ РАУНД ${currentRound + 1} ИЗ ${selectedCases.length}...`
              : `НАЧАТЬ БИТВУ • $${totalCost.toFixed(2)}`}
          </Text>
        </TouchableOpacity>
        </>)}
      </View>}

      {stage === 'review' && participants.length > 0 && (
        <View
          style={[
            styles.configCard,
            { backgroundColor: theme.cardBg, borderColor: theme.cardBorder },
          ]}
        >
          {winnerSummary && battleFinished && (
            <View
              style={[
                styles.resultBanner,
                {
                  backgroundColor: theme.surfaceBg,
                  borderLeftColor: winnerSummary.playerWon ? '#16A34A' : '#EF4444',
                },
              ]}
            >
              <Text
                style={[
                  styles.resultBannerTitle,
                  { color: winnerSummary.playerWon ? '#16A34A' : '#EF4444' },
                ]}
              >
                {winnerSummary.title}
              </Text>
              <Text style={[styles.resultBannerSub, { color: theme.textSecondary }]}>
                {winnerSummary.subtitle}
              </Text>
              <Text style={[styles.resultBannerSub, { color: theme.textSecondary }]}>
                {winnerSummary.ruleExplanation ?? (mode === 'terminal' ? 'Решил последний кейс.' :
                  mode === 'reverse' ? 'Решила наименьшая сумма дропов.' :
                    mode === 'shared' ? 'Действовало правило общего банка.' :
                      'Решила наибольшая сумма дропов.')}
              </Text>
            </View>
          )}

          {isRunning && (
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: selectedCases.length, now: currentRound + 1 }}>
              <Text style={[styles.roundLabel, { color: theme.textPrimary }]}>
                Раунд {currentRound + 1} из {selectedCases.length} · {selectedCases[currentRound]?.name}
              </Text>
              <View style={[styles.roundTrack, { backgroundColor: theme.surfaceBg }]}>
                <View style={{
                  height: '100%',
                  width: `${((currentRound + 1) / selectedCases.length) * 100}%`,
                  backgroundColor: theme.accent,
                }} />
              </View>
            </View>
          )}
          {isRunning && participants.map((p, participantIndex) => {
            const score = participantScore(p, mode);
            const roundDrop = p.drops[currentRound];
            return (
              <View
                key={p.id}
                style={[
                  styles.participantRow,
                  {
                    backgroundColor: theme.surfaceBg,
                    borderColor: p.isPlayer ? '#16A34A' : theme.cardBorder,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[styles.pName, { color: theme.textPrimary }]}>
                    {p.name}
                  </Text>
                  <View style={styles.scoreBlock}>
                    <Text style={{ color: theme.textSecondary, fontSize: 11 }}>
                      {mode === 'terminal' ? 'Последний дроп' : mode === 'clutch' ? 'Лучший дроп' : 'Сумма дропов'}
                    </Text>
                    <Text style={styles.pScore}>${score.toFixed(2)}</Text>
                  </View>
                </View>

                {isRunning && reels[participantIndex] && (
                  <View
                    onLayout={(event) => setReelWidth(event.nativeEvent.layout.width)}
                    style={[styles.reelWindow, { backgroundColor: theme.cardBg }]}
                  >
                    <Animated.View style={[styles.reelTrack, { transform: [{ translateX: reelTranslation }] }]}>
                      {reels[participantIndex].map((item, index) => (
                        <View key={item.instanceId + index} style={[styles.reelTile, { width: reelTileWidth, borderBottomColor: RARITIES[item.rarity]?.color || theme.cardBorder }, roundDrop && index === 8 && { backgroundColor: theme.surfaceBg, borderWidth: 2, borderColor: theme.accent }]}>
                          <CatalogImage image={item.image} label={item.name} style={styles.reelImage} resizeMode="contain" />
                        </View>
                      ))}
                    </Animated.View>
                    <View pointerEvents="none" style={[styles.reelMarker, { left: reelWidth / 2 - 2, backgroundColor: theme.accent }]} />
                  </View>
                )}

                {roundDrop && (
                  <Animated.View style={[styles.roundDrop, { opacity: reveal }]}>
                    {reduceMotion && <CatalogImage image={roundDrop.image} label={roundDrop.name} style={styles.caseSlotImg} resizeMode="contain" />}
                    <Text style={{ color: theme.textPrimary, flex: 1 }}>{roundDrop.name}</Text>
                    <Text style={styles.pScore}>${roundDrop.price.toFixed(2)}</Text>
                  </Animated.View>
                )}
              </View>
            );
          })}
          {battleFinished && (
            <View style={styles.resultHistory}>
              <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Дроп по раундам</Text>
                {selectedCases.map((container, index) => (
                  <View key={container.id + index} style={[styles.resultRoundCard, { borderColor: theme.cardBorder }]}>
                    <View style={[styles.resultRoundHeader, { backgroundColor: theme.surfaceBg }]}>
                      <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Раунд {index + 1}</Text>
                      <Text style={{ color: theme.textSecondary, flexShrink: 1 }}>{container.name}</Text>
                    </View>
                    {participants.map((participant) => {
                      const drop = participant.drops[index];
                      return (
                        <View key={participant.id} style={[styles.resultDropRow, { borderTopColor: theme.cardBorder }]}>
                          <View style={[styles.resultThumb, { backgroundColor: theme.surfaceBg, borderBottomColor: RARITIES[drop.rarity]?.color || theme.cardBorder }]}>
                            <CatalogImage image={drop.image} label={drop.name} style={styles.resultImage} resizeMode="contain" />
                          </View>
                          <View style={styles.resultDropDetails}>
                            <Text style={{ color: theme.textSecondary, fontSize: 11 }}>{participant.name}</Text>
                            <Text style={{ color: theme.textPrimary, fontSize: 13, fontWeight: '600' }}>{drop.name}</Text>
                          </View>
                          <Text style={[styles.resultPrice, { color: theme.textPrimary }]}>${drop.price.toFixed(2)}</Text>
                        </View>
                      );
                    })}
                  </View>
                ))}
            </View>
          )}
        </View>
      )}

      {/* Clean Case Picker Modal */}
      <Modal visible={casePickerOpen} transparent animationType="fade" onRequestClose={() => setCasePickerOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: theme.cardBg, borderColor: theme.cardBorder },
            ]}
          >
            <View style={styles.rowBetween}>
              <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>
                Выберите кейсы
              </Text>
              <TouchableOpacity onPress={() => setCasePickerOpen(false)}>
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexShrink: 1, maxHeight: 420, marginTop: 12 }}>
              <View style={styles.pickerGrid}>
                {CS2_CASES.map((c) => (
                  <View
                    key={c.id}
                    style={[
                      styles.pickerCaseCard,
                      {
                        backgroundColor: theme.surfaceBg,
                        borderColor: caseCounts.has(c.id) ? theme.accent : theme.cardBorder,
                      },
                    ]}
                  >
                    <CatalogImage
                      image={c.image} label={c.name}
                      style={{ width: 72, height: 54 }}
                      resizeMode="contain"
                    />
                    <Text
                      numberOfLines={2}
                      style={[styles.caseSlotName, { color: theme.textPrimary }]}
                    >
                      {c.name.replace('Кейс ', '')}
                    </Text>
                    <Text style={styles.caseSlotPrice}>${c.price.toFixed(2)}</Text>

                    <View style={styles.pickerQuickRow}>
                      <TouchableOpacity
                        accessibilityLabel={`Убрать один кейс: ${c.name}`}
                        disabled={!caseCounts.has(c.id)}
                        onPress={() => handleRemoveCase(selectedCases.map(({ id }) => id).lastIndexOf(c.id))}
                        style={[styles.pickerQuickBtn, { backgroundColor: theme.cardBg, opacity: caseCounts.has(c.id) ? 1 : 0.4 }]}
                      >
                        <Text style={[styles.pickerQuickBtnText, { color: theme.textPrimary }]}>−</Text>
                      </TouchableOpacity>
                      <Text style={[styles.pickerQuantity, { color: theme.textPrimary }]}>{caseCounts.get(c.id) ?? 0}</Text>
                      <TouchableOpacity
                        accessibilityLabel={`Добавить один кейс: ${c.name}`}
                        disabled={selectedCases.length >= 50}
                        onPress={() => handleAddCase(c)}
                        style={[styles.pickerQuickBtn, { backgroundColor: '#16A34A', opacity: selectedCases.length >= 50 ? 0.4 : 1 }]}
                      >
                        <Text style={styles.pickerQuickBtnText}>+</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            </ScrollView>

            <View style={[styles.rowBetween, styles.pickerSummary, { borderTopColor: theme.cardBorder }]}>
              <Text style={{ color: theme.textSecondary }}>Выбрано {selectedCases.length} из 50</Text>
              <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Итого ${totalCost.toFixed(2)}</Text>
            </View>
            <TouchableOpacity
              disabled={selectedCases.length === 0}
              onPress={() => {
                setCasePickerOpen(false);
                setStage('review');
              }}
              style={[styles.pickerDoneBtn, selectedCases.length === 0 && { opacity: 0.5 }]}
            >
              <Text style={styles.pickerDoneBtnText}>
                Готово
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wideLobby: { flexDirection: 'row', gap: 20, marginTop: 12, alignItems: 'flex-start' },
  wideFilters: { width: 235 },
  wideRooms: { flex: 1, minWidth: 0 },
  filterGroup: { marginBottom: 9 },
  filterChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  roomListHeader: { marginBottom: 12 },
  roundDrop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  resultHistory: { gap: 12 },
  resultRoundCard: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  resultRoundHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12 },
  resultDropRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderTopWidth: StyleSheet.hairlineWidth },
  resultThumb: { width: 60, height: 42, borderRadius: 6, borderBottomWidth: 2, alignItems: 'center', justifyContent: 'center' },
  resultImage: { width: 54, height: 38 },
  resultDropDetails: { flex: 1, gap: 3 },
  resultPrice: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  roundLabel: { fontSize: 13, fontWeight: '700', marginBottom: 6 },
  roundTrack: { height: 4, borderRadius: 2, overflow: 'hidden', marginBottom: 14 },
  scoreBlock: { alignItems: 'flex-end', gap: 2 },
  lobbyToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  roomCase: {
    alignItems: 'center',
    marginRight: 6,
    marginVertical: 10,
    padding: 4,
    borderRadius: 8,
  },
  reelWindow: {
    width: '100%',
    maxWidth: 660,
    alignSelf: 'center',
    height: 114,
    overflow: 'hidden',
    borderRadius: 8,
    marginTop: 10,
  },
  reelTrack: { flexDirection: 'row' },
  reelTile: { height: 114, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3 },
  reelImage: { width: '94%', height: 97 },
  reelMarker: { position: 'absolute', top: 0, width: 4, height: 11, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  priceFilters: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  priceInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    minHeight: 40,
  },
  joinButton: {
    marginTop: 0,
    paddingHorizontal: 16,
  },
  container: {
    paddingBottom: 24,
  },
  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  backBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  fastBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  fastBtnText: {
    fontSize: 11,
    fontWeight: '800',
  },
  configCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  label: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  segmentedRow: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 10,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  segmentBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modeDesc: {
    fontSize: 11,
    marginTop: 6,
    marginBottom: 12,
    lineHeight: 15,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  formatGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  formatChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  formatChipText: {
    fontSize: 12,
    fontWeight: '800',
  },
  addCaseTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addCaseTriggerText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  caseSlotCard: {
    width: 96,
    borderRadius: 10,
    borderWidth: 1,
    padding: 8,
    marginRight: 8,
    alignItems: 'center',
  },
  caseSlotImg: {
    width: 64,
    height: 48,
  },
  caseSlotName: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 4,
  },
  caseSlotPrice: {
    color: '#16A34A',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 2,
  },
  startBtn: {
    marginTop: 14,
    backgroundColor: '#16A34A',
    borderRadius: 10,
    paddingVertical: 13,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  startBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  resultBanner: {
    borderLeftWidth: 4,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  resultBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  resultBannerSub: {
    fontSize: 11,
    marginTop: 2,
  },
  participantRow: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    marginBottom: 10,
  },
  pName: {
    fontSize: 13,
    fontWeight: '800',
  },
  pScore: {
    color: '#16A34A',
    fontSize: 14,
    fontWeight: '900',
  },
  dropMiniTile: {
    width: 132,
    borderRadius: 10,
    borderWidth: 1,
    padding: 6,
    marginRight: 8,
    alignItems: 'center',
  },
  dropMiniImg: {
    width: 116,
    height: 76,
  },
  dropMiniTitle: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 2,
  },
  dropMiniPrice: {
    color: '#16A34A',
    fontSize: 10,
    fontWeight: '800',
  },
  miniRarityBar: {
    width: '100%',
    height: 3,
    borderRadius: 1.5,
    marginTop: 4,
  },
  dropMiniPlaceholder: {
    width: 92,
    height: 92,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalSheet: {
    width: '100%',
    maxHeight: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  pickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  pickerCaseCard: {
    width: '48.4%',
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    marginBottom: 8,
    alignItems: 'center',
  },
  pickerQuickRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    marginTop: 6,
    width: '100%',
    justifyContent: 'center',
  },
  pickerQuickBtn: {
    minWidth: 38,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  pickerQuickBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
  },
  pickerDoneBtn: {
    marginTop: 12,
    backgroundColor: '#16A34A',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  pickerQuantity: { minWidth: 24, textAlign: 'center', fontWeight: '700' },
  pickerSummary: { paddingTop: 12, marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  pickerDoneBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  clearCasesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
  },
  clearCasesBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
