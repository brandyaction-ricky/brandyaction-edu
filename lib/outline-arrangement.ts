import type { Row } from './platform';
import type { ManagedNotice } from './curriculum-outline-notice';

export type WeekOrder = Record<string, string[]>;
export function outlineArrangement(weeks: Row[], lessons: Row[], notices: ManagedNotice[]): WeekOrder {
  return Object.fromEntries(weeks.map(week => [week.id, [...notices.filter(n=>n.week_id===week.id).map(n=>n.id), ...lessons.filter(l => l.week_id === week.id)
    .toSorted((a,b) => Number(a.day_number) - Number(b.day_number))
    .flatMap(l => {
      const anchored = notices.filter(n => n.lesson_id === l.id);
      return [...anchored.filter(n => n.placement === 'before').map(n => n.id), l.id,
        ...anchored.filter(n => n.placement !== 'before').map(n => n.id)];
    })]]));
}

// Dropping on a week heading means its first position, including an empty week.
// Dropping on a row within a week uses the position currently occupied by that row.
export function outlineMove(order: WeekOrder, id: string, target: string) {
  const source = Object.keys(order).find(w => order[w].includes(id));
  const endWeek = target.startsWith('end:') ? target.slice(4) : '';
  const dest = Object.hasOwn(order,endWeek) ? endWeek : Object.hasOwn(order,target) ? target : Object.keys(order).find(w => order[w].includes(target));
  if (!source || !dest || id === target) return null;
  const before = { [source]: order[source], [dest]: order[dest] };
  const after = Object.fromEntries(Object.entries(before).map(([key, list]) => [key, list.filter(item => item !== id)]));
  const position = endWeek === dest ? after[dest].length : target === dest ? 0 : before[dest].indexOf(target);
  after[dest].splice(position, 0, id);
  return Object.keys(before).some(w => before[w].some((item,i) => item !== after[w][i]) || before[w].length !== after[w].length)
    ? {before, after} : null;
}
