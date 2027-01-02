import { useMemo } from 'react';
import { useWindowFirstBriefing } from '../../context/WindowFirstBriefingContext.jsx';

/**
 * The served meteor shower names by night date, from the briefing's hot topics ({@code showerName}); empty outside the
 * briefing provider. A night with none is called "Meteors" by its caller.
 *
 * @returns {Map<string, string>}
 */
export function useShowerNames() {
  const { briefing } = useWindowFirstBriefing();
  const topics = briefing?.hotTopics;
  return useMemo(() => new Map((topics ?? [])
    .filter((topic) => topic.type === 'METEOR' && topic.showerName)
    .map((topic) => [topic.date, topic.showerName])), [topics]);
}
