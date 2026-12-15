import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useTeamPlayTimeHistory } from './useTeamPlayTimeHistory';

const { mockFetch } = vi.hoisted(() => ({
  mockFetch: vi.fn(),
}));

vi.mock('../utils/fetchPlayTimeRecordsForGame', () => ({
  fetchPlayTimeRecordsForGame: (gameId: string) => mockFetch(gameId),
}));

function record(id: string, gameId: string) {
  return { id, gameId, playerId: 'p1', positionId: 'pos1', startGameSeconds: 0, endGameSeconds: 100 };
}

describe('useTeamPlayTimeHistory', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('returns empty records with no fetch when gameIds is empty', async () => {
    const { result } = renderHook(() => useTeamPlayTimeHistory([]));
    expect(result.current.playTimeRecords).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('fetches in parallel across multiple gameIds and flattens the results', async () => {
    mockFetch.mockImplementation((gameId: string) => Promise.resolve([record(`r-${gameId}`, gameId)]));

    const { result } = renderHook(() => useTeamPlayTimeHistory(['g1', 'g2']));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenCalledWith('g1');
    expect(mockFetch).toHaveBeenCalledWith('g2');
    expect(result.current.playTimeRecords.map((r) => r.id).sort()).toEqual(['r-g1', 'r-g2']);
    expect(result.current.error).toBeNull();
  });

  it('re-fetches when gameIds contents change', async () => {
    mockFetch.mockImplementation((gameId: string) => Promise.resolve([record(`r-${gameId}`, gameId)]));

    const { result, rerender } = renderHook(({ ids }) => useTeamPlayTimeHistory(ids), {
      initialProps: { ids: ['g1'] },
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockFetch).toHaveBeenCalledTimes(1);

    rerender({ ids: ['g1', 'g2'] });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(3)); // 1 (g1) + 2 (g1, g2)
  });

  it('does not re-fetch on a same-contents-different-reference re-render', async () => {
    mockFetch.mockImplementation((gameId: string) => Promise.resolve([record(`r-${gameId}`, gameId)]));

    const { result, rerender } = renderHook(({ ids }) => useTeamPlayTimeHistory(ids), {
      initialProps: { ids: ['g1', 'g2'] },
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // New array reference, same contents (just reordered — compared via sorted-join key).
    rerender({ ids: ['g2', 'g1'] });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('degrades to an empty array with no throw when a fetch rejects', async () => {
    mockFetch.mockRejectedValue(new Error('network down'));

    const { result } = renderHook(() => useTeamPlayTimeHistory(['g1']));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.playTimeRecords).toEqual([]);
    expect(result.current.error).toBeInstanceOf(Error);
  });
});
