import { useEffect, useRef, useState } from "react";
import type { PlayTimeRecord } from "../types/schema";
import { fetchPlayTimeRecordsForGame } from "../utils/fetchPlayTimeRecordsForGame";

export interface UseTeamPlayTimeHistoryResult {
  playTimeRecords: PlayTimeRecord[];
  isLoading: boolean;
  error: Error | null;
}

/**
 * Fetches, one-shot, the full PlayTimeRecord history for every game in
 * `gameIds`, via the same paginated listPlayTimeRecordsByGameId GSI query
 * SeasonReport.tsx already uses -- extracted here so this feature's call
 * site (and any future one) doesn't re-implement that page-shape-sniffing
 * parse logic (models-vs-queries client ambiguity, string-vs-object
 * payload) a second time.
 *
 * Re-fetches only when `gameIds`' *contents* change (compared via a stable
 * sorted-join key, not array reference), so a parent re-render that passes
 * a new-array-same-contents `gameIds` doesn't trigger a redundant fetch
 * loop. No `observeQuery` subscription -- this is a one-shot-per-gameIds-
 * change fetch, matching SeasonReport.tsx's own "avoid unfiltered
 * observeQuery scans" rationale, not a live-updating feed.
 *
 * Degradation contract: callers must treat `isLoading`/`error` as silent --
 * never a banner or a block on rendering (a coach can be offline on the
 * sideline, and this data source is a nice-to-have hint, not a
 * requirement). On error, `playTimeRecords` is left as `[]`, exactly like
 * "no learned data yet".
 */
export function useTeamPlayTimeHistory(gameIds: string[]): UseTeamPlayTimeHistoryResult {
  const [playTimeRecords, setPlayTimeRecords] = useState<PlayTimeRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Stable key derived from gameIds' *contents*, not its array reference,
  // so a fresh-array-same-ids re-render doesn't re-trigger the effect.
  const gameIdsKey = [...gameIds].sort().join(',');
  const gameIdsRef = useRef<string[]>(gameIds);
  gameIdsRef.current = gameIds;

  useEffect(() => {
    let cancelled = false;
    const idsToFetch = gameIdsRef.current;

    if (idsToFetch.length === 0) {
      setPlayTimeRecords([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    Promise.all(idsToFetch.map(fetchPlayTimeRecordsForGame))
      .then((results) => {
        if (cancelled) return;
        setPlayTimeRecords(results.flat());
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPlayTimeRecords([]);
        setError(err instanceof Error ? err : new Error(String(err)));
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [gameIdsKey]);

  return { playTimeRecords, isLoading, error };
}
