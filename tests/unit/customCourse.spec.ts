import { afterEach, describe, expect, test } from 'vitest';
import { WORD_BANK } from '@/core/course';
import { createProgress, mergeProgress, sanitizeProgress } from '@/core/progress';
import { learnWord } from '@/core/srs';
import {
  CUSTOM_SECTION_ID, FAVORITES_UNIT_ID, buildCustomSection, customNodeStates, findCustomLesson, isCustomLessonId,
} from '@/core/customCourse';
import {
  courseEntry, entryWordId, groupWordIds, myWordId, parseGroupFile, sanitizeGroups, serializeGroupFile, syncMyWords,
  type WordGroup,
} from '@/core/myWords';

const NOW = '2026-10-01T00:00:00.000Z';

const group = (id: string, name: string, words: WordGroup['words']): WordGroup => ({ id, name, createdAt: NOW, words });

/** Слова курса для тестов — первые из банка, без своих. */
const courseIds = [...WORD_BANK.keys()].filter((id) => !id.startsWith('my:')).slice(0, 10);

afterEach(() => syncMyWords([]));

describe('слова курса в группах', () => {
  test('слово курса хранит id и делит прогресс с курсом', () => {
    const entry = courseEntry(courseIds[0]);
    expect(entry?.id).toBe(courseIds[0]);
    expect(entryWordId(entry!)).toBe(courseIds[0]);
    expect(entryWordId({ word: 'Gotcha', translation: 'понял' })).toBe(myWordId('gotcha'));
    expect(courseEntry('my:gotcha')).toBeNull();
    expect(courseEntry('no-such-word-xyz')).toBeNull();
  });

  test('слова курса не регистрируются в банке второй раз', () => {
    const size = WORD_BANK.size;
    syncMyWords([group('g1', 'A', [courseEntry(courseIds[0])!, { word: 'gotcha', translation: 'понял' }])]);
    expect(WORD_BANK.size).toBe(size + 1);
    expect(WORD_BANK.has(myWordId(WORD_BANK.get(courseIds[0])!.word))).toBe(false);
  });

  test('неизвестный id из файла превращается в своё слово', () => {
    const out = sanitizeGroups([{ id: 'g1', name: 'A', words: [
      { word: 'cat', translation: 'кот', id: 'no-such-word-xyz' },
      { word: 'dog', translation: 'собака', id: 'my:dog' },
      { word: WORD_BANK.get(courseIds[1])!.word, translation: 'x', id: courseIds[1] },
    ] }], NOW);
    expect(out[0].words[0]).toEqual({ word: 'cat', translation: 'кот' });
    expect(out[0].words[1]).toEqual({ word: 'dog', translation: 'собака' });
    expect(out[0].words[2].id).toBe(courseIds[1]);
  });

  test('файл группы со словами курса читается обратно', () => {
    const g = group('g1', 'Mix', [courseEntry(courseIds[0])!, { word: 'gotcha', translation: 'понял' }]);
    const parsed = parseGroupFile(serializeGroupFile(g));
    expect(parsed).toEqual({ ok: true, name: 'Mix', words: g.words });
  });
});

describe('сохранения пользователей', () => {
  test('старое сохранение без новых полей читается без потерь', () => {
    // Так выглядел прогресс до своего уровня: группы только со своими словами
    const old = createProgress();
    old.sectionId = 'b1';
    old.groups = [group('g1', 'Friends', [{ word: 'gotcha', translation: 'понял' }])];
    old.words[myWordId('gotcha')] = learnWord('2026-10-01');
    old.words[courseIds[0]] = learnWord('2026-10-01');
    old.favorites = [courseIds[0], myWordId('gotcha')];
    old.lessons['a1-u1-l1'] = { completedAt: '2026-10-01', times: 1, bestAccuracy: 100 };
    const raw = JSON.parse(JSON.stringify(old));

    const loaded = sanitizeProgress(raw);
    expect(loaded.sectionId).toBe('b1');
    expect(loaded.groups).toEqual(old.groups);
    expect(Object.keys(loaded.words).sort()).toEqual([courseIds[0], myWordId('gotcha')].sort());
    expect(loaded.favorites).toEqual(old.favorites);
    expect(loaded.lessons).toEqual(old.lessons);
    expect(loaded.version).toBe(old.version);
  });

  test('свой раздел сохраняется и переживает слияние', () => {
    const p = createProgress();
    p.sectionId = CUSTOM_SECTION_ID;
    p.groups = [group('g1', 'A', [courseEntry(courseIds[0])!])];
    const loaded = sanitizeProgress(JSON.parse(JSON.stringify(p)));
    expect(loaded.sectionId).toBe(CUSTOM_SECTION_ID);
    expect(loaded.groups[0].words[0].id).toBe(courseIds[0]);
    expect(mergeProgress(loaded, createProgress()).groups[0].words[0].id).toBe(courseIds[0]);
  });

  test('прогресс слова курса не удаляется вместе с группой', () => {
    const p = createProgress();
    p.groups = [];
    p.words[courseIds[0]] = learnWord('2026-10-01');
    expect(groupWordIds(p.groups).size).toBe(0);
    expect(Object.keys(sanitizeProgress(JSON.parse(JSON.stringify(p))).words)).toEqual([courseIds[0]]);
  });
});

describe('уровень «Мои слова»', () => {
  const groups = [
    group('g1', 'Friends', courseIds.slice(0, 6).map((id) => courseEntry(id)!)),
    group('g2', 'Пустая', []),
  ];

  test('юниты: избранное и непустые группы, уроки по 4 слова и кубок', () => {
    const section = buildCustomSection(groups, courseIds.slice(6, 9));
    expect(section.id).toBe(CUSTOM_SECTION_ID);
    expect(section.kind).toBe('custom');
    expect(section.units.map((u) => u.id)).toEqual([FAVORITES_UNIT_ID, 'c-g-g1']);
    const friends = section.units[1];
    expect(friends.nodes.map((n) => n.kind)).toEqual(['lesson', 'lesson', 'review']);
    expect(friends.nodes.every((n) => isCustomLessonId(n.id))).toBe(true);
    expect(findCustomLesson(section, 'c-g-g1-l2')?.lesson.words).toEqual(courseIds.slice(4, 6));
    expect(findCustomLesson(section, 'a1-u1-l1')).toBeNull();
  });

  test('без групп и избранного раздел пуст', () => {
    expect(buildCustomSection([], []).units).toEqual([]);
    expect(buildCustomSection([], ['my:ghost']).units).toEqual([]);
  });

  test('уроки проходятся по выученным словам, кубок — по повторению', () => {
    const section = buildCustomSection(groups, []);
    const known = new Set<string>();
    const due = new Set<string>();
    const states = () => customNodeStates(section, (id) => known.has(id), (id) => due.has(id));

    expect([...states().values()]).toEqual(['current', 'locked', 'locked']);
    courseIds.slice(0, 4).forEach((id) => known.add(id));
    expect([...states().values()]).toEqual(['done', 'current', 'locked']);
    courseIds.slice(4, 6).forEach((id) => known.add(id));
    expect([...states().values()]).toEqual(['done', 'done', 'done']);
    due.add(courseIds[2]);
    expect(states().get('c-g-g1-review')).toBe('current');
  });
});
