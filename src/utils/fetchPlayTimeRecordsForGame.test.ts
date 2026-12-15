import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockModelsListByGameId, mockQueriesListByGameId, mockPlayTimeRecordModel } = vi.hoisted(() => {
  const listFn = vi.fn();
  return {
    mockModelsListByGameId: listFn,
    mockQueriesListByGameId: vi.fn(),
    mockPlayTimeRecordModel: { listPlayTimeRecordsByGameId: listFn as unknown },
  };
});

vi.mock('aws-amplify/data', () => ({
  generateClient: vi.fn(() => ({
    models: {
      PlayTimeRecord: mockPlayTimeRecordModel,
    },
    queries: {
      listPlayTimeRecordsByGameId: mockQueriesListByGameId,
    },
  })),
}));

import { fetchPlayTimeRecordsForGame } from './fetchPlayTimeRecordsForGame';

function rec(id: string, gameId: string) {
  return { id, gameId, playerId: 'p1', positionId: 'pos1', startGameSeconds: 0, endGameSeconds: 100 };
}

describe('fetchPlayTimeRecordsForGame', () => {
  beforeEach(() => {
    mockModelsListByGameId.mockReset();
    mockQueriesListByGameId.mockReset();
    mockPlayTimeRecordModel.listPlayTimeRecordsByGameId = mockModelsListByGameId;
  });

  it('parses the model index call shape ({ data: PlayTimeRecord[], nextToken })', async () => {
    mockModelsListByGameId.mockResolvedValue({ data: [rec('r1', 'g1')], nextToken: null });

    const result = await fetchPlayTimeRecordsForGame('g1');
    expect(result).toEqual([rec('r1', 'g1')]);
  });

  it('paginates across multiple pages via nextToken', async () => {
    mockModelsListByGameId
      .mockResolvedValueOnce({ data: [rec('r1', 'g1')], nextToken: 'token-2' })
      .mockResolvedValueOnce({ data: [rec('r2', 'g1')], nextToken: null });

    const result = await fetchPlayTimeRecordsForGame('g1');
    expect(result.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(mockModelsListByGameId).toHaveBeenCalledTimes(2);
  });

  it('falls back to client.queries when the model index is unavailable, parsing a JSON-string payload', async () => {
    mockPlayTimeRecordModel.listPlayTimeRecordsByGameId = undefined;

    mockQueriesListByGameId.mockResolvedValue({
      data: JSON.stringify({ items: [rec('r1', 'g1')], nextToken: null }),
    });

    const result = await fetchPlayTimeRecordsForGame('g1');
    expect(result).toEqual([rec('r1', 'g1')]);
  });

  it('parses a nested listPlayTimeRecordsByGameId object payload from the queries client', async () => {
    mockPlayTimeRecordModel.listPlayTimeRecordsByGameId = undefined;
    mockQueriesListByGameId.mockResolvedValue({
      data: { listPlayTimeRecordsByGameId: { items: [rec('r1', 'g1')], nextToken: null } },
    });

    const result = await fetchPlayTimeRecordsForGame('g1');
    expect(result).toEqual([rec('r1', 'g1')]);
  });

  it('throws when the page reports GraphQL errors', async () => {
    mockModelsListByGameId.mockResolvedValue({ errors: [{ message: 'boom' }] });

    await expect(fetchPlayTimeRecordsForGame('g1')).rejects.toThrow('boom');
  });
});
