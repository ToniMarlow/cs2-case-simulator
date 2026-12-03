import React, { useMemo, useState } from 'react';
import { FlatList, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, TextInput } from './typography';
import { INITIAL_CASES, getCaseDropRates } from '../data/cs2Database';
import { CaseContainer, InventoryItem, RARITIES, SkinTemplate, ThemeMode } from '../types/cs2';
import { CatalogImage } from './CatalogImage';
import { THEMES } from './LiquidGlassUI';

const entries = new Map<string, { item: SkinTemplate; sources: CaseContainer[] }>();
for (const container of INITIAL_CASES) {
  for (const group of getCaseDropRates(container)) {
    for (const item of group.items) {
      const entry = entries.get(item.id);
      if (!entry) entries.set(item.id, { item, sources: [container] });
      else if (!entry.sources.includes(container)) entry.sources.push(container);
    }
  }
}
const catalog = Array.from(entries.values());

export function CollectionAlbum({ inventory, themeMode, onBack, favoriteSeries, onToggleFavorite, onOpenCase }: {
  inventory: InventoryItem[];
  themeMode: ThemeMode;
  onBack: () => void;
  favoriteSeries: string[];
  onToggleFavorite: (id: string) => void;
  onOpenCase: (container: CaseContainer) => void;
}) {
  const theme = THEMES[themeMode];
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'owned' | 'missing'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSeries, setShowSeries] = useState(false);
  const [seriesId, setSeriesId] = useState<string | null>(null);
  const series = INITIAL_CASES.find(({ id }) => id === seriesId);
  const selected = selectedId === null ? undefined : entries.get(selectedId);
  const copies = selected ? inventory.filter(({ templateId }) => templateId === selected.item.id) : [];
  const closeDetails = () => setSelectedId(null);
  const owned = useMemo(() => new Set(inventory.map(({ templateId }) => templateId)), [inventory]);
  const scope = useMemo(() => seriesId === null ? catalog : catalog.filter(
    ({ sources }) => sources.some(({ id }) => id === seriesId)
  ), [seriesId]);
  const collected = useMemo(() => scope.filter(({ item }) => owned.has(item.id)).length, [owned, scope]);
  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    return scope.filter(({ item, sources }) =>
      (filter === 'all' || owned.has(item.id) === (filter === 'owned')) &&
      (`${item.weapon} ${item.name}`.toLowerCase().includes(term) ||
        sources.some(({ name }) => name.toLowerCase().includes(term)))
    );
  }, [query, filter, owned, scope]);

  if (showSeries && !series) {
    const ordered = [...INITIAL_CASES].sort((first, second) =>
      Number(favoriteSeries.includes(second.id)) - Number(favoriteSeries.includes(first.id)) ||
      first.name.localeCompare(second.name, 'ru')
    );
    return (
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={styles.list}
        data={ordered}
        keyExtractor={({ id }) => id}
        ListHeaderComponent={
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setShowSeries(false)}>
              <Text style={{ color: theme.textPrimary }}>‹ Все предметы</Text>
            </TouchableOpacity>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>Серии по кейсам</Text>
          </View>
        }
        renderItem={({ item }) => {
          const ids = new Set(getCaseDropRates(item).flatMap(({ items }) => items.map(({ id }) => id)));
          const count = [...ids].filter((id) => owned.has(id)).length;
          return (
            <View style={[styles.card, styles.row, { backgroundColor: theme.cardBg, borderColor: theme.cardBorder }]}>
              <TouchableOpacity style={[styles.row, styles.details]} onPress={() => {
                setSeriesId(item.id);
                setFilter('all');
                setQuery('');
              }}>
                <CatalogImage image={item.image} label={item.name} resizeMode="contain" style={styles.image} />
                <View style={styles.details}>
                  <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>{item.name}</Text>
                  <Text style={{ color: theme.textSecondary }}>Собрано {count} из {ids.size}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Избранная серия"
                accessibilityState={{ selected: favoriteSeries.includes(item.id) }} onPress={() => onToggleFavorite(item.id)} style={{ padding: 8 }}>
                <Text style={{ color: theme.accent }}>{favoriteSeries.includes(item.id) ? '★' : '☆'}</Text>
              </TouchableOpacity>
            </View>
          );
        }}
      />
    );
  }

  return (
    <>
    <FlatList
      key={seriesId ?? 'all'}
      style={{ flex: 1 }}
      contentContainerStyle={styles.list}
      data={results}
      keyExtractor={({ item }) => item.id}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={10}
      ListHeaderComponent={
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" onPress={series ? () => { setSeriesId(null); setFilter('all'); setQuery(''); } : onBack}>
            <Text style={{ color: theme.textPrimary }}>{series ? '‹ К сериям' : '‹ На склад'}</Text>
          </TouchableOpacity>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>{series?.name ?? 'Коллекции'}</Text>
          <Text style={{ color: theme.textSecondary }}>На складе {collected} из {scope.length} видов предметов</Text>
          {!series && <TouchableOpacity accessibilityRole="button" style={[styles.chip, { borderColor: theme.cardBorder }]} onPress={() => setShowSeries(true)}>
            <Text style={{ color: theme.textPrimary }}>Серии по кейсам ›</Text>
          </TouchableOpacity>}
          <TextInput
            accessibilityLabel="Поиск по коллекциям"
            placeholder="Предмет, оружие или кейс"
            placeholderTextColor={theme.textSecondary}
            value={query}
            onChangeText={setQuery}
            style={[styles.search, { color: theme.textPrimary, backgroundColor: theme.surfaceBg }]}
          />
          <View style={styles.filters}>
            {([['all', 'Все'], ['owned', 'Есть'], ['missing', 'Нет']] as const).map(([id, label]) => (
              <TouchableOpacity key={id} accessibilityRole="button" accessibilityState={{ selected: filter === id }}
                onPress={() => setFilter(id)}
                style={[styles.chip, { borderColor: filter === id ? theme.accent : theme.cardBorder }]}
              >
                <Text style={{ color: theme.textPrimary }}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      }
      ListEmptyComponent={<Text style={{ color: theme.textSecondary }}>Предметы не найдены.</Text>}
      renderItem={({ item: { item } }) => {
        return (
          <TouchableOpacity accessibilityRole="button"
            onPress={() => setSelectedId(item.id)}
            style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.cardBorder }]}
          >
            <View style={styles.row}>
              <CatalogImage image={item.image} label={item.name} resizeMode="contain" style={styles.image} />
              <View style={styles.details}>
                <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>{item.name}</Text>
                <Text style={{ color: theme.textSecondary }}>{item.weapon}</Text>
              </View>
              <Text style={{ color: owned.has(item.id) ? theme.accent : theme.textSecondary }}>
                {owned.has(item.id) ? 'Есть' : 'Нет'}
              </Text>
            </View>
          </TouchableOpacity>
        );
      }}
    />
    <Modal visible={selected !== undefined} transparent animationType="fade" onRequestClose={closeDetails}>
      {selected && (
        <View style={styles.backdrop}>
          <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: theme.cardBg }]}>
            <View style={styles.row}>
              <Text accessibilityRole="header" style={[styles.title, styles.details, { color: theme.textPrimary }]}>{selected.item.name}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Закрыть карточку" onPress={closeDetails} style={styles.chip}>
                <Text style={{ color: theme.textPrimary }}>Закрыть</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.detailContent}>
              <View style={[styles.hero, { backgroundColor: theme.surfaceBg, borderBottomColor: RARITIES[selected.item.rarity].color }]}>
                <CatalogImage image={selected.item.image} label={selected.item.name} resizeMode="contain"
                  style={{ width: '100%', height: '100%' }} />
              </View>
              <Text style={{ color: theme.textSecondary }}>{selected.item.weapon} · {RARITIES[selected.item.rarity].name}</Text>
              <Text style={[styles.detailHeading, { color: theme.textPrimary }]}>Встречается в кейсах</Text>
              {selected.sources.map((container) => (
                <TouchableOpacity key={container.id} accessibilityRole="button"
                  style={[styles.copy, { backgroundColor: theme.surfaceBg }]}
                  onPress={() => {
                    closeDetails();
                    onOpenCase(container);
                  }}>
                  <Text style={{ color: theme.textPrimary, flex: 1 }}>{container.name}</Text>
                  <Text style={{ color: theme.accent }}>›</Text>
                </TouchableOpacity>
              ))}
              <Text style={[styles.detailHeading, { color: theme.textPrimary }]}>Экземпляры на складе · {copies.length}</Text>
              {copies.length === 0 && <Text style={{ color: theme.textSecondary }}>Пока нет экземпляров</Text>}
              {copies.map((copy) => (
                <View key={copy.instanceId} style={[styles.copy, { backgroundColor: theme.surfaceBg }]}>
                  <Text style={{ color: theme.textPrimary }}>{copy.isSticker ? copy.name : copy.wearName}</Text>
                  {!copy.isSticker && <Text style={{ color: theme.textSecondary }}>{copy.floatValue.toFixed(4)}</Text>}
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      )}
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 24 },
  header: { gap: 10, marginBottom: 12 },
  title: { fontSize: 22, fontWeight: '800' },
  search: { borderRadius: 10, minHeight: 44, paddingHorizontal: 12 },
  filters: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  image: { width: 72, height: 46 },
  details: { flex: 1, gap: 3 },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.65)' },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '92%', padding: 16, borderRadius: 16, gap: 12 },
  detailContent: { gap: 8, paddingBottom: 8 },
  hero: { width: '100%', height: 180, borderRadius: 10, borderBottomWidth: 3 },
  detailHeading: { fontWeight: '700', marginTop: 8 },
  copy: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, padding: 10, borderRadius: 8 },
});
