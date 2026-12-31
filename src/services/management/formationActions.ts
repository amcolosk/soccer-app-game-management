import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../../amplify/data/resource';
import type { Formation, FormationPosition, FormationPositionRole } from '../../types/schema';
import { FORMATION_TEMPLATES } from '../../../amplify/data/formation-templates';
import { computeFormationPositionDiff, scrubDeletedPositionPreferences } from '../../utils/formationUtils';
import { validateFormationFormData } from '../../utils/validation';

const client = generateClient<Schema>();

/**
 * Merges `coaches` into an existing `Formation`'s `coaches` array and into
 * each of its `FormationPosition` rows, if they aren't already a subset --
 * same backfill `accept-invitation`'s handler already does at invite-accept
 * time (see `amplify/functions/accept-invitation/handler.ts`), but run here
 * so an *existing* Formation picked for a team that already has co-coaches
 * (not just one accepting an invite after the fact) gets shared too (#271).
 * No-ops (no writes) when `coaches` is already fully covered.
 */
export async function shareFormationWithCoaches(formationId: string, coaches: string[]): Promise<void> {
  const { data: formation } = await client.models.Formation.get({ id: formationId });
  if (!formation) return;

  const existingCoaches = formation.coaches ?? [];
  const mergedCoaches = Array.from(new Set([...existingCoaches, ...coaches]));
  if (mergedCoaches.length !== existingCoaches.length) {
    await client.models.Formation.update({ id: formationId, coaches: mergedCoaches });
  }

  const { data: positions } = await client.models.FormationPosition.list({
    filter: { formationId: { eq: formationId } },
    limit: 1000,
  });

  await Promise.all((positions ?? []).map((position) => {
    const posCoaches = position.coaches ?? [];
    const mergedPosCoaches = Array.from(new Set([...posCoaches, ...coaches]));
    if (mergedPosCoaches.length === posCoaches.length) return Promise.resolve();
    return client.models.FormationPosition.update({ id: position.id, coaches: mergedPosCoaches });
  }));
}

/**
 * Resolves a `teamForm.selectedFormation` value into a real `Formation.id`
 * for the team being created/updated. A `template-N` value creates a brand
 * new `Formation` + its `FormationPosition`s from `FORMATION_TEMPLATES[N]`
 * first; any other value is an existing `Formation.id` (or '' / undefined
 * for "no formation"), shared onto `coaches` via `shareFormationWithCoaches`
 * before being passed through.
 *
 * Extracted verbatim (renamed) from `Management.tsx`'s module-local
 * `resolveFormationId`.
 */
export async function resolveFormationIdForTeam(
  selectedFormation: string,
  currentUserId: string,
  coaches: string[] = [currentUserId],
): Promise<string | undefined> {
  if (selectedFormation.startsWith('template-')) {
    const templateIndex = parseInt(selectedFormation.replace('template-', ''));
    const template = FORMATION_TEMPLATES[templateIndex];
    if (template) {
      const newFormation = await client.models.Formation.create({
        name: template.name,
        playerCount: template.playerCount,
        sport: 'Soccer',
        coaches,
      });
      if (newFormation.data) {
        await createFormationPositionsForFormation(
          newFormation.data.id,
          template.positions.map(pos => ({ positionName: pos.name, abbreviation: pos.abbr, role: pos.role })),
          coaches,
        );
        return newFormation.data.id;
      }
    }
  }
  if (selectedFormation) {
    await shareFormationWithCoaches(selectedFormation, coaches);
  }
  return selectedFormation || undefined;
}

/**
 * Creates `FormationPosition` rows for a formation, in order, with
 * `sortOrder` starting at 1. Extracted verbatim (renamed) from
 * `Management.tsx`'s module-local `createFormationPositions`.
 */
export async function createFormationPositionsForFormation(
  formationId: string,
  positions: { positionName: string; abbreviation: string; role?: string | null }[],
  coaches: string[],
): Promise<void> {
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    await client.models.FormationPosition.create({
      formationId,
      positionName: pos.positionName,
      abbreviation: pos.abbreviation,
      role: pos.role as FormationPositionRole,
      sortOrder: i + 1,
      coaches,
    });
  }
}

interface FormationFormValues {
  name: string;
  playerCount: string;
  sport: string;
  positions: { positionName: string; abbreviation: string; role?: FormationPositionRole | null }[];
}

/** Thrown by `createFormation`/`updateFormationWithPositions` when the form fails validation. Carries the same message `showWarning` has always shown. */
export class FormationValidationError extends Error {}

/**
 * Validates and creates a new `Formation` plus its positions.
 * Extracted from `Management.tsx`'s `handleCreateFormation`, minus the
 * toast/dispatch/analytics side effects, which stay at the call site.
 */
export async function createFormation(
  form: FormationFormValues,
  currentUserId: string,
): Promise<Formation> {
  const validated = validateFormationFormData(form);
  if ('error' in validated) throw new FormationValidationError(validated.error);

  const formation = await client.models.Formation.create({
    name: form.name,
    playerCount: validated.count,
    sport: form.sport,
    coaches: [currentUserId],
  });
  if (!formation.data) throw new Error('Failed to create formation');
  await createFormationPositionsForFormation(formation.data.id, form.positions, [currentUserId]);
  return formation.data;
}

/**
 * Validates and updates an existing `Formation` plus its positions
 * in-place (preserving `FormationPosition` IDs so
 * `TeamRoster.preferredPositions` references stay valid), deleting and
 * scrubbing any removed positions. Extracted verbatim from
 * `Management.tsx`'s `handleUpdateFormation`.
 */
export async function updateFormationWithPositions(
  formation: Formation,
  form: FormationFormValues,
  existingPositions: FormationPosition[],
  teamIdsUsingFormation: Set<string>,
): Promise<void> {
  const validated = validateFormationFormData(form);
  if ('error' in validated) throw new FormationValidationError(validated.error);

  await client.models.Formation.update({
    id: formation.id,
    name: form.name,
    playerCount: validated.count,
    sport: form.sport,
  });

  const { toUpdate, toCreate, toDeleteIds } = computeFormationPositionDiff(existingPositions, form.positions);

  await Promise.all(toUpdate.map(pos =>
    client.models.FormationPosition.update({
      id: pos.id,
      positionName: pos.positionName,
      abbreviation: pos.abbreviation,
      role: pos.role as FormationPositionRole,
      sortOrder: pos.sortOrder,
      xPct: pos.xPct ?? null,
      yPct: pos.yPct ?? null,
    })
  ));

  await Promise.all(toCreate.map(pos =>
    client.models.FormationPosition.create({
      formationId: formation.id,
      positionName: pos.positionName,
      abbreviation: pos.abbreviation,
      role: pos.role as FormationPositionRole,
      sortOrder: pos.sortOrder,
      xPct: pos.xPct ?? null,
      yPct: pos.yPct ?? null,
      coaches: formation.coaches || [],
    })
  ));

  if (toDeleteIds.length > 0) {
    const liveRosterPages = await Promise.all(
      [...teamIdsUsingFormation].map(teamId =>
        client.models.TeamRoster.list({ filter: { teamId: { eq: teamId } }, limit: 1000 })
      )
    );
    const liveRosters = liveRosterPages.flatMap(r => r.data);

    for (const posId of toDeleteIds) {
      const deletedSet = new Set([posId]);
      await Promise.all(
        liveRosters
          .map(entry => ({ entry, cleaned: scrubDeletedPositionPreferences(entry.preferredPositions, deletedSet) }))
          .filter(({ entry, cleaned }) => cleaned !== entry.preferredPositions)
          .map(({ entry, cleaned }) =>
            client.models.TeamRoster.update({
              id: entry.id,
              preferredPositions: cleaned ?? undefined,
            })
          )
      );
      await client.models.FormationPosition.delete({ id: posId });
    }
  }
}
