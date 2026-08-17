import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * One piece of screen state, kept in the query string.
 *
 * Anything that changes what a screen shows belongs in the URL, so a link
 * reopens exactly what the sender was looking at. Tabs that name a whole view
 * get their own path segment; this is for the smaller switches inside one — a
 * diff view mode, a panel that is open. Those get flicked back and forth far
 * too often to deserve a history entry each, so writes replace the current
 * entry rather than pushing: the back button still leaves the screen.
 *
 * Passing `null` drops the parameter, which keeps the default state's URL clean
 * and makes "off" the absence of a value rather than a second spelling of it.
 */
export function useUrlState(key: string): [string | null, (next: string | null) => void] {
  const [params, setParams] = useSearchParams();

  const set = useCallback(
    (next: string | null): void => {
      setParams(
        (current) => {
          const draft = new URLSearchParams(current);
          if (next === null) draft.delete(key);
          else draft.set(key, next);
          return draft;
        },
        { replace: true },
      );
    },
    [key, setParams],
  );

  return [params.get(key), set];
}
