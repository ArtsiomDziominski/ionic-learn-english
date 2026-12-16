<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ALL_WORD_IDS, getWord, type BankWord } from '@/core/course';
import { normalizeAnswer } from '@/core/answers';
import { plural } from '@/core/dates';
import { MAX_GROUP_WORDS, type WordGroup } from '@/core/myWords';
import { useProgressStore } from '@/store/progress';
import { useToastStore } from '@/store/toast';
import { trackEvent } from '@/utils/analytics';
import AppSheet from '@/components/ui/AppSheet.vue';

/**
 * Выбор слов в группу из того, что уже есть в приложении:
 * избранное, изученные слова и весь словарь курса.
 */
type Source = 'favorites' | 'learned' | 'all';

const props = defineProps<{ open: boolean; group: WordGroup | null }>();
defineEmits<{ close: [] }>();

const progress = useProgressStore();
const toast = useToastStore();

const SOURCES: Array<{ id: Source; label: string }> = [
  { id: 'favorites', label: 'Избранные' },
  { id: 'learned', label: 'Изученные' },
  { id: 'all', label: 'Весь словарь' },
];

const source = ref<Source>('favorites');
const query = ref('');
const limit = ref(60);

// Открыли заново — с избранного, а если оно пустое — со всего словаря
watch(() => props.open, (open) => {
  if (!open) return;
  query.value = '';
  limit.value = 60;
  source.value = progress.state.favorites.length ? 'favorites' : progress.learnedCount ? 'learned' : 'all';
});
watch([query, source], () => {
  limit.value = 60;
});

const ids = computed<string[]>(() => {
  switch (source.value) {
    case 'favorites': return progress.state.favorites;
    case 'learned': return progress.learnedIds;
    default: return ALL_WORD_IDS;
  }
});

const filtered = computed<BankWord[]>(() => {
  const q = normalizeAnswer(query.value);
  const out: BankWord[] = [];
  for (const id of ids.value) {
    const w = getWord(id);
    if (!w) continue;
    if (q && !normalizeAnswer(w.word).includes(q) && !w.translations.some((t) => normalizeAnswer(t).includes(q))) continue;
    out.push(w);
  }
  return out;
});

const visible = computed(() => filtered.value.slice(0, limit.value));
const has = (id: string): boolean => !!props.group && progress.groupHas(props.group, id);
const missing = computed(() => filtered.value.filter((w) => !has(w.id)));

const toggle = (w: BankWord): void => {
  const group = props.group;
  if (!group) return;
  if (has(w.id)) {
    progress.removeMyWord(group.id, w.word);
    return;
  }
  const error = progress.addBankWord(group.id, w.id);
  if (error) toast.show(error, 'error');
  else trackEvent('mywords_word_add', { from: source.value });
};

const addAll = (): void => {
  const group = props.group;
  if (!group) return;
  let added = 0;
  for (const w of missing.value) {
    if (group.words.length >= MAX_GROUP_WORDS) break;
    if (!progress.addBankWord(group.id, w.id)) added++;
  }
  if (added) {
    toast.show(`Добавлено: ${added} ${plural(added, 'слово', 'слова', 'слов')}`, 'success', 'check');
    trackEvent('mywords_word_add', { from: source.value, bulk: added });
  }
  if (group.words.length >= MAX_GROUP_WORDS) toast.show(`В группе может быть до ${MAX_GROUP_WORDS} слов`, 'error');
};

const emptyText = computed(() => {
  if (query.value.trim()) return 'Ничего не нашлось. Попробуйте другой запрос.';
  if (source.value === 'favorites') return 'В избранном пока пусто. Отметьте слова сердечком в словаре.';
  if (source.value === 'learned') return 'Изученных слов пока нет. Пройдите первый урок на пути.';
  return 'Словарь пуст.';
});
</script>

<template>
  <AppSheet :open="open" label="Слова из словаря" @close="$emit('close')">
    <div v-if="group" class="picker">
      <h2 class="title">Добавить из словаря</h2>
      <p class="muted lead">В группу «{{ group.name }}». Прогресс у этих слов общий с курсом.</p>

      <input v-model="query" class="field" type="search" placeholder="Найти слово или перевод" aria-label="Найти слово или перевод" autocomplete="off" />

      <div class="chips" role="tablist" aria-label="Откуда взять слова">
        <button
          v-for="s in SOURCES"
          :key="s.id"
          type="button"
          role="tab"
          :aria-selected="source === s.id"
          class="chip"
          :class="{ 'chip--active': source === s.id }"
          @click="source = s.id"
        >
          {{ s.label }}
        </button>
      </div>

      <button v-if="source !== 'all' && missing.length > 1" type="button" class="btn btn--secondary btn--sm" @click="addAll">
        Добавить все: {{ missing.length }}
      </button>

      <ul v-if="visible.length" class="list">
        <li v-for="w in visible" :key="w.id" class="row">
          <div class="grow">
            <p class="row__en" lang="en">{{ w.word }}</p>
            <p class="row__ru muted">{{ w.translations.join(', ') }}</p>
          </div>
          <button
            type="button"
            class="row__add"
            :class="{ 'row__add--on': has(w.id) }"
            :aria-pressed="has(w.id)"
            :aria-label="has(w.id) ? `Убрать ${w.word} из группы` : `Добавить ${w.word} в группу`"
            @click="toggle(w)"
          >
            {{ has(w.id) ? '✓' : '+' }}
          </button>
        </li>
      </ul>
      <p v-else class="empty muted">{{ emptyText }}</p>

      <button v-if="filtered.length > limit" type="button" class="btn btn--ghost btn--sm" @click="limit += 60">Показать ещё</button>
      <button type="button" class="btn btn--block" @click="$emit('close')">Готово</button>
    </div>
  </AppSheet>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.title { font-size: 1.35rem; }
.lead { margin-top: -6px; }

.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 2px;
}

.chips .chip {
  flex-shrink: 0;
  cursor: pointer;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  border-bottom: 2px solid var(--line);
}

.row:last-child { border-bottom: none; }

.row__en { font-weight: 800; }
.row__ru { font-size: 0.88rem; word-break: break-word; }

.row__add {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text-muted);
  font-size: 1.3rem;
  font-weight: 900;
  cursor: pointer;
}

.row__add--on {
  border-color: var(--green);
  background: var(--green);
  color: #fff;
}

.empty {
  padding: 14px 4px;
  text-align: center;
}
</style>
