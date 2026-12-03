import { CatalogImage } from "./src/components/CatalogImage";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Text, TextInput, TypographyReady } from './src/components/typography';
import { useFonts } from 'expo-font';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import {
  CaseContainer,
  CatalogCategory,
  InventoryItem,
  QuestDifficulty,
  QuestItem,
  RARITIES,
  RarityKey,
  SkinTemplate,
  ThemeMode,
  UserProfile,
} from './src/types/cs2';
import {
  CS2_AVATARS,
  CS2_RANKS,
  DAILY_CARE_PACKAGE,
  getCS2Rank,
  getNextCS2Rank,
  getPremierRating,
  INITIAL_CASES,
  INITIAL_QUESTS,
  instantiateSkin,
  rollRandomKnife,
} from './src/data/cs2Database';
import {
  GameNotificationBanner,
  InGameNotification,
  InspectSkinModal,
  LiquidGlassCard,
  SkinCard,
  THEMES,
} from './src/components/LiquidGlassUI';
import { CS2CaseScreen } from './src/components/CaseRouletteModal';
import { MiniGamesHub, MiniGameTab } from './src/components/MiniGamesHub';
import { CollectionAlbum } from './src/components/CollectionAlbum';
import type { BattleRecord, BattleScenario } from './src/components/CaseBattleArena';

interface ProfileExtras {
  history: BattleRecord[];
  scenarios: BattleScenario[];
  showcase: string[];
  favoriteSeries?: string[];
  favoriteItems?: string[];
  balanceLog?: { date: number; delta: number; balance: number }[];
}

const EMPTY_PROFILE_EXTRAS: ProfileExtras = { history: [], scenarios: [], showcase: [] };
import {
  ACCOUNTS_REGISTRY_KEY,
  AuthScreen,
  decodeCloudSyncToken,
  encodeCloudSyncToken,
  StoredAccountRecord,
} from './src/components/AuthScreen';
import {
  DailyRewardModal,
  getRankByElo,
  LeaderboardSection,
} from './src/components/RankAndRewardsModal';
import {
  playClickSound,
  playDropSound,
  playStickerApplySound,
  playStickerScrapeSound,
  playWinSound,
  setSoundEnabled,
} from './src/utils/soundManager';

const STORAGE_KEY = '@cs2_liquid_glass_save_v3';
const QA_TEST_CREDITS = 100_000;
const QA_TEST_CREDITS_ENABLED = process.env.EXPO_PUBLIC_QA_TEST_CREDITS === '1';
const INTERFACE_VERSION = 1;

const EMPTY_STATS = { opened: 0, spent: 0, dropValue: 0, saleRevenue: 0 };
type OpeningStats = typeof EMPTY_STATS;
type AccountWithStats = StoredAccountRecord & { openingStats?: OpeningStats };

function readOpeningStats(saved: unknown): OpeningStats {
  const stats = saved as Partial<OpeningStats> | null | undefined;
  const numberOrZero = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
  return {
    opened: Math.floor(numberOrZero(stats?.opened)),
    spent: numberOrZero(stats?.spent),
    dropValue: numberOrZero(stats?.dropValue),
    saleRevenue: numberOrZero(stats?.saleRevenue),
  };
}

type BottomNavTab = 'cases' | 'inventory' | 'minigames' | 'quests' | 'profile' | 'settings';

export default function App() {
  const [loaded, error] = useFonts({
    'Inter-Regular': require('./assets/fonts/Inter_400Regular.ttf'),
    'Inter-SemiBold': require('./assets/fonts/Inter_600SemiBold.ttf'),
    'Inter-Bold': require('./assets/fonts/Inter_700Bold.ttf'),
    'Inter-ExtraBold': require('./assets/fonts/Inter_800ExtraBold.ttf'),
  });
  if (!loaded && !error) return <View style={{ flex: 1, backgroundColor: '#F1F3ED' }} />;
  return <TypographyReady.Provider value={loaded}><Simulator /></TypographyReady.Provider>;
}

function Simulator() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [balance, setBalance] = useState<number>(25.0);
  const [qaCreditsClaimed, setQaCreditsClaimed] = useState(false);
  const [extrasByProfile, setExtrasByProfile] = useState<Record<string, ProfileExtras>>({});
  const [showBalanceHistory, setShowBalanceHistory] = useState(false);
  const [showcaseEditing, setShowcaseEditing] = useState(false);
  const [inventory, setInventoryState] = useState<InventoryItem[]>([]);
  const [showCollections, setShowCollections] = useState(false);
  const [albumCase, setAlbumCase] = useState<CaseContainer | null>(null);
  const inventoryRef = useRef(inventory);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const openingInProgress = useRef(false);
  const [savingOpening, setSavingOpening] = useState(false);
  const [openingStats, setOpeningStats] = useState<OpeningStats>(EMPTY_STATS);
  const setInventory = (update: React.SetStateAction<InventoryItem[]>) => {
    // Sales must see removals immediately, even before React renders again.
    const next = typeof update === 'function' ? update(inventoryRef.current) : update;
    inventoryRef.current = next;
    setInventoryState(next);
  };
  const [quests, setQuests] = useState<QuestItem[]>(INITIAL_QUESTS);
  const [eloRating, setEloRating] = useState<number>(1000);
  const [streakDay, setStreakDay] = useState<number>(1);
  const [lastClaimDate, setLastClaimDate] = useState<string>('');
  const [dailyModalOpen, setDailyModalOpen] = useState<boolean>(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>('bright');
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [fastSpin, setFastSpin] = useState<boolean>(false);
  const [showLiveTicker, setShowLiveTicker] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  const [notification, setNotification] = useState<InGameNotification | null>(null);
  const notifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Navigation & Filters
  const [activeTab, setActiveTab] = useState<BottomNavTab>('cases');
  const [requestedMiniGame, setRequestedMiniGame] = useState<MiniGameTab>('lobby');
  const [catalogCategory, setCatalogCategory] = useState<CatalogCategory | 'all'>('all');
  const [selectedAvatarId, setSelectedAvatarId] = useState<string>('agent-4726');
  const [caseSearchQuery, setCaseSearchQuery] = useState<string>('');
  const [casePriceSort, setCasePriceSort] = useState<'default' | 'asc' | 'desc'>('default');

  // Active Full-Screen CS2 Case View
  const [openedCaseScreen, setOpenedCaseScreen] = useState<CaseContainer | null>(null);

  const [inspectedSkin, setInspectedSkin] = useState<InventoryItem | null>(null);
  const [invFilter, setInvFilter] = useState<'all' | RarityKey>('all');
  const [wearFilter, setWearFilter] = useState<InventoryItem['wear'] | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [groupInventory, setGroupInventory] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const { width: viewportWidth } = useWindowDimensions();
  const wideLayout = Platform.OS === 'web' && viewportWidth >= 1050;
  const [invSort, setInvSort] = useState<'price_desc' | 'price_asc' | 'recent'>('price_desc');
  const [questFilter, setQuestFilter] = useState<'all' | QuestDifficulty>('all');
  const [importSyncInput, setImportSyncInput] = useState<string>('');

  const showNotify = (
    title: string,
    message: string,
    type: InGameNotification['type'] = 'info'
  ) => {
    if (notifyTimerRef.current) clearTimeout(notifyTimerRef.current);
    setNotification({
      id: String(Date.now()),
      title,
      message,
      type,
    });
    notifyTimerRef.current = setTimeout(() => {
      setNotification(null);
    }, 3800);
  };

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.user) setUser(parsed.user);
          setOpeningStats(readOpeningStats(parsed.openingStats));
          if (typeof parsed.balance === 'number') setBalance(parsed.balance);
          setQaCreditsClaimed(parsed.qaCreditsClaimed === true);
          if (parsed.extrasByProfile && typeof parsed.extrasByProfile === 'object') {
            setExtrasByProfile(parsed.extrasByProfile);
          }
          if (Array.isArray(parsed.inventory)) setInventory(parsed.inventory);
          if (Array.isArray(parsed.quests) && parsed.quests.length >= INITIAL_QUESTS.length) {
            setQuests(parsed.quests);
          }
          if (typeof parsed.eloRating === 'number') setEloRating(parsed.eloRating);
          if (typeof parsed.streakDay === 'number') setStreakDay(parsed.streakDay);
          if (typeof parsed.lastClaimDate === 'string') setLastClaimDate(parsed.lastClaimDate);
          if (parsed.interfaceVersion === INTERFACE_VERSION && Object.prototype.hasOwnProperty.call(THEMES, parsed.themeMode)) {
            setThemeMode(parsed.themeMode);
          }
          if (typeof parsed.fastSpin === 'boolean') setFastSpin(parsed.fastSpin);
          if (typeof parsed.showLiveTicker === 'boolean') {
            setShowLiveTicker(parsed.showLiveTicker);
          }
          if (typeof parsed.soundOn === 'boolean') {
            setSoundOn(parsed.soundOn);
            setSoundEnabled(parsed.soundOn);
          }
        }
      } catch {}
      setIsLoaded(true);
    })();
  }, []);

  const extrasKey = user?.email?.toLowerCase() || 'local';
  const extras = extrasByProfile[extrasKey] ?? EMPTY_PROFILE_EXTRAS;
  const favoriteItems = extras.favoriteItems ?? [];
  const previousBalance = useRef<{ profile: string; value: number } | null>(null);
  useEffect(() => {
    if (!isLoaded || !user) {
      previousBalance.current = null;
      return;
    }
    const previous = previousBalance.current;
    previousBalance.current = { profile: extrasKey, value: balance };
    if (!previous || previous.profile !== extrasKey || previous.value === balance) return;
    const entry = { date: Date.now(), delta: Number((balance - previous.value).toFixed(2)), balance };
    setExtrasByProfile((all) => {
      const current = all[extrasKey] ?? EMPTY_PROFILE_EXTRAS;
      return { ...all, [extrasKey]: { ...current, balanceLog: [entry, ...(current.balanceLog ?? [])].slice(0, 100) } };
    });
  }, [balance, extrasKey, isLoaded, user]);
  const showcase = extras.showcase.flatMap((id) => inventory.filter((item) => item.instanceId === id));
  const updateExtras = (update: (current: ProfileExtras) => ProfileExtras) => {
    setExtrasByProfile((previous) => ({
      ...previous,
      [extrasKey]: update(previous[extrasKey] ?? EMPTY_PROFILE_EXTRAS),
    }));
  };

  const snapshot = {
    interfaceVersion: INTERFACE_VERSION,
    qaCreditsClaimed,
    extrasByProfile,
    user, balance, inventory, quests, eloRating, streakDay, lastClaimDate,
    themeMode, soundOn, fastSpin, showLiveTicker, openingStats,
  };
  const [backupPreview, setBackupPreview] = useState<typeof snapshot | null>(null);

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify({ format: 'cs2-backup-v1', snapshot })], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cs2-progress.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const readBackup = () => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.onchange = async () => {
      const file = picker.files?.[0];
      if (!file) return;
      try {
        const { format, snapshot: saved } = JSON.parse(await file.text());
        if (format !== 'cs2-backup-v1' || !saved || typeof saved.user?.email !== 'string' ||
          typeof saved.user.nickname !== 'string' || !Number.isFinite(saved.balance) ||
          !Number.isFinite(saved.eloRating) || !Number.isFinite(saved.streakDay) ||
          !Array.isArray(saved.quests) || !Array.isArray(saved.inventory) ||
          saved.inventory.some((item: InventoryItem | null) => !item || typeof item.instanceId !== 'string' ||
            typeof item.name !== 'string' || !Number.isFinite(item.price) || !Number.isFinite(item.floatValue))) {
          throw new Error('Invalid backup');
        }
        setBackupPreview(saved);
      } catch {
        showNotify('Ошибка файла', 'Выберите JSON-копию, сохранённую из игры.', 'error');
      }
    };
    picker.click();
  };

  const queueSave = (next: typeof snapshot) => {
    const write = saveQueue.current.then(async () => {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (!next.user?.email) return;
      try {
        const regRaw = await AsyncStorage.getItem(ACCOUNTS_REGISTRY_KEY);
        const registry: Record<string, AccountWithStats> = regRaw ? JSON.parse(regRaw) : {};
        registry[next.user.email.toLowerCase()] = {
          profile: next.user,
          balance: next.balance,
          inventory: next.inventory,
          quests: next.quests,
          eloRating: next.eloRating,
          streakDay: next.streakDay,
          lastClaimDate: next.lastClaimDate,
          openingStats: next.openingStats,
          updatedAt: Date.now(),
        };
        await AsyncStorage.setItem(ACCOUNTS_REGISTRY_KEY, JSON.stringify(registry));
      } catch {
        showNotify('Ошибка сохранения профиля', 'Основной прогресс сохранён. Копия профиля обновится при следующем сохранении.', 'error');
      }
    });
    saveQueue.current = write.catch(() => {});
    return write;
  };

  const restoreBackup = async () => {
    if (!backupPreview || openingInProgress.current) return;
    const saved = backupPreview;
    const key = saved.user?.email.toLowerCase();
    if (!key || !saved.user) return;
    const restoredExtras = saved.extrasByProfile?.[key];
    const next = {
      ...snapshot,
      user: saved.user,
      balance: saved.balance,
      inventory: saved.inventory,
      quests: saved.quests.length >= INITIAL_QUESTS.length ? saved.quests : INITIAL_QUESTS,
      eloRating: saved.eloRating,
      streakDay: saved.streakDay,
      lastClaimDate: typeof saved.lastClaimDate === 'string' ? saved.lastClaimDate : '',
      openingStats: readOpeningStats(saved.openingStats),
      qaCreditsClaimed: qaCreditsClaimed || saved.qaCreditsClaimed === true,
      extrasByProfile: {
        ...extrasByProfile,
        [key]: restoredExtras && Array.isArray(restoredExtras.history) &&
          Array.isArray(restoredExtras.scenarios) && Array.isArray(restoredExtras.showcase)
          ? restoredExtras : EMPTY_PROFILE_EXTRAS,
      },
    };
    openingInProgress.current = true;
    setSavingOpening(true);
    try {
      await queueSave(next);
      previousBalance.current = null;
      setUser(next.user);
      setBalance(next.balance);
      setInventory(next.inventory);
      setQuests(next.quests);
      setEloRating(next.eloRating);
      setStreakDay(next.streakDay);
      setLastClaimDate(next.lastClaimDate);
      setOpeningStats(next.openingStats);
      setQaCreditsClaimed(next.qaCreditsClaimed);
      setExtrasByProfile(next.extrasByProfile);
      setBackupPreview(null);
      showNotify('Копия восстановлена', 'Сохранение загружено.', 'success');
    } catch {
      showNotify('Ошибка сохранения', 'Не удалось восстановить копию.', 'error');
    } finally {
      openingInProgress.current = false;
      setSavingOpening(false);
    }
  };

  useEffect(() => {
    if (!isLoaded || openingInProgress.current) return;
    queueSave(snapshot).catch(() => {
      showNotify('Ошибка сохранения', 'Не удалось полностью сохранить прогресс.', 'error');
    });
  }, [
    user, balance, inventory, quests, eloRating, streakDay, lastClaimDate,
    themeMode, soundOn, fastSpin, showLiveTicker, openingStats, qaCreditsClaimed, extrasByProfile, isLoaded,
  ]);

  const claimQaCredits = async () => {
    if (!QA_TEST_CREDITS_ENABLED || !user || qaCreditsClaimed || openingInProgress.current) return;
    const next = {
      ...snapshot,
      balance: Number((balance + QA_TEST_CREDITS).toFixed(2)),
      qaCreditsClaimed: true,
    };
    openingInProgress.current = true;
    setSavingOpening(true);
    try {
      await queueSave(next);
      setBalance(next.balance);
      setQaCreditsClaimed(true);
      showNotify('Тестовый баланс пополнен', 'Начислено $100 000 игровых средств.', 'success');
    } catch {
      showNotify('Ошибка сохранения', 'Начисление не записалось. Попробуйте ещё раз.', 'error');
    } finally {
      openingInProgress.current = false;
      setSavingOpening(false);
    }
  };

  const saveBattle = async (cost: number, bonus: number, items: InventoryItem[], won: boolean, record: BattleRecord) => {
    if (!isLoaded || openingInProgress.current || balance < cost) return false;
    const next = {
      ...snapshot,
      extrasByProfile: {
        ...extrasByProfile,
        [extrasKey]: { ...extras, history: [record, ...extras.history].slice(0, 20) },
      },
      balance: Number((balance - cost + bonus).toFixed(2)),
      inventory: items.length ? [...items, ...inventory] : inventory,
      eloRating: eloRating + (won ? 280 : 0),
      quests: won ? quests.map((quest) =>
        quest.type === 'win_case_battle' || quest.type === 'win_games'
          ? { ...quest, progress: Math.min(quest.target, quest.progress + 1) }
          : quest
      ) : quests,
    };
    openingInProgress.current = true;
    setSavingOpening(true);
    try {
      await queueSave(next);
      setBalance(next.balance);
      setInventory(next.inventory);
      setEloRating(next.eloRating);
      setQuests(next.quests);
      setExtrasByProfile(next.extrasByProfile);
      return true;
    } catch {
      showNotify('Ошибка сохранения', 'Битва не запущена. Попробуйте ещё раз.', 'error');
      return false;
    } finally {
      openingInProgress.current = false;
      setSavingOpening(false);
    }
  };

  const todayKey = new Date().toISOString().slice(0, 10);
  const canClaimDaily = lastClaimDate !== todayKey;

  const handleClaimDailyBonus = (amount: number) => {
    if (!canClaimDaily) return;
    const scaledReward = Math.max(2.5, Number((amount * 0.2).toFixed(2)));
    setBalance((b) => Number((b + scaledReward).toFixed(2)));
    setLastClaimDate(todayKey);
    setStreakDay((d) => (d >= 7 ? 1 : d + 1));
    setEloRating((e) => e + 120);
    setDailyModalOpen(false);
    playWinSound();
    showNotify(
      'Ежедневный бонус получен',
      `На баланс зачислено +$${scaledReward.toFixed(2)}`,
      'reward'
    );
  };

  const incrementQuest = (type: QuestItem['type'], amount = 1) => {
    setQuests((prev) =>
      prev.map((q) =>
        q.type === type ? { ...q, progress: Math.min(q.target, q.progress + amount) } : q
      )
    );
  };

  const handleOpenCases = async (
    totalCost: number,
    winners: InventoryItem[],
    autoSold: InventoryItem[]
  ): Promise<boolean> => {
    if (openingInProgress.current) return false;
    if (balance < totalCost) {
      showNotify('Недостаточно средств', `Нужно $${totalCost.toFixed(2)}.`, 'error');
      return false;
    }

    const soldIds = new Set(autoSold.map((item) => item.instanceId));
    const sourceCase = activeTab === 'inventory' ? albumCase : openedCaseScreen;
    const kept = winners.filter((item) => !soldIds.has(item.instanceId)).map((item) =>
      sourceCase ? { ...item, sourceLabel: sourceCase.name } : item
    );
    const rareCount = kept.filter((item) => item.rarity === 'covert' || item.rarity === 'gold').length;
    const saleRevenue = autoSold.reduce((sum, item) => sum + item.price, 0);
    const dropValue = winners.reduce((sum, item) => sum + item.price, 0);
    const questIncrements: Partial<Record<QuestItem['type'], number>> = {
      open_cases: winners.length,
      get_covert: rareCount,
      sell_items: autoSold.length,
    };
    const next = {
      ...snapshot,
      balance: Number((balance - totalCost + saleRevenue).toFixed(2)),
      inventory: kept.length ? [...kept, ...inventoryRef.current] : inventoryRef.current,
      eloRating: eloRating + winners.length * 45 + rareCount * 350,
      quests: quests.map((quest) => {
        const increment = questIncrements[quest.type];
        return increment
          ? { ...quest, progress: Math.min(quest.target, quest.progress + increment) }
          : quest;
      }),
      openingStats: {
        opened: openingStats.opened + winners.length,
        spent: Number((openingStats.spent + totalCost).toFixed(2)),
        dropValue: Number((openingStats.dropValue + dropValue).toFixed(2)),
        saleRevenue: Number((openingStats.saleRevenue + saleRevenue).toFixed(2)),
      },
    };

    openingInProgress.current = true;
    setSavingOpening(true);
    try {
      await queueSave(next);
      setBalance(next.balance);
      setInventory(next.inventory);
      setQuests(next.quests);
      setEloRating(next.eloRating);
      setOpeningStats(next.openingStats);
      return true;
    } catch {
      showNotify('Кейс не открыт', 'Не удалось сохранить результат. Попробуйте снова.', 'error');
      return false;
    } finally {
      openingInProgress.current = false;
      setSavingOpening(false);
    }
  };

  const creditSale = (items: InventoryItem[]) => {
    const total = items.reduce((sum, item) => sum + item.price, 0);
    setBalance((balance) => Number((balance + total).toFixed(2)));
    incrementQuest('sell_items', items.length);
    setOpeningStats((current) => ({
      ...current,
      saleRevenue: Number((current.saleRevenue + total).toFixed(2)),
    }));
    playWinSound();
    return total;
  };

  const sellInventoryItems = (items: InventoryItem[]) => {
    const ids = new Set(items.map((item) => item.instanceId));
    const toSell = inventoryRef.current.filter((item) => ids.has(item.instanceId) && !item.isLocked && !favoriteItems.includes(item.instanceId));
    if (toSell.length === 0) return 0;
    const soldIds = new Set(toSell.map((item) => item.instanceId));
    setInventory((current) => current.filter((item) => !soldIds.has(item.instanceId)));
    return creditSale(toSell);
  };

  const handleToggleLockItem = (instanceId: string) => {
    playClickSound();
    setInventory((prev) =>
      prev.map((item) => {
        if (item.instanceId === instanceId) {
          const nextLock = !item.isLocked;
          showNotify(
            nextLock ? 'Скин заблокирован 🔒' : 'Замок снят 🔓',
            nextLock
              ? `${item.weapon} | ${item.name} защищён от быстрой продажи и контрактов.`
              : `${item.weapon} | ${item.name} теперь можно продать или отправить в контракт.`,
            'info'
          );
          return { ...item, isLocked: nextLock };
        }
        return item;
      })
    );
    if (inspectedSkin && inspectedSkin.instanceId === instanceId) {
      setInspectedSkin((prev) => (prev ? { ...prev, isLocked: !prev.isLocked } : null));
    }
  };

  const handleSellItem = (item: InventoryItem) => {
    if (favoriteItems.includes(item.instanceId)) {
      showNotify('Предмет в избранном', 'Сними отметку на складе, чтобы продать предмет.', 'info');
      return;
    }
    const current = inventoryRef.current.find((entry) => entry.instanceId === item.instanceId);
    if (!current) return;
    if (current.isLocked) {
      showNotify('Скин защищён замком 🔒', 'Снимите замок перед продажей.', 'warning');
      return;
    }
    sellInventoryItems([current]);
  };

  const handleApplyStickerToWeapon = (instanceId: string, sticker: InventoryItem, slot: number) => {
    playStickerApplySound();
    setInventory((prev) => {
      let removedOne = false;
      const filtered = prev.filter((it) => {
        if (!removedOne && it.instanceId === sticker.instanceId) {
          removedOne = true;
          return false;
        }
        return true;
      });

      return filtered.map((it) => {
        if (it.instanceId === instanceId) {
          const nextStickers = [...(it.stickers || [])];
          nextStickers[slot] = { name: sticker.name, image: sticker.image, wear: 0 };
          const bonusPrice = Number((sticker.price * 0.25).toFixed(2));
          const updated = {
            ...it,
            stickers: nextStickers.filter(Boolean),
            price: Number((it.price + bonusPrice).toFixed(2)),
          };
          if (inspectedSkin && inspectedSkin.instanceId === instanceId) {
            setInspectedSkin(updated);
          }
          return updated;
        }
        return it;
      });
    });
    showNotify(
      'Наклейка нанесена! 🏷',
      `Наклейка ${sticker.name} нанесена на оружие! Стоимость увеличена.`,
      'success'
    );
  };

  const handleScrapeStickerFromWeapon = (instanceId: string, slot: number) => {
    playStickerScrapeSound();
    setInventory((prev) =>
      prev.map((it) => {
        if (it.instanceId === instanceId) {
          const nextStickers = [...(it.stickers || [])];
          if (nextStickers[slot]) {
            const curWear = nextStickers[slot].wear || 0;
            if (curWear >= 2) {
              nextStickers.splice(slot, 1);
              showNotify('Наклейка стёрта', 'Наклейка была полностью удалена с оружия.', 'info');
            } else {
              nextStickers[slot] = { ...nextStickers[slot], wear: curWear + 1 };
              showNotify('Наклейка потёрта', `Степень износа наклейки увеличена (${curWear + 1}/3).`, 'info');
            }
          }
          const updated = { ...it, stickers: nextStickers };
          if (inspectedSkin && inspectedSkin.instanceId === instanceId) {
            setInspectedSkin(updated);
          }
          return updated;
        }
        return it;
      })
    );
  };

  const handleRemoveStickerFromWeapon = (instanceId: string, slot: number) => {
    playStickerScrapeSound();
    setInventory((prev) =>
      prev.map((it) => {
        if (it.instanceId === instanceId) {
          const nextStickers = [...(it.stickers || [])];
          nextStickers.splice(slot, 1);
          const updated = { ...it, stickers: nextStickers };
          if (inspectedSkin && inspectedSkin.instanceId === instanceId) {
            setInspectedSkin(updated);
          }
          return updated;
        }
        return it;
      })
    );
    showNotify('Наклейка снята', 'Наклейка снята со слота.', 'info');
  };

  const handlePreviewTemplate = (skin: SkinTemplate, category: CatalogCategory) => {
    const mock = instantiateSkin(skin, category);
    setInspectedSkin(mock);
  };

  const handleSellAllCheap = () => {
    const cheap = inventoryRef.current.filter(
      (i) => !i.isLocked && !favoriteItems.includes(i.instanceId) && (i.rarity === 'milspec' || i.rarity === 'restricted')
    );
    if (cheap.length === 0) {
      showNotify(
        'Нет доступных скинов для продажи',
        'Доступных для продажи недорогих скинов нет.',
        'warning'
      );
      return;
    }
    const totalSum = sellInventoryItems(cheap);
    showNotify('Продано', `Продано ${cheap.length} предм. на +$${totalSum.toFixed(2)}`, 'success');
  };

  const handleSellEntireInventory = () => {
    const toSell = inventoryRef.current.filter((i) => !i.isLocked && !favoriteItems.includes(i.instanceId));
    const lockedCount = inventoryRef.current.length - toSell.length;
    if (toSell.length === 0) {
      if (lockedCount > 0) {
        showNotify('Все предметы защищены', `Под замком или в избранном: ${lockedCount}.`, 'warning');
      } else {
        showNotify('Инвентарь пуст', 'Нет предметов для продажи.', 'info');
      }
      return;
    }
    const totalSum = sellInventoryItems(toSell);
    showNotify(
      'Склад продан',
      `Продано ${toSell.length} предм. на сумму $${totalSum.toFixed(2)}${lockedCount > 0 ? ` (защищено: ${lockedCount})` : ''}`,
      'success'
    );
  };

  const handleClaimQuest = (quest: QuestItem) => {
    if (quest.claimed || quest.progress < quest.target) return;
    setQuests((prev) =>
      prev.map((q) => (q.id === quest.id ? { ...q, claimed: true } : q))
    );
    setBalance((b) => Number((b + quest.reward).toFixed(2)));
    setEloRating((e) => e + 150);
    playWinSound();
  };

  const theme = THEMES[themeMode] || THEMES.bright;

  // Filter & Sort Inventory
  const filteredInventory = useMemo(() => inventory
    .filter((i) => (invFilter === 'all' ? true : i.rarity === invFilter))
    .filter((i) => (wearFilter === null || (!i.isSticker && i.wear === wearFilter)) &&
      (!favoritesOnly || favoriteItems.includes(i.instanceId)))
    .sort((a, b) => {
      if (invSort === 'price_desc') return b.price - a.price;
      if (invSort === 'price_asc') return a.price - b.price;
      return b.obtainedAt - a.obtainedAt;
    }), [inventory, invFilter, invSort, wearFilter, favoritesOnly, favoriteItems]);
  const inventoryGroups = useMemo(() => {
    const groups = new Map<string, InventoryItem[]>();
    for (const item of filteredInventory) {
      const group = groups.get(item.templateId);
      if (group) group.push(item);
      else groups.set(item.templateId, [item]);
    }
    return groups;
  }, [filteredInventory]);

  if (!isLoaded) {
    return <View style={{ flex: 1, backgroundColor: theme.bgGradient[0] }} />;
  }

  // Filter & Sort Cases
  const filteredCases = INITIAL_CASES.filter((c) => {
    if (catalogCategory !== 'all' && c.category !== catalogCategory) return false;
    if (caseSearchQuery.trim() !== '') {
      const q = caseSearchQuery.trim().toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.items.some((i) => i.weapon.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
      );
    }
    return true;
  }).sort((a, b) => {
    if (casePriceSort === 'asc') return a.price - b.price;
    if (casePriceSort === 'desc') return b.price - a.price;
    return 0;
  });

  const filteredQuests =
    questFilter === 'all' ? quests : quests.filter((q) => q.difficulty === questFilter);
  const totalInventoryValue = inventory.reduce((acc, i) => acc + i.price, 0);
  const rankData = getRankByElo(eloRating);
  const cs2Rank = getCS2Rank(eloRating);
  const nextRankData = getNextCS2Rank(eloRating);
  const premierRating = getPremierRating(eloRating);
  const currentAvatar = CS2_AVATARS.find((a) => a.id === selectedAvatarId) || CS2_AVATARS[0];
  const bestPlayerSkin = [...inventory].sort((a, b) => b.price - a.price)[0];
  const isBankrupt = balance < 0.9 && inventory.length === 0;

  const currentSyncToken = user
    ? encodeCloudSyncToken({
        profile: user,
        balance,
        inventory,
        quests,
        eloRating,
        streakDay,
        lastClaimDate,
        updatedAt: Date.now(),
      })
    : '';

  const webPhoneFrame: any =
    Platform.OS === 'web'
      ? {
          maxWidth: wideLayout && (activeTab === 'minigames' || activeTab === 'inventory') ? 1050 : 440,
          width: '100%',
          height: '96%',
          maxHeight: 915,
          borderRadius: 32,
          borderWidth: 1,
          borderColor: theme.cardBorder,
          overflow: 'hidden',
        }
      : { flex: 1, width: '100%' };

  return (
    <View style={[styles.desktopStage, { backgroundColor: theme.isLight ? '#E3E7DE' : theme.bgGradient[0] }]}>
      <StatusBar
        barStyle={theme.isLight ? 'dark-content' : 'light-content'}
        backgroundColor={theme.headerBg}
      />

      <SafeAreaView
        style={[
          styles.phoneContainer,
          webPhoneFrame,
          { backgroundColor: theme.bgGradient[0] },
        ]}
      >
        <GameNotificationBanner
          notification={notification}
          onDismiss={() => setNotification(null)}
        />

        {!user ? (
          <AuthScreen
            onLoginSuccess={(profile, restoredData) => {
              setUser(profile);
              setOpeningStats(readOpeningStats((restoredData as AccountWithStats | undefined)?.openingStats));
              if (restoredData) {
                setBalance(restoredData.balance);
                setInventory(restoredData.inventory);
                if (restoredData.quests && restoredData.quests.length > 0) {
                  setQuests(restoredData.quests);
                }
                setEloRating(restoredData.eloRating);
                setStreakDay(restoredData.streakDay);
                setLastClaimDate(restoredData.lastClaimDate);
              }
            }}
          />
        ) : (
          <>
            {/* CLEAN MINIMALIST TOP HEADER */}
            <View
              style={[
                styles.topHeader,
                {
                  backgroundColor: theme.headerBg,
                  borderColor: theme.cardBorder,
                },
              ]}
            >
              <TouchableOpacity
                style={styles.profileChip}
                accessibilityRole="button"
                accessibilityLabel="Открыть профиль"
                onPress={() => {
                  setOpenedCaseScreen(null);
                  setActiveTab('profile');
                }}
              >
                <View style={[styles.avatarBox, { backgroundColor: theme.surfaceBg, borderColor: theme.cardBorder, borderWidth: 1 }]}>
                  {currentAvatar.image ? (
                    <CatalogImage
                      image={currentAvatar.image} label={currentAvatar.name}
                      style={styles.avatarImgSmall}
                      resizeMode="cover"
                    />
                  ) : (
                    <Ionicons name="person" size={16} color="#FFFFFF" />
                  )}
                </View>
                <View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Text
                      allowFontScaling={false}
                      numberOfLines={1}
                      style={[styles.brandName, { color: theme.textPrimary, maxWidth: 95 }]}
                    >
                      {user.nickname}
                    </Text>
                    <View style={[styles.premierHeaderBadge, { backgroundColor: premierRating.color }]}>
                      <Text allowFontScaling={false} style={styles.premierHeaderBadgeText}>
                        {premierRating.rating.toLocaleString()}
                      </Text>
                    </View>
                  </View>
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={[styles.rankTextMini, { color: theme.textSecondary, maxWidth: 120 }]}
                  >
                    {cs2Rank.nameRu}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.balanceGroup}>
                <TouchableOpacity
                  style={[styles.iconHeaderBtn, { backgroundColor: theme.surfaceBg }]}
                  onPress={() => setDailyModalOpen(true)}
                >
                  <Ionicons
                    name="gift-outline"
                    size={17}
                    color={canClaimDaily ? '#EAB308' : theme.textSecondary}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.iconHeaderBtn,
                    { backgroundColor: theme.surfaceBg },
                    activeTab === 'settings' && { borderColor: '#16A34A', borderWidth: 1.5 },
                  ]}
                  onPress={() => {
                    playClickSound();
                    setOpenedCaseScreen(null);
                    setActiveTab('settings');
                  }}
                >
                  <Ionicons
                    name="settings-outline"
                    size={17}
                    color={activeTab === 'settings' ? '#16A34A' : theme.textSecondary}
                  />
                </TouchableOpacity>

                <View style={[styles.walletPill, { backgroundColor: theme.surfaceBg }]}>
                  <Text style={[styles.walletLabel, { color: theme.textSecondary }]}>Баланс</Text>
                  <Text allowFontScaling={false} style={[styles.walletAmount, { color: theme.accent }]}>${balance.toFixed(2)}</Text>
                </View>
              </View>
            </View>

            {/* BANKRUPTCY BANNER */}
            {isBankrupt && (
              <View style={[styles.bankruptBar, { backgroundColor: theme.cardBg, borderColor: theme.cardBorder }]}>
                <Text style={[styles.bankruptText, { color: theme.textSecondary }]}>
                  Баланс $0.00 • Заработайте на кейсы в Цехе сборки
                </Text>
                <TouchableOpacity
                  style={styles.bankruptBtn}
                  onPress={() => {
                    setOpenedCaseScreen(null);
                    setRequestedMiniGame('clicker');
                    setActiveTab('minigames');
                  }}
                >
                  <Text style={styles.bankruptBtnText}>Цех (+$0.50)</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* MAIN CONTENT AREA */}
            <View style={styles.mainContentWrap}>
              {/* FULL-SCREEN CS2 CASE INSPECTION & OPENING SCREEN */}
              {activeTab === 'cases' && openedCaseScreen ? (
                <CS2CaseScreen
                  caseItem={openedCaseScreen}
                  balance={balance}
                  themeMode={themeMode}
                  fastSpin={fastSpin}
                  onToggleFastSpin={() => setFastSpin((v) => !v)}
                  onBack={() => setOpenedCaseScreen(null)}
                  onOpenCases={handleOpenCases}
                  onSellDrops={sellInventoryItems}
                  onInspectDrop={(won) => setInspectedSkin(won)}
                  onPreviewTemplate={handlePreviewTemplate}
                />
              ) : activeTab === 'inventory' && showCollections ? (
                <>
                <View style={{ flex: 1, display: albumCase ? 'none' : 'flex' }}>
                <CollectionAlbum
                  inventory={inventory}
                  themeMode={themeMode}
                  onBack={() => setShowCollections(false)}
                  onOpenCase={setAlbumCase}
                  favoriteSeries={extras.favoriteSeries ?? []}
                  onToggleFavorite={(id) => updateExtras((current) => {
                    const favorites = current.favoriteSeries ?? [];
                    return { ...current, favoriteSeries: favorites.includes(id) ? favorites.filter((entry) => entry !== id) : [...favorites, id] };
                  })}
                />
                </View>
                {albumCase && <CS2CaseScreen
                  caseItem={albumCase}
                  balance={balance}
                  themeMode={themeMode}
                  fastSpin={fastSpin}
                  onToggleFastSpin={() => setFastSpin((value) => !value)}
                  onBack={() => setAlbumCase(null)}
                  onOpenCases={handleOpenCases}
                  onSellDrops={sellInventoryItems}
                  onInspectDrop={setInspectedSkin}
                  onPreviewTemplate={handlePreviewTemplate}
                />}
                </>
              ) : activeTab === 'inventory' ? (
                <FlatList
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 24 }}
                  showsVerticalScrollIndicator={false}
                  data={groupInventory ? Array.from(inventoryGroups.values()).flatMap((items) =>
                    items[0].templateId === openGroup ? items : items.slice(0, 1)) : filteredInventory}
                  numColumns={2}
                  initialNumToRender={8}
                  maxToRenderPerBatch={8}
                  windowSize={5}
                  columnWrapperStyle={styles.invGrid}
                  keyExtractor={(item) => item.instanceId}
                  ListHeaderComponent={
                    <View>
                      <Text accessibilityRole="header" style={[styles.pageHeading, { color: theme.textPrimary }]}>Инвентарь</Text>
                      <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
                        {([['Дубликаты', groupInventory, () => setGroupInventory(!groupInventory)],
                          ['Избранное', favoritesOnly, () => setFavoritesOnly(!favoritesOnly)]] as const).map(([label, active, toggle]) => (
                          <TouchableOpacity key={label} accessibilityState={{ selected: active }} onPress={toggle}
                            style={[styles.sortMiniBtn, { backgroundColor: active ? theme.accent : theme.surfaceBg }]}>
                            <Text style={{ color: active ? '#fff' : theme.textPrimary }}>{label}</Text>
                          </TouchableOpacity>
                        ))}
                        {([null, 'FN', 'MW', 'FT', 'WW', 'BS'] as const).map((wear) => (
                          <TouchableOpacity key={wear ?? 'all'} accessibilityState={{ selected: wearFilter === wear }} onPress={() => setWearFilter(wear)}
                            style={[styles.sortMiniBtn, { backgroundColor: wearFilter === wear ? theme.accent : theme.surfaceBg }]}>
                            <Text style={{ color: wearFilter === wear ? '#fff' : theme.textPrimary }}>{wear ?? 'Любой износ'}</Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                      <TouchableOpacity accessibilityRole="button" onPress={() => setShowCollections(true)}>
                        <LiquidGlassCard themeMode={themeMode} style={styles.invSummaryCard}>
                          <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>Коллекции ›</Text>
                        </LiquidGlassCard>
                      </TouchableOpacity>
                      <LiquidGlassCard themeMode={themeMode} style={styles.invSummaryCard}>
                        <View style={styles.invSummaryRow}>
                          <View style={{ width: '100%' }}>
                            <Text style={[styles.invTotalLabel, { color: theme.textSecondary }]}>
                              Предметов на складе: {inventory.length}
                            </Text>
                            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.invTotalValue, { color: theme.textPrimary }]}>
                              ${totalInventoryValue.toFixed(2)}
                            </Text>
                          </View>

                          <View style={styles.invActions}>
                            <TouchableOpacity
                              style={[styles.invActionBtn, { backgroundColor: theme.surfaceBg }]}
                              onPress={handleSellAllCheap}
                            >
                              <Text style={[styles.invActionBtnText, { color: theme.textPrimary }]}>
                                Продать дешёвые
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.invActionBtn, { backgroundColor: theme.accent }]}
                              onPress={handleSellEntireInventory}
                            >
                              <Text style={[styles.invActionBtnText, { color: '#FFFFFF' }]}>
                                Продать всё
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>

                        {/* Sort & Rarity Filter */}
                        <View style={[styles.rowBetween, { marginTop: 12 }]}>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            {(
                              ['all', 'gold', 'covert', 'classified', 'restricted', 'milspec'] as const
                            ).map((rKey) => {
                              const active = invFilter === rKey;
                              return (
                                <TouchableOpacity
                                  key={rKey}
                                  onPress={() => setInvFilter(rKey)}
                                  style={[
                                    styles.filterChip,
                                    {
                                      backgroundColor: active ? theme.accent : theme.surfaceBg,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.filterChipText,
                                      { color: active ? '#FFFFFF' : theme.textSecondary },
                                    ]}
                                  >
                                    {rKey === 'all' ? 'Все' : RARITIES[rKey].name}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>

                          <TouchableOpacity
                            onPress={() =>
                              setInvSort((s) =>
                                s === 'price_desc'
                                  ? 'price_asc'
                                  : s === 'price_asc'
                                  ? 'recent'
                                  : 'price_desc'
                              )
                            }
                            style={[styles.sortMiniBtn, { backgroundColor: theme.surfaceBg }]}
                          >
                            <Ionicons name="funnel-outline" size={12} color={theme.textSecondary} />
                            <Text style={{ color: theme.textSecondary, fontSize: 10, fontWeight: '700' }}>
                              {invSort === 'price_desc'
                                ? 'Дорогие'
                                : invSort === 'price_asc'
                                ? 'Дешёвые'
                                : 'Новые'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </LiquidGlassCard>
                    </View>
                  }
                  ListEmptyComponent={
                        <View style={styles.emptyBox}>
                          <Ionicons name="cube-outline" size={40} color={theme.textMuted} />
                          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                            На складе пока нет предметов
                          </Text>
                        </View>
                  }
                  renderItem={({ item }) => (
                    <View style={styles.invColumn}>
                      <View style={styles.invCardActions}>
                        {groupInventory && (inventoryGroups.get(item.templateId)?.length ?? 0) > 1 && (
                          <TouchableOpacity onPress={() => setOpenGroup(openGroup === item.templateId ? null : item.templateId)}>
                            <Text style={{ color: theme.accent }}>×{inventoryGroups.get(item.templateId)?.length} {openGroup === item.templateId ? '−' : '+'}</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity accessibilityLabel="Избранный экземпляр" accessibilityState={{ selected: favoriteItems.includes(item.instanceId) }}
                          onPress={() => updateExtras((current) => {
                            const ids = current.favoriteItems ?? [];
                            return { ...current, favoriteItems: ids.includes(item.instanceId) ? ids.filter((id) => id !== item.instanceId) : [...ids, item.instanceId] };
                          })}>
                          <Text style={{ color: theme.accent, fontSize: 19 }}>{favoriteItems.includes(item.instanceId) ? '★' : '☆'}</Text>
                        </TouchableOpacity>
                      </View>
                    <SkinCard
                      item={item}
                      fillColumn
                      themeMode={themeMode}
                      onPress={() => setInspectedSkin(item)}
                      actionLabel={favoriteItems.includes(item.instanceId) ? undefined : `Продать $${item.price.toFixed(2)}`}
                      onAction={favoriteItems.includes(item.instanceId) ? undefined : () => handleSellItem(item)}
                    />
                    </View>
                  )}
                />
              ) : (
                <ScrollView
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 24 }}
                  showsVerticalScrollIndicator={false}
                >
                  {/* ==================== TAB 1: CASES CATALOG ==================== */}
                  {activeTab === 'cases' && (
                    <View>
                      <Text accessibilityRole="header" style={[styles.pageHeading, { color: theme.textPrimary }]}>Каталог</Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.catalogTabsRow}
                      >
                        {[
                          { key: 'all', title: 'Все кейсы' },
                          { key: 'base_cases', title: 'Официальные' },
                          { key: 'black_market', title: 'Чёрный рынок' },
                          { key: 'capsules', title: 'Капсулы' },
                          { key: 'souvenir', title: 'Сувенирные' },
                        ].map((cat) => {
                          const active = catalogCategory === cat.key;
                          return (
                            <TouchableOpacity
                              key={cat.key}
                              onPress={() => setCatalogCategory(cat.key as CatalogCategory | 'all')}
                              style={[
                                styles.catChip,
                                {
                                  backgroundColor: active ? theme.accent : theme.cardBg,
                                  borderColor: theme.cardBorder,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.catChipText,
                                  { color: active ? '#FFFFFF' : theme.textSecondary },
                                ]}
                              >
                                {cat.title}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      {/* Search & Price Sort Row */}
                      <View style={styles.searchSortRow}>
                        <View
                          style={[
                            styles.searchBox,
                            {
                              backgroundColor: theme.cardBg,
                              borderColor: theme.cardBorder,
                            },
                          ]}
                        >
                          <Ionicons name="search-outline" size={15} color={theme.textMuted} />
                          <TextInput
                            placeholder="Найти контейнер"
                            accessibilityLabel="Поиск контейнера"
                            placeholderTextColor={theme.textMuted}
                            value={caseSearchQuery}
                            onChangeText={setCaseSearchQuery}
                            style={[styles.searchInput, { color: theme.textPrimary }]}
                          />
                        </View>

                        <TouchableOpacity
                          onPress={() => {
                            playClickSound();
                            setCasePriceSort((prev) =>
                              prev === 'default' ? 'asc' : prev === 'asc' ? 'desc' : 'default'
                            );
                          }}
                          style={[
                            styles.sortBtn,
                            {
                              backgroundColor: theme.cardBg,
                              borderColor: theme.cardBorder,
                            },
                          ]}
                        >
                          <Ionicons name="swap-vertical-outline" size={14} color={theme.textSecondary} />
                          <Text style={[styles.sortBtnText, { color: theme.textSecondary }]}>
                            {casePriceSort === 'asc'
                              ? 'Дешёвые'
                              : casePriceSort === 'desc'
                              ? 'Дорогие'
                              : 'Цена'}
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View style={styles.bentoCaseGrid}>
                        {filteredCases.map((caseObj) => (
                          <TouchableOpacity
                            key={caseObj.id}
                            activeOpacity={0.85}
                            onPress={() => {
                              playClickSound();
                              setOpenedCaseScreen(caseObj);
                            }}
                            style={[
                              styles.caseCard,
                              {
                                backgroundColor: theme.cardBg,
                                borderColor: theme.cardBorder,
                              },
                            ]}
                            accessibilityRole="button"
                          >
                            <View style={[
                              styles.caseImgWrap,
                              { backgroundColor: theme.surfaceBg },
                              caseObj.category === 'black_market' && {
                                backgroundColor: '#22242D',
                                borderBottomWidth: 2,
                                borderBottomColor: caseObj.accentColor,
                              },
                            ]}>
                              <CatalogImage
                                image={caseObj.image}
                                label={caseObj.name}
                                style={styles.caseImg}
                                resizeMode="contain"
                              />
                            </View>
                            <View style={styles.caseDetails}>
                              <Text numberOfLines={2} style={[styles.caseTitle, { color: theme.textPrimary }]}>
                                {caseObj.name.replace('Кейс ', '').replace('Капсула ', '')}
                              </Text>
                              <Text numberOfLines={1} style={[styles.caseSubtitle, { color: theme.textSecondary }]}>
                                {caseObj.items.length} предм. · {caseObj.subtitle}
                              </Text>
                              {caseObj.badgeTag && (
                                <Text numberOfLines={1} style={[styles.caseTag, { color: theme.accent }]}>
                                  {caseObj.badgeTag}
                                </Text>
                              )}
                            </View>
                            <View style={styles.casePriceColumn}>
                              <Text style={[styles.casePriceBadge, { color: theme.accent }]}>
                                ${caseObj.price.toFixed(2)}
                              </Text>
                              <Ionicons name="chevron-forward-outline" size={15} color={theme.textMuted} />
                            </View>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}

                  {/* ==================== TAB 3: MINI-GAMES ==================== */}
                  {activeTab === 'minigames' && (
                    <MiniGamesHub
                      balance={balance}
                      inventory={inventory}
                      themeMode={themeMode}
                      defaultFastSpin={fastSpin}
                      initialGame={requestedMiniGame}
                      onChangeBalance={(delta) =>
                        setBalance((b) => Number((b + delta).toFixed(2)))
                      }
                      onAddInventoryItem={(item) => setInventory((prev) => [item, ...prev])}
                      onRemoveInventoryItems={(ids) =>
                        setInventory((prev) => prev.filter((i) => !ids.includes(i.instanceId)))
                      }
                      onRecordGameWin={(isUpgrade) => {
                        setEloRating((e) => e + (isUpgrade ? 220 : 140));
                        incrementQuest('win_games', 1);
                        if (isUpgrade) incrementQuest('upgrade_win', 1);
                      }}
                      onSaveBattle={saveBattle}
                      battleHistory={extras.history}
                      battleScenarios={extras.scenarios}
                      onSaveScenario={(scenario) => updateExtras((current) => ({
                        ...current,
                        scenarios: [scenario, ...current.scenarios.filter(({ name }) => name !== scenario.name)].slice(0, 20),
                      }))}
                      onNotify={showNotify}
                    />
                  )}

                  {/* ==================== TAB 4: QUESTS ==================== */}
                  {activeTab === 'quests' && (
                    <View>
                      <Text style={[styles.sectionHeader, { color: theme.textPrimary }]}>
                        Контракты и миссии
                      </Text>

                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={{ marginBottom: 12 }}
                      >
                        {(
                          [
                            { id: 'all', label: 'Все' },
                            { id: 'daily', label: 'Ежедневные' },
                            { id: 'battle', label: 'Игры и битвы' },
                            { id: 'collector', label: 'Коллекция' },
                            { id: 'hardcore', label: 'Хардкор' },
                          ] as const
                        ).map((qf) => {
                          const active = questFilter === qf.id;
                          return (
                            <TouchableOpacity
                              key={qf.id}
                              onPress={() => setQuestFilter(qf.id)}
                              style={[
                                styles.filterChip,
                                {
                                  backgroundColor: active ? '#16A34A' : theme.cardBg,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.filterChipText,
                                  { color: active ? '#FFFFFF' : theme.textSecondary },
                                ]}
                              >
                                {qf.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      {filteredQuests.map((q) => {
                        const completed = q.progress >= q.target;
                        const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
                        return (
                          <LiquidGlassCard
                            key={q.id}
                            themeMode={themeMode}
                            style={styles.questCard}
                          >
                            <View style={styles.questRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.questTitle, { color: theme.textPrimary }]}>
                                  {q.title}
                                </Text>
                                <Text style={[styles.questDesc, { color: theme.textSecondary }]}>
                                  {q.description}
                                </Text>
                                <View
                                  style={[
                                    styles.questBarBg,
                                    { backgroundColor: theme.surfaceBg },
                                  ]}
                                >
                                  <View style={[styles.questBarFill, { width: `${pct}%` }]} />
                                </View>
                                <Text style={[styles.questProg, { color: theme.textMuted }]}>
                                  {q.progress} / {q.target}
                                </Text>
                              </View>
                              <TouchableOpacity
                                disabled={!completed || q.claimed}
                                onPress={() => handleClaimQuest(q)}
                                style={[
                                  styles.questBtn,
                                  { backgroundColor: theme.surfaceBg },
                                  completed && !q.claimed && { backgroundColor: '#16A34A' },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.questBtnText,
                                    {
                                      color:
                                        completed && !q.claimed
                                          ? '#FFFFFF'
                                          : theme.textSecondary,
                                    },
                                  ]}
                                >
                                  {q.claimed ? 'Готово' : `+$${q.reward}`}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </LiquidGlassCard>
                        );
                      })}
                    </View>
                  )}

                  {/* ==================== TAB 5: PROFILE ==================== */}
                  {activeTab === 'profile' && (
                    <View>
                      {/* CS2 Rank & Premier Rating Card */}
                      <LiquidGlassCard themeMode={themeMode} style={styles.profileCard}>
                        <View style={styles.profileTopRow}>
                          <View style={[styles.avatarBoxLarge, { borderColor: currentAvatar.color, borderWidth: 2 }]}>
                            {currentAvatar.image ? (
                              <CatalogImage
                                image={currentAvatar.image} label={currentAvatar.name}
                                style={styles.avatarImgLarge}
                                resizeMode="cover"
                              />
                            ) : (
                              <Ionicons name="person" size={28} color="#FFFFFF" />
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text
                                allowFontScaling={false}
                                numberOfLines={1}
                                style={[styles.profileNick, { color: theme.textPrimary }]}
                              >
                                {user.nickname}
                              </Text>
                              <View style={[styles.premierHeaderBadge, { backgroundColor: premierRating.color }]}>
                                <Text allowFontScaling={false} style={styles.premierHeaderBadgeText}>
                                  {premierRating.rating.toLocaleString()}
                                </Text>
                              </View>
                            </View>
                            <Text
                              allowFontScaling={false}
                              numberOfLines={1}
                              style={[styles.profileAgentName, { color: currentAvatar.color }]}
                            >
                              {currentAvatar.fullName}
                            </Text>
                            <Text
                              allowFontScaling={false}
                              numberOfLines={1}
                              style={[styles.profileEmail, { color: theme.textSecondary }]}
                            >
                              {currentAvatar.fraction} • {currentAvatar.teamName}
                            </Text>
                          </View>
                        </View>

                        {/* CS2 Rank Badge & Progress */}
                        <View style={[styles.cs2RankShowcase, { backgroundColor: theme.surfaceBg }]}>
                          <View style={styles.cs2RankTitleRow}>
                            <Ionicons name={cs2Rank.icon as any} size={20} color={premierRating.color} />
                            <Text
                              allowFontScaling={false}
                              style={[styles.cs2RankTitleText, { color: theme.textPrimary }]}
                            >
                              {cs2Rank.nameRu} ({cs2Rank.name})
                            </Text>
                          </View>

                          <View style={styles.rankProgressBarBg}>
                            <View
                              style={[
                                styles.rankProgressBarFill,
                                {
                                  width: `${Math.round(nextRankData.progress * 100)}%`,
                                  backgroundColor: premierRating.color,
                                },
                              ]}
                            />
                          </View>
                          <Text
                            allowFontScaling={false}
                            style={[styles.rankProgressHint, { color: theme.textMuted }]}
                          >
                            {nextRankData.nextRank
                              ? `Прогресс ${Math.round(nextRankData.progress * 100)}% • До ${nextRankData.nextRank.nameRu}: ${nextRankData.needed} ELO`
                              : 'Максимальное звание CS2 достигнуто!'}
                          </Text>
                        </View>

                        {/* Avatar Picker (Original CS2 Agents) */}
                        <View style={styles.avatarPickerSection}>
                          <Text
                            allowFontScaling={false}
                            style={[styles.avatarPickerTitle, { color: theme.textSecondary }]}
                          >
                            Выбор агента
                          </Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.avatarScroll} contentContainerStyle={{ gap: 8 }}>
                            {CS2_AVATARS.map((av) => {
                              const active = selectedAvatarId === av.id;
                              return (
                                <TouchableOpacity
                                  key={av.id}
                                  onPress={() => {
                                    playClickSound();
                                    setSelectedAvatarId(av.id);
                                  }}
                                  style={[
                                    styles.avatarPickerItem,
                                    { backgroundColor: theme.surfaceBg },
                                    active && { borderColor: av.color },
                                  ]}
                                >
                                  <CatalogImage
                                    image={av.image} label={av.name}
                                    style={styles.avatarPickerImg}
                                    resizeMode="cover"
                                  />
                                  <View style={{ flex: 1 }}>
                                    <Text
                                      allowFontScaling={false}
                                      numberOfLines={1}
                                      style={[styles.avatarPickerName, { color: theme.textPrimary }]}
                                    >
                                      {av.name}
                                    </Text>
                                    <Text
                                      allowFontScaling={false}
                                      numberOfLines={1}
                                      style={[styles.avatarPickerTeam, { color: av.color }]}
                                    >
                                      {av.teamName}
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        </View>

                        {/* Stats Grid */}
                        <View style={styles.statsGrid}>
                          <View style={[styles.statBox, { backgroundColor: theme.surfaceBg }]}>
                            <Text style={[styles.statVal, { color: theme.textPrimary }]}>
                              ${balance.toFixed(2)}
                            </Text>
                            <Text style={[styles.statLbl, { color: theme.textSecondary }]}>
                              Баланс
                            </Text>
                          </View>
                          <View style={[styles.statBox, { backgroundColor: theme.surfaceBg }]}>
                            <Text style={[styles.statVal, { color: theme.textPrimary }]}>
                              {inventory.length}
                            </Text>
                            <Text style={[styles.statLbl, { color: theme.textSecondary }]}>
                              Скинов
                            </Text>
                          </View>
                          <View style={[styles.statBox, { backgroundColor: theme.surfaceBg }]}>
                            <Text style={[styles.statVal, { color: '#16A34A' }]}>
                              ${totalInventoryValue.toFixed(2)}
                            </Text>
                            <Text style={[styles.statLbl, { color: theme.textSecondary }]}>
                              Стоимость
                            </Text>
                          </View>
                          <View style={[styles.statBox, { backgroundColor: theme.surfaceBg }]}>
                            <Text style={[styles.statVal, { color: '#EAB308' }]}>
                              {inventory.filter((i) => i.isLocked).length}
                            </Text>
                            <Text style={[styles.statLbl, { color: theme.textSecondary }]}>
                              Под замком 🔒
                            </Text>
                          </View>
                        </View>

                        <Text style={[styles.dailyCareTitle, { color: theme.textPrimary, marginTop: 12 }]}>
                          Статистика кейсов и продаж
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 6 }}>
                          {[
                            ['Открыто кейсов', String(openingStats.opened)],
                            ['Потрачено на кейсы', '$' + openingStats.spent.toFixed(2)],
                            ['Стоимость дропа', '$' + openingStats.dropValue.toFixed(2)],
                            ['Выручка от продаж', '$' + openingStats.saleRevenue.toFixed(2)],
                          ].map(([label, value]) => (
                            <View key={label} style={{ width: '50%', paddingVertical: 6 }}>
                              <Text style={[styles.statVal, { color: theme.textPrimary }]}>{value}</Text>
                              <Text style={[styles.statLbl, { color: theme.textSecondary }]}>{label}</Text>
                            </View>
                          ))}
                        </View>

                        <View style={[styles.profileStatsPanel, { backgroundColor: theme.surfaceBg }]}>
                          <Text style={[styles.profileSectionTitle, { color: theme.textPrimary }]}>Редкость на складе</Text>
                          {Object.entries(RARITIES).map(([key, rarity]) => (
                            <View key={key} style={styles.profileStatsRow}>
                              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: rarity.color }} />
                              <Text style={[styles.profileStatsCaption, { color: theme.textSecondary }]}>{rarity.name}</Text>
                              <Text style={[styles.profileStatsNumber, { color: theme.textPrimary }]}>
                                {inventory.filter((item) => item.rarity === key).length}
                              </Text>
                            </View>
                          ))}
                        </View>
                        <View style={[styles.profileStatsPanel, { backgroundColor: theme.surfaceBg }]}>
                          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showBalanceHistory }}
                            onPress={() => setShowBalanceHistory((visible) => !visible)} style={styles.profileStatsRow}>
                            <Text style={[styles.profileHistoryTitle, { color: theme.textPrimary }]}>История баланса</Text>
                            <Ionicons name={showBalanceHistory ? 'chevron-up' : 'chevron-down'} size={18} color={theme.textSecondary} />
                          </TouchableOpacity>
                          {showBalanceHistory && (extras.balanceLog ?? []).length === 0 && (
                            <Text style={{ color: theme.textSecondary }}>Записей пока нет</Text>
                          )}
                          {showBalanceHistory && (extras.balanceLog ?? []).slice(0, 10).map(({ date, delta, balance: amount }, index) => (
                            <View key={date + '-' + index} style={[styles.profileStatsRow, styles.profileHistoryEntry, { borderColor: theme.cardBorder }]}>
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={{ color: theme.textPrimary, fontSize: 13 }}>{delta > 0 ? 'Поступление' : 'Списание'}</Text>
                                <Text style={{ color: theme.textSecondary, fontSize: 11 }}>{new Date(date).toLocaleString('ru-RU')}</Text>
                              </View>
                              <View style={{ alignItems: 'flex-end', maxWidth: '56%' }}>
                                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.profileStatsNumber, { color: delta > 0 ? theme.accent : theme.textPrimary }]}>
                                  {delta > 0 ? '+' : '−'}{Math.abs(delta).toFixed(2)}
                                </Text>
                                <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.textSecondary, fontSize: 11 }}>
                                  Баланс {amount.toFixed(2)}
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>
                        <Text style={[styles.dailyCareTitle, { color: theme.textPrimary, marginTop: 12 }]}>Битвы по правилам</Text>
                        {([['normal', 'Обычный'], ['clutch', 'Клатч'], ['reverse', 'Реверс'], ['terminal', 'Терминал'], ['shared', 'Общий']] as const).map(([mode, label]) => {
                          const matches = extras.history.filter((record) => record.mode === mode);
                          return <Text key={mode} style={{ color: theme.textSecondary }}>{label} · {matches.length} из последних 20 битв</Text>;
                        })}
                        {/* Daily Care Package Trigger */}
                        <TouchableOpacity
                          style={[styles.dailyCareBtn, { backgroundColor: theme.surfaceBg }]}
                          onPress={() => setDailyModalOpen(true)}
                        >
                          <Ionicons name="gift" size={18} color="#EAB308" />
                          <View style={{ flex: 1, marginLeft: 8 }}>
                            <Text style={[styles.dailyCareTitle, { color: theme.textPrimary }]}>
                              Календарь наград CS2
                            </Text>
                            <Text style={[styles.dailyCareSub, { color: theme.textSecondary }]}>
                              Серия: День {streakDay} из 7 • В конце гарантированный Нож ★
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.settingBtn, { backgroundColor: theme.surfaceBg }]}
                          onPress={() => setUser(null)}
                        >
                          <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 12 }}>
                            Сменить аккаунт
                          </Text>
                        </TouchableOpacity>
                      </LiquidGlassCard>

                      <LiquidGlassCard themeMode={themeMode} style={styles.profileCard}>
                        <Text style={[styles.profileSectionTitle, { color: theme.textPrimary }]}>Витрина скинов</Text>
                        {showcase.length === 0 && <Text style={{ color: theme.textSecondary }}>Выбери до четырёх предметов со склада.</Text>}
                        {showcase.map((item, index) => (
                          <View key={item.instanceId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 6 }}>
                            <CatalogImage image={item.image} label={item.name} style={{ width: 92, height: 62 }} resizeMode="contain" />
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>{item.name}</Text>
                              <Text style={{ color: theme.textSecondary }}>{[item.wearName, new Date(item.obtainedAt).toLocaleDateString('ru-RU')].filter(Boolean).join(' · ')}</Text>
                            </View>
                            {showcaseEditing && index > 0 && (
                              <TouchableOpacity accessibilityLabel="Поднять предмет в витрине" onPress={() => updateExtras((current) => {
                                const ids = showcase.map(({ instanceId }) => instanceId);
                                [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
                                return { ...current, showcase: ids };
                              })}>
                                <Text style={{ color: theme.accent, padding: 8 }}>↑</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ))}
                        <TouchableOpacity onPress={() => setShowcaseEditing((editing) => !editing)} style={{ paddingVertical: 10 }}>
                          <Text style={{ color: theme.accent }}>{showcaseEditing ? 'Готово' : 'Настроить витрину'}</Text>
                        </TouchableOpacity>
                        {showcaseEditing && (
                          <ScrollView horizontal showsHorizontalScrollIndicator>
                            {inventory.map((item) => {
                              const pinned = showcase.some(({ instanceId }) => instanceId === item.instanceId);
                              return (
                                <TouchableOpacity key={item.instanceId} accessibilityState={{ selected: pinned }}
                                  disabled={!pinned && showcase.length >= 4}
                                  onPress={() => updateExtras((current) => {
                                    const ids = current.showcase.filter((id) => inventory.some(({ instanceId }) => instanceId === id));
                                    return { ...current, showcase: ids.includes(item.instanceId) ? ids.filter((id) => id !== item.instanceId) : [...ids, item.instanceId].slice(0, 4) };
                                  })}
                                  style={{ width: 104, padding: 8, marginRight: 6, borderWidth: 1, borderRadius: 8, borderColor: pinned ? theme.accent : theme.cardBorder }}>
                                  <CatalogImage image={item.image} label={item.name} style={{ width: 82, height: 54 }} resizeMode="contain" />
                                  <Text numberOfLines={2} style={{ color: theme.textPrimary }}>{item.name}</Text>
                                  <Text style={{ color: theme.textSecondary }}>{pinned ? 'Убрать' : 'Выбрать'}</Text>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        )}
                      </LiquidGlassCard>
                      <LeaderboardSection
                        playerNickname={user.nickname}
                        playerElo={eloRating}
                        playerNetWorth={balance + totalInventoryValue}
                        playerBestSkin={
                          bestPlayerSkin
                            ? `${bestPlayerSkin.weapon} | ${bestPlayerSkin.name}`
                            : 'Новичок CS2'
                        }
                      />
                    </View>
                  )}

                  {/* ==================== TAB 6: SETTINGS ==================== */}
                  {activeTab === 'settings' && (
                    <View>
                      <LiquidGlassCard themeMode={themeMode} style={styles.settingsCard}>
                        <Text style={[styles.sectionHeader, { color: theme.textPrimary }]}>
                          Настройки
                        </Text>

                        {QA_TEST_CREDITS_ENABLED && (
                          <TouchableOpacity
                            accessibilityRole="button"
                            disabled={qaCreditsClaimed || savingOpening}
                            onPress={() => { void claimQaCredits(); }}
                            style={[styles.settingBtn, { backgroundColor: theme.surfaceBg }]}
                          >
                            <Text style={{ fontSize: 14, fontWeight: '700', color: qaCreditsClaimed ? theme.textSecondary : theme.accent }}>
                              {qaCreditsClaimed ? 'Тестовые средства получены' : 'Начислить $100 000 игровых средств'}
                            </Text>
                          </TouchableOpacity>
                        )}

                        <Text style={[styles.settingsSubTitle, { color: theme.textSecondary }]}>
                          ТЕМА ОФОРМЛЕНИЯ
                        </Text>
                        {(Object.values(THEMES) as (typeof THEMES)['obsidian'][]).map((t) => {
                          const active = themeMode === t.id;
                          return (
                            <TouchableOpacity
                              key={t.id}
                              onPress={() => {
                                playClickSound();
                                setThemeMode(t.id);
                              }}
                              style={[
                                styles.themeOptionRow,
                                {
                                  backgroundColor: theme.surfaceBg,
                                  borderColor: active ? '#16A34A' : theme.cardBorder,
                                },
                              ]}
                            >
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={[
                                    styles.themeOptionTitle,
                                    { color: theme.textPrimary },
                                  ]}
                                >
                                  {t.name}
                                </Text>
                                <Text
                                  style={[
                                    styles.themeOptionSub,
                                    { color: theme.textSecondary },
                                  ]}
                                >
                                  {t.subtitle}
                                </Text>
                              </View>
                              <Ionicons
                                name={active ? 'checkmark-circle' : 'ellipse-outline'}
                                size={20}
                                color={active ? '#16A34A' : theme.textMuted}
                              />
                            </TouchableOpacity>
                          );
                        })}

                        <Text
                          style={[
                            styles.settingsSubTitle,
                            { color: theme.textSecondary, marginTop: 14 },
                          ]}
                        >
                          ИГРОВОЙ ПРОЦЕСС
                        </Text>

                        <TouchableOpacity
                          style={[
                            styles.toggleSettingRow,
                            { backgroundColor: theme.surfaceBg },
                          ]}
                          onPress={() => setFastSpin((v) => !v)}
                        >
                          <Text style={[styles.toggleTitle, { color: theme.textPrimary }]}>
                            Быстрое открытие кейсов
                          </Text>
                          <Text
                            style={{
                              color: fastSpin ? '#16A34A' : theme.textMuted,
                              fontWeight: '800',
                            }}
                          >
                            {fastSpin ? 'ВКЛ' : 'ВЫКЛ'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.toggleSettingRow,
                            { backgroundColor: theme.surfaceBg },
                          ]}
                          onPress={() => {
                            const next = !soundOn;
                            setSoundOn(next);
                            setSoundEnabled(next);
                          }}
                        >
                          <Text style={[styles.toggleTitle, { color: theme.textPrimary }]}>
                            Звуковые эффекты
                          </Text>
                          <Text
                            style={{
                              color: soundOn ? '#16A34A' : theme.textMuted,
                              fontWeight: '800',
                            }}
                          >
                            {soundOn ? 'ВКЛ' : 'ВЫКЛ'}
                          </Text>
                        </TouchableOpacity>

                        <Text
                          style={[
                            styles.settingsSubTitle,
                            { color: theme.textSecondary, marginTop: 14 },
                          ]}
                        >
                          КОД СИНХРОНИЗАЦИИ АККАУНТА
                        </Text>
                        {Platform.OS === 'web' && (
                          <View style={{ gap: 8, marginVertical: 10 }}>
                            <TouchableOpacity style={styles.syncImportBtn} onPress={exportBackup}>
                              <Text style={styles.syncImportBtnText}>Скачать резервную копию</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.settingBtn} onPress={readBackup}>
                              <Text style={{ color: theme.textPrimary }}>Выбрать файл копии</Text>
                            </TouchableOpacity>
                            {backupPreview && (
                              <View style={{ gap: 8 }}>
                                <Text style={{ color: theme.textPrimary }}>{backupPreview.user?.nickname} · {backupPreview.user?.email}</Text>
                                <Text style={{ color: theme.textSecondary }}>
                                  Предметов: {backupPreview.inventory.length} · Баланс: {backupPreview.balance.toFixed(2)}
                                </Text>
                                <Text style={{ color: theme.textSecondary }}>Восстановление заменит игровой прогресс этого профиля.</Text>
                                <TouchableOpacity style={styles.syncImportBtn} onPress={restoreBackup}>
                                  <Text style={styles.syncImportBtnText}>Восстановить из файла</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => setBackupPreview(null)}>
                                  <Text style={{ color: theme.textPrimary }}>Отмена</Text>
                                </TouchableOpacity>
                              </View>
                            )}
                          </View>
                        )}
                        <TextInput
                          value={currentSyncToken}
                          editable={false}
                          selectTextOnFocus
                          style={[
                            styles.syncCodeBox,
                            {
                              color: theme.textPrimary,
                              backgroundColor: theme.surfaceBg,
                              borderColor: theme.cardBorder,
                            },
                          ]}
                        />

                        <TextInput
                          placeholder="Вставьте код CS2SYNC- для загрузки..."
                          placeholderTextColor={theme.textMuted}
                          value={importSyncInput}
                          onChangeText={setImportSyncInput}
                          style={[
                            styles.syncCodeBox,
                            {
                              color: theme.textPrimary,
                              backgroundColor: theme.surfaceBg,
                              borderColor: theme.cardBorder,
                              marginTop: 8,
                            },
                          ]}
                        />
                        <TouchableOpacity
                          style={styles.syncImportBtn}
                          onPress={() => {
                            const decoded = decodeCloudSyncToken(importSyncInput);
                            if (!decoded) {
                              showNotify('Ошибка кода', 'Проверьте код CS2SYNC-', 'error');
                              return;
                            }
                            previousBalance.current = null;
                            setUser(decoded.profile);
                            setOpeningStats(readOpeningStats((decoded as AccountWithStats).openingStats));
                            setBalance(decoded.balance);
                            setInventory(decoded.inventory);
                            setEloRating(decoded.eloRating);
                            setImportSyncInput('');
                            showNotify('Готово', 'Прогресс синхронизирован', 'success');
                          }}
                        >
                          <Text style={styles.syncImportBtnText}>Загрузить по коду</Text>
                        </TouchableOpacity>
                      </LiquidGlassCard>
                    </View>
                  )}
                </ScrollView>
              )}
            </View>

            {/* Tab navigation */}
            <View
              style={[
                styles.bottomBar,
                activeTab === 'cases' && openedCaseScreen && { display: 'none' },
                {
                  backgroundColor: theme.tabBarBg,
                  borderColor: theme.cardBorder,
                },
              ]}
            >
              {[
                { key: 'cases', icon: 'cube-outline' as const, label: 'Кейсы' },
                { key: 'inventory', icon: 'briefcase-outline' as const, label: 'Склад' },
                { key: 'minigames', icon: 'game-controller-outline' as const, label: 'Игры' },
                { key: 'quests', icon: 'checkbox-outline' as const, label: 'Миссии' },
              ].map((item) => {
                const active = activeTab === item.key;
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => {
                      playClickSound();
                      setOpenedCaseScreen(null);
                      if (item.key === 'minigames') {
                        setRequestedMiniGame('lobby');
                      }
                      setActiveTab(item.key as BottomNavTab);
                    }}
                    style={styles.navItem}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={item.label}
                  >
                    <View style={[styles.navIcon, active && { backgroundColor: theme.surfaceBg }]}>
                      <Ionicons name={item.icon} size={20} color={active ? theme.accent : theme.textMuted} />
                    </View>
                    <Text
                      allowFontScaling={false}
                      numberOfLines={1}
                      style={[
                        styles.navLabel,
                        { color: active ? theme.accent : theme.textMuted },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        <InspectSkinModal
          visible={Boolean(inspectedSkin)}
          item={inspectedSkin}
          themeMode={themeMode}
          availableStickers={inventory.filter((i) => i.isSticker)}
          onClose={() => setInspectedSkin(null)}
          onToggleLock={handleToggleLockItem}
          onSell={handleSellItem}
          onContract={(item) => {
            setInspectedSkin(null);
            setRequestedMiniGame('tradeup');
            setActiveTab('minigames');
          }}
          onApplySticker={handleApplyStickerToWeapon}
          onScrapeSticker={handleScrapeStickerFromWeapon}
          onRemoveSticker={handleRemoveStickerFromWeapon}
        />

        <DailyRewardModal
          visible={dailyModalOpen}
          streakDay={streakDay}
          canClaimToday={canClaimDaily}
          onClaim={handleClaimDailyBonus}
          onClose={() => setDailyModalOpen(false)}
        />
        {savingOpening && (
          <View style={[StyleSheet.absoluteFill, {
            alignItems: 'center', justifyContent: 'center', backgroundColor: '#0008', zIndex: 100,
          }]} accessibilityLabel="Сохраняем прогресс" accessibilityRole="progressbar">
            <ActivityIndicator color="#fff" />
            <Text style={{ color: '#fff', marginTop: 8 }}>Сохраняем прогресс…</Text>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  desktopStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  phoneContainer: {
    position: 'relative',
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  profileChip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarMini: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  brandName: {
    fontSize: 14,
    fontWeight: '800',
  },
  rankTextMini: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
  },
  balanceGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  walletPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    minWidth: 65,
    alignItems: 'center',
  },
  walletLabel: { fontSize: 9, fontWeight: '600' },
  walletAmount: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  bankruptBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  bankruptText: {
    fontSize: 11,
    fontWeight: '600',
  },
  bankruptBtn: {
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  bankruptBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  mainContentWrap: { flex: 1, paddingHorizontal: 18, paddingTop: 10 },
  pageHeading: { fontSize: 27, lineHeight: 34, letterSpacing: -0.4, fontWeight: '700', marginTop: 8, marginBottom: 18 },
  catalogTabsRow: { marginBottom: 14 },
  catChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 22, borderWidth: 1, marginRight: 8 },
  catChipText: { fontWeight: '700', fontSize: 12 },
  searchSortRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  searchBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9,
    paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, height: 45,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  sortBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, height: 45,
  },
  sortBtnText: { fontSize: 12, fontWeight: '700' },
  bentoCaseGrid: { gap: 10 },
  caseCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18,
    borderWidth: 1, padding: 10, minHeight: 100,
  },
  caseImgWrap: { width: 82, height: 78, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  caseImg: { width: 72, height: 67 },
  caseDetails: { flex: 1, gap: 5 },
  caseTitle: { fontSize: 15, fontWeight: '800', lineHeight: 18 },
  caseSubtitle: { fontSize: 11, lineHeight: 14 },
  caseTag: { fontSize: 10, fontWeight: '700' },
  casePriceColumn: { alignItems: 'flex-end', gap: 8 },
  casePriceBadge: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  invSummaryCard: {
    padding: 15,
    marginBottom: 16,
  },
  invSummaryRow: {
    gap: 12,
  },
  invActions: { flexDirection: 'row', gap: 8 },
  invTotalLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  profileStatsPanel: { borderRadius: 14, padding: 14, marginTop: 12, gap: 6 },
  profileStatsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 30 },
  profileStatsCaption: { flex: 1, fontSize: 13 },
  profileStatsNumber: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  profileHistoryTitle: { flex: 1, fontSize: 15, fontWeight: '700' },
  profileHistoryEntry: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  profileSectionTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', marginBottom: 10 },
  invTotalValue: {
    fontVariant: ['tabular-nums'],
    lineHeight: 31,
    fontSize: 24,
    fontWeight: '900',
    marginTop: 2,
  },
  invActionBtn: {
    flex: 1,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  invActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginRight: 6,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sortMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    marginLeft: 6,
  },
  invGrid: {
    justifyContent: 'space-between',
  },
  invColumn: { width: '48.4%', minWidth: 0 },
  invCardActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 30,
    paddingHorizontal: 6,
  },
  emptyBox: {
    padding: 40,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 12,
    fontWeight: '600',
  },
  sectionHeader: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
  },
  questCard: {
    padding: 12,
    marginBottom: 8,
  },
  questRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  questTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  questDesc: {
    fontSize: 11,
    marginTop: 2,
  },
  questBarBg: {
    height: 5,
    borderRadius: 2.5,
    marginTop: 8,
    overflow: 'hidden',
  },
  questBarFill: {
    height: '100%',
    backgroundColor: '#16A34A',
  },
  questProg: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
  questBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  questBtnText: {
    fontWeight: '800',
    fontSize: 11,
  },
  profileCard: {
    padding: 16,
    alignItems: 'center',
    marginBottom: 12,
  },
  profileNick: {
    fontSize: 18,
    fontWeight: '800',
  },
  profileEmail: {
    fontSize: 12,
    marginTop: 2,
    marginBottom: 14,
  },
  statsGrid: {
    flexDirection: 'row',
    width: '100%',
    gap: 8,
    marginBottom: 14,
  },
  statBox: {
    flex: 1,
    padding: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  statVal: {
    fontSize: 14,
    fontWeight: '800',
  },
  statLbl: {
    fontSize: 10,
    marginTop: 2,
  },
  settingBtn: {
    width: '100%',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  settingsCard: {
    padding: 16,
  },
  settingsSubTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  themeOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  themeOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  themeOptionSub: {
    fontSize: 11,
    marginTop: 2,
  },
  toggleSettingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  syncCodeBox: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 11,
  },
  syncImportBtn: {
    marginTop: 8,
    backgroundColor: '#16A34A',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
  },
  syncImportBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  bottomBar: {
    minHeight: 64, borderTopWidth: 1, flexDirection: 'row',
    alignItems: 'stretch', paddingHorizontal: 12, paddingVertical: 5,
  },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  navIcon: { minWidth: 45, height: 31, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  navLabel: { fontSize: 11, fontWeight: '700' },
  avatarBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  avatarImgSmall: {
    width: 36,
    height: 36,
  },
  avatarBoxLarge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    marginRight: 12,
  },
  avatarImgLarge: {
    width: 64,
    height: 64,
  },
  profileAgentName: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  premierHeaderBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  premierHeaderBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  profileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  cs2RankShowcase: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  cs2RankTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  cs2RankTitleText: {
    fontSize: 13,
    fontWeight: '800',
  },
  rankProgressBarBg: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
    marginBottom: 6,
  },
  rankProgressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  rankProgressHint: {
    fontSize: 10,
  },
  avatarPickerSection: {
    marginBottom: 14,
  },
  avatarPickerTitle: {
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 8,
  },
  avatarScroll: { flexGrow: 0 },
  avatarPickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    width: 174,
    height: 60,
  },
  avatarPickerImg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  avatarPickerName: {
    fontSize: 11,
    fontWeight: '700',
  },
  avatarPickerTeam: {
    fontSize: 9,
    fontWeight: '700',
    marginTop: 1,
  },
  dailyCareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginTop: 10,
    marginBottom: 10,
  },
  dailyCareTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  dailyCareSub: {
    fontSize: 10,
    marginTop: 2,
  },
});
