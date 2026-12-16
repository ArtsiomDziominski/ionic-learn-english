/**
 * Раздел «Мои слова» на пути: свой уровень из групп ученика
 * и избранного.
 *
 * В отличие от уровней курса он строится на лету: слова в группы
 * добавляются и удаляются, поэтому уроки не записываются в
 * прогресс. Урок считается пройденным, когда выучены все его
 * слова, а кубок юнита загорается снова, когда словам юнита пора
 * на повторение. Так в сохранении не появляется ничего нового,
 * и старые версии приложения читают его как раньше.
 *
 * id: юнит группы — «c-g-<id группы>», юнит избранного — «c-fav»,
 * уроки — «<юнит>-l1», «<юнит>-l2»…, кубок — «<юнит>-review».
 */
import {
  LESSON_SIZE, SECTIONS, UNIT_PALETTES, WORD_BANK,
  type CourseLesson, type CourseSection, type CourseUnit, type NodeState, type PathNode,
} from './course';
import { entryWordId, type WordGroup } from './myWords';

export const CUSTOM_SECTION_ID = 'custom';
export const CUSTOM_PREFIX = 'c-';
export const FAVORITES_UNIT_ID = 'c-fav';

export const isCustomLessonId = (id: string): boolean => id.startsWith(CUSTOM_PREFIX);

const groupUnitId = (groupId: string): string => `${CUSTOM_PREFIX}g-${groupId}`;

/** Слова урока — по 4; хвост из одного слова уходит в предыдущий урок, как в курсе. */
function splitIntoLessons(words: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < words.length; i += LESSON_SIZE) out.push(words.slice(i, i + LESSON_SIZE));
  if (out.length > 1 && out[out.length - 1].length < 2) {
    const tail = out.pop() as string[];
    out[out.length - 1].push(...tail);
  }
  return out;
}

const sample = (ids: string[], n = 3): string =>
  ids.slice(0, n).map((id) => WORD_BANK.get(id)?.word ?? id).join(', ') + (ids.length > n ? '…' : '');

function buildUnit(id: string, title: string, words: string[], number: number): CourseUnit {
  const nodes: PathNode[] = splitIntoLessons(words).map((lessonWords, index) => {
    const lesson: CourseLesson = { id: `${id}-l${index + 1}`, kind: 'learn', unitId: id, sectionId: CUSTOM_SECTION_ID, index, words: lessonWords };
    return { kind: 'lesson', id: lesson.id, lesson };
  });
  // Сундуков нет: уроки здесь можно проходить сколько угодно раз
  const review: CourseLesson = { id: `${id}-review`, kind: 'review', unitId: id, sectionId: CUSTOM_SECTION_ID, index: nodes.length, words };
  nodes.push({ kind: 'review', id: review.id, lesson: review });
  return {
    id,
    sectionId: CUSTOM_SECTION_ID,
    number,
    title,
    subtitle: sample(words),
    palette: UNIT_PALETTES[(number - 1) % UNIT_PALETTES.length],
    words,
    nodes,
  };
}

/**
 * Раздел из групп и избранного. Пустые группы и слова, которых нет
 * в банке, пропускаются — у юнита на пути должен быть хотя бы один урок.
 */
export function buildCustomSection(groups: WordGroup[], favorites: string[]): CourseSection {
  const units: CourseUnit[] = [];
  const all = new Set<string>();

  const add = (id: string, title: string, ids: string[]): void => {
    const words = [...new Set(ids)].filter((w) => WORD_BANK.has(w));
    if (!words.length) return;
    words.forEach((w) => all.add(w));
    units.push(buildUnit(id, title, words, units.length + 1));
  };

  add(FAVORITES_UNIT_ID, 'Избранное', favorites);
  for (const g of groups) add(groupUnitId(g.id), g.name, g.words.map(entryWordId));

  return {
    id: CUSTOM_SECTION_ID,
    kind: 'custom',
    number: SECTIONS.length + 1,
    badge: '★',
    title: 'Мои слова',
    english: 'My words',
    subtitle: 'Ваши группы слов и избранное',
    units,
    words: [...all],
  };
}

/** Урок своего раздела по id вместе с юнитом. */
export function findCustomLesson(section: CourseSection, id: string): { lesson: CourseLesson; unit: CourseUnit } | null {
  for (const unit of section.units) {
    for (const node of unit.nodes) {
      if (node.kind !== 'chest' && node.id === id) return { lesson: node.lesson, unit };
    }
  }
  return null;
}

/**
 * Состояния узлов своего раздела. Каждый юнит — отдельная дорожка:
 * урок пройден, когда выучены все его слова; первый непройденный —
 * текущий, дальше закрыто. Кубок открывается после всех уроков и
 * горит, пока в юните есть слова, которые пора повторить.
 */
export function customNodeStates(
  section: CourseSection,
  isKnown: (id: string) => boolean,
  isDue: (id: string) => boolean,
): Map<string, NodeState> {
  const states = new Map<string, NodeState>();
  for (const unit of section.units) {
    let blocked = false;
    for (const node of unit.nodes) {
      if (node.kind === 'chest') continue;
      if (node.kind === 'review') {
        states.set(node.id, blocked ? 'locked' : unit.words.some(isDue) ? 'current' : 'done');
        continue;
      }
      if (node.lesson.words.every(isKnown)) {
        states.set(node.id, 'done');
        continue;
      }
      states.set(node.id, blocked ? 'locked' : 'current');
      blocked = true;
    }
  }
  return states;
}
