import { generateClient } from "aws-amplify/data";
import type { Schema } from "../../amplify/data/resource";
import type { PlayTimeRecord } from "../types/schema";

const client = generateClient<Schema>();

/**
 * Paginated fetch of all PlayTimeRecords for a single game, via the
 * listPlayTimeRecordsByGameId GSI. Extracted verbatim from SeasonReport.tsx
 * (its original inline `fetchPlayTimeForGame` closure) so this feature's new
 * call site (useTeamPlayTimeHistory) doesn't re-implement the same
 * page-shape-sniffing parse logic (models-vs-queries client ambiguity,
 * string-vs-object payload) a second time. No behavior change from the
 * original.
 */
export async function fetchPlayTimeRecordsForGame(gameId: string): Promise<PlayTimeRecord[]> {
  const items: PlayTimeRecord[] = [];
  let nextToken: string | null | undefined = undefined;

  type IndexPage = {
    data?: unknown;
    nextToken?: string | null;
    errors?: Array<{ message?: string }>;
  };

  const parseIndexPage = (page: IndexPage): { records: PlayTimeRecord[]; nextToken: string | null | undefined } => {
    if (page.errors && page.errors.length > 0) {
      throw new Error(page.errors[0]?.message ?? 'Failed to fetch PlayTimeRecords by gameId index');
    }

    const extractRecords = (value: unknown): PlayTimeRecord[] => {
      if (!Array.isArray(value)) return [];
      return value.filter((entry): entry is PlayTimeRecord => {
        if (!entry || typeof entry !== 'object') return false;
        const candidate = entry as Partial<PlayTimeRecord>;
        return typeof candidate.gameId === 'string' && typeof candidate.playerId === 'string';
      });
    };

    // Model index call shape: { data: PlayTimeRecord[], nextToken }
    const modelData = extractRecords(page.data);
    if (Array.isArray(page.data)) {
      return { records: modelData, nextToken: page.nextToken };
    }

    // Query call shape can be a JSON string or nested object payload.
    let payload: unknown = page.data;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload) as unknown;
      } catch {
        payload = null;
      }
    }

    if (!payload || typeof payload !== 'object') {
      return { records: [], nextToken: page.nextToken };
    }

    const payloadObj = payload as Record<string, unknown>;
    const nestedResult = payloadObj.listPlayTimeRecordsByGameId;
    const rootItems = extractRecords(payloadObj.items);
    const rootNextToken = typeof payloadObj.nextToken === 'string' || payloadObj.nextToken === null
      ? payloadObj.nextToken as string | null
      : undefined;

    if (rootItems.length > 0 || Array.isArray(payloadObj.items)) {
      return { records: rootItems, nextToken: rootNextToken ?? page.nextToken };
    }

    if (nestedResult && typeof nestedResult === 'object') {
      const nestedObj = nestedResult as Record<string, unknown>;
      const nestedItems = extractRecords(nestedObj.items);
      const nestedNextToken = typeof nestedObj.nextToken === 'string' || nestedObj.nextToken === null
        ? nestedObj.nextToken as string | null
        : undefined;
      return { records: nestedItems, nextToken: nestedNextToken ?? page.nextToken };
    }

    return { records: [], nextToken: page.nextToken };
  };

  const playTimeModel = client.models.PlayTimeRecord as typeof client.models.PlayTimeRecord & {
    listPlayTimeRecordsByGameId?: (args: {
      gameId: string;
      limit?: number;
      nextToken?: string;
    }) => Promise<IndexPage>;
  };

  const queryApi = client.queries as unknown as {
    listPlayTimeRecordsByGameId?: (args: {
      gameId: string;
      limit?: number;
      nextToken?: string;
    }) => Promise<IndexPage>;
  };

  do {
    const queryArgs: { gameId: string; nextToken?: string; limit?: number } = {
      gameId,
      limit: 1000,
    };
    if (nextToken) queryArgs.nextToken = nextToken;

    let page: IndexPage;
    if (typeof playTimeModel.listPlayTimeRecordsByGameId === 'function') {
      page = await playTimeModel.listPlayTimeRecordsByGameId(queryArgs);
    } else if (typeof queryApi.listPlayTimeRecordsByGameId === 'function') {
      page = await queryApi.listPlayTimeRecordsByGameId(queryArgs);
    } else {
      throw new Error('PlayTimeRecord gameId index query is not available on models or queries client');
    }

    const normalized = parseIndexPage(page);
    if (normalized.records.length > 0) {
      items.push(...normalized.records);
    }
    nextToken = normalized.nextToken;
  } while (nextToken);

  return items;
}
