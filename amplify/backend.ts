import { defineBackend } from '@aws-amplify/backend';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { StartingPosition } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { storage } from './storage/resource';
import { sendInvitationEmail } from './functions/send-invitation-email/resource';
import { acceptInvitation } from './functions/accept-invitation/resource';
import { getUserInvitations } from './functions/get-user-invitations/resource';
import { createGitHubIssue } from './functions/create-github-issue/resource';
import { createGameNote } from './functions/create-game-note/resource';
import { updateGameNote } from './functions/update-game-note/resource';
import { deleteGameNote } from './functions/delete-game-note/resource';
import { rescindSendOff } from './functions/rescind-send-off/resource';
import { upsertCoachProfile } from './functions/upsert-coach-profile/resource';
import { getTeamCoachProfiles } from './functions/get-team-coach-profiles/resource';
import { deleteFormationSafe } from './functions/delete-formation-safe/resource';
import { deleteGameSafe } from './functions/delete-game-safe/resource';
import { deleteTeamSafe } from './functions/delete-team-safe/resource';
import { deletePlayerSafe } from './functions/delete-player-safe/resource';
import { archiveTeam } from './functions/archive-team/resource';
import { restoreTeam } from './functions/restore-team/resource';
import { assignTeamOwner } from './functions/assign-team-owner/resource';
import { createGameSafe } from './functions/create-game-safe/resource';
import { syncTeamCalendar } from './functions/sync-team-calendar/resource';
import { unlinkTeamCalendar } from './functions/unlink-team-calendar/resource';
import { revokeCoachAccess } from './functions/revoke-coach-access/resource';
import { generateShareLink } from './functions/generate-share-link/resource';
import { revokeShareLink } from './functions/revoke-share-link/resource';
import { listTeamShareLinks } from './functions/list-team-share-links/resource';
import { getFanGameView } from './functions/get-fan-game-view/resource';
import { getStatTrackerView } from './functions/get-stat-tracker-view/resource';
import { submitStatEvent } from './functions/submit-stat-event/resource';
import { emailGameSummary } from './functions/email-game-summary/resource';

const backend = defineBackend({
  auth,
  data,
  storage,
  sendInvitationEmail,
  acceptInvitation,
  getUserInvitations,
  createGitHubIssue,
  createGameNote,
  updateGameNote,
  deleteGameNote,
  rescindSendOff,
  upsertCoachProfile,
  getTeamCoachProfiles,
  deleteFormationSafe,
  deleteGameSafe,
  deleteTeamSafe,
  deletePlayerSafe,
  archiveTeam,
  restoreTeam,
  assignTeamOwner,
  createGameSafe,
  syncTeamCalendar,
  unlinkTeamCalendar,
  revokeCoachAccess,
  generateShareLink,
  revokeShareLink,
  listTeamShareLinks,
  getFanGameView,
  getStatTrackerView,
  submitStatEvent,
  emailGameSummary,
});

// Add deployment ID to outputs
const deploymentId = process.env.AWS_APP_ID || 'local';
backend.addOutput({
  custom: {
    deployment_id: deploymentId,
  },
});

// Add GA Measurement ID to outputs
const gaMeasurementId = process.env.GA_MEASUREMENT_ID;
if (gaMeasurementId) {
  backend.addOutput({
    custom: {
      ga_measurement_id: gaMeasurementId,
    },
  });
}

// SES identity ARN for scoped email permissions
const region = backend.stack.region;
const accountId = backend.stack.account;
const sesIdentityArn = `arn:aws:ses:${region}:${accountId}:identity/coachteamtrack.com`;

// SES configuration set ARN (used automatically by SES when a config set is attached to the identity)
const sesConfigSetArn = `arn:aws:ses:${region}:${accountId}:configuration-set/teamtrack-email-configuration`;

// Grant the sendInvitationEmail Lambda permission to send emails via SES
backend.sendInvitationEmail.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['ses:SendEmail', 'ses:SendRawEmail'],
    resources: [sesIdentityArn, sesConfigSetArn],
  })
);

// Get the DynamoDB table for team invitations
const teamInvitationTable = backend.data.resources.tables['TeamInvitation'];

// Add DynamoDB Stream event source to trigger email sending
backend.sendInvitationEmail.resources.lambda.addEventSource(
  new DynamoEventSource(teamInvitationTable, {
    startingPosition: StartingPosition.LATEST,
    batchSize: 1,
    retryAttempts: 3,
  })
);

// Grant table access for acceptInvitation Lambda
const teamTable = backend.data.resources.tables['Team'];
const playerTable = backend.data.resources.tables['Player'];
const formationTable = backend.data.resources.tables['Formation'];
const formationPositionTable = backend.data.resources.tables['FormationPosition'];
const teamRosterTable = backend.data.resources.tables['TeamRoster'];
const gameTable = backend.data.resources.tables['Game'];
const playTimeRecordTable = backend.data.resources.tables['PlayTimeRecord'];
const goalTable = backend.data.resources.tables['Goal'];
const shotTable = backend.data.resources.tables['Shot'];
const saveTable = backend.data.resources.tables['Save'];
const substitutionTable = backend.data.resources.tables['Substitution'];
const lineupAssignmentTable = backend.data.resources.tables['LineupAssignment'];
const playerAvailabilityTable = backend.data.resources.tables['PlayerAvailability'];
const gamePlanTable = backend.data.resources.tables['GamePlan'];
const plannedRotationTable = backend.data.resources.tables['PlannedRotation'];
const queuedSubstitutionTable = backend.data.resources.tables['QueuedSubstitution'];
teamTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);
teamInvitationTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);
playerTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);
formationTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);
formationPositionTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);
teamRosterTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);
gameTable.grantReadWriteData(backend.acceptInvitation.resources.lambda);

// Add table names as environment variables
backend.acceptInvitation.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.acceptInvitation.addEnvironment('TEAM_INVITATION_TABLE', teamInvitationTable.tableName);
backend.acceptInvitation.addEnvironment('PLAYER_TABLE', playerTable.tableName);
backend.acceptInvitation.addEnvironment('FORMATION_TABLE', formationTable.tableName);
backend.acceptInvitation.addEnvironment('FORMATION_POSITION_TABLE', formationPositionTable.tableName);
backend.acceptInvitation.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);
backend.acceptInvitation.addEnvironment('GAME_TABLE', gameTable.tableName);

// Grant Cognito access for acceptInvitation Lambda to fetch user email if missing in claims
backend.acceptInvitation.addEnvironment(
  'USER_POOL_ID',
  backend.auth.resources.userPool.userPoolId
);
backend.acceptInvitation.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['cognito-idp:AdminGetUser'],
    resources: [backend.auth.resources.userPool.userPoolArn],
  })
);

// TEAM-ARCHIVE-STEP8: TransactWriteItems is a distinct IAM action, not
// covered by grantReadWriteData's WRITE_DATA_ACTIONS (BatchWriteItem/
// PutItem/UpdateItem/DeleteItem only) — confirmed against aws-cdk-lib's
// perms.js. Required for the atomic invitation-accept + coaches-append
// TransactWriteCommand.
backend.acceptInvitation.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:TransactWriteItems'],
    resources: [teamInvitationTable.tableArn, teamTable.tableArn],
  })
);

// Grant table access for getUserInvitations Lambda
teamInvitationTable.grantReadData(backend.getUserInvitations.resources.lambda);
backend.getUserInvitations.addEnvironment('TEAMINVITATION_TABLE_NAME', teamInvitationTable.tableName);

// Grant Cognito access for getUserInvitations Lambda to fetch user email if missing in claims
backend.getUserInvitations.addEnvironment(
  'USER_POOL_ID',
  backend.auth.resources.userPool.userPoolId
);

backend.getUserInvitations.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['cognito-idp:AdminGetUser'],
    resources: [backend.auth.resources.userPool.userPoolArn],
  })
);

// Set APP_URL environment variable for sendInvitationEmail based on branch
const branchName = process.env.AWS_BRANCH || 'local';
const appUrl = branchName === 'main' ? 'https://coachteamtrack.com' : 'http://localhost:5173';
backend.sendInvitationEmail.addEnvironment('APP_URL', appUrl);

// Grant table access for createGitHubIssue Lambda (rate limiting table only)
const rateLimitTable = backend.data.resources.tables['BugReportRateLimit'];
rateLimitTable.grantReadWriteData(backend.createGitHubIssue.resources.lambda);
backend.createGitHubIssue.addEnvironment('RATE_LIMIT_TABLE_NAME', rateLimitTable.tableName);

// GitHub API credentials for creating issues from bug reports
// Store GITHUB_TOKEN in .env.local (never commit) and set via Amplify secrets in CI
const githubToken = process.env.GITHUB_TOKEN || '';
if (githubToken) {
  backend.createGitHubIssue.addEnvironment('GITHUB_TOKEN', githubToken);
}
const githubRepo = process.env.GITHUB_REPO || '';
if (githubRepo) {
  backend.createGitHubIssue.addEnvironment('GITHUB_REPO', githubRepo);
}

// Grant table access for createGameNote Lambda (secure custom mutation)
const gameNoteTable = backend.data.resources.tables['GameNote'];
gameNoteTable.grantReadWriteData(backend.createGameNote.resources.lambda);
gameTable.grantReadData(backend.createGameNote.resources.lambda);
teamRosterTable.grantReadData(backend.createGameNote.resources.lambda);
formationPositionTable.grantReadData(backend.createGameNote.resources.lambda);
backend.createGameNote.addEnvironment('FORMATION_POSITION_TABLE', formationPositionTable.tableName);
teamTable.grantReadData(backend.createGameNote.resources.lambda);
backend.createGameNote.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.createGameNote.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.createGameNote.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.createGameNote.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);

// Grant table access for updateGameNote Lambda (secure custom mutation)
gameNoteTable.grantReadWriteData(backend.updateGameNote.resources.lambda);
gameTable.grantReadData(backend.updateGameNote.resources.lambda);
teamTable.grantReadData(backend.updateGameNote.resources.lambda);
teamRosterTable.grantReadData(backend.updateGameNote.resources.lambda);
backend.updateGameNote.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.updateGameNote.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.updateGameNote.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.updateGameNote.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);

// Grant table access for deleteGameNote Lambda (authoritative secure delete)
gameNoteTable.grantReadWriteData(backend.deleteGameNote.resources.lambda);
gameTable.grantReadData(backend.deleteGameNote.resources.lambda);
teamTable.grantReadData(backend.deleteGameNote.resources.lambda);
backend.deleteGameNote.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.deleteGameNote.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.deleteGameNote.addEnvironment('TEAM_TABLE', teamTable.tableName);

// Grant table access for rescindSendOff Lambda (red-card send-off undo)
gameNoteTable.grantReadWriteData(backend.rescindSendOff.resources.lambda);
gameTable.grantReadData(backend.rescindSendOff.resources.lambda);
teamTable.grantReadData(backend.rescindSendOff.resources.lambda);
backend.rescindSendOff.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.rescindSendOff.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.rescindSendOff.addEnvironment('TEAM_TABLE', teamTable.tableName);

// Grant table access for upsertCoachProfile Lambda (least-privilege: CoachProfile only)
const coachProfileTable = backend.data.resources.tables['CoachProfile'];
backend.upsertCoachProfile.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
    resources: [coachProfileTable.tableArn],
  })
);
backend.upsertCoachProfile.addEnvironment('COACH_PROFILE_TABLE', coachProfileTable.tableName);

// Grant table access for getTeamCoachProfiles Lambda (read-only: Team + CoachProfile)
backend.getTeamCoachProfiles.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem'],
    resources: [teamTable.tableArn],
  })
);
backend.getTeamCoachProfiles.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem'],
    resources: [coachProfileTable.tableArn],
  })
);
backend.getTeamCoachProfiles.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.getTeamCoachProfiles.addEnvironment('COACH_PROFILE_TABLE', coachProfileTable.tableName);

// Grant table access for deleteFormationSafe Lambda (authoritative deletion guard)
formationTable.grantReadWriteData(backend.deleteFormationSafe.resources.lambda);
formationPositionTable.grantReadWriteData(backend.deleteFormationSafe.resources.lambda);
teamTable.grantReadData(backend.deleteFormationSafe.resources.lambda);
backend.deleteFormationSafe.addEnvironment('FORMATION_TABLE', formationTable.tableName);
backend.deleteFormationSafe.addEnvironment('FORMATION_POSITION_TABLE', formationPositionTable.tableName);
backend.deleteFormationSafe.addEnvironment('TEAM_TABLE', teamTable.tableName);

// Grant table access for deleteGameSafe Lambda (authoritative game delete with rollback)
gameTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
// TEAM-ARCHIVE-STEP8: read-only, for the archived-team delete guard.
teamTable.grantReadData(backend.deleteGameSafe.resources.lambda);
playTimeRecordTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
goalTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
shotTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
saveTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
gameNoteTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
substitutionTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
lineupAssignmentTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
playerAvailabilityTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
gamePlanTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
plannedRotationTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
queuedSubstitutionTable.grantReadWriteData(backend.deleteGameSafe.resources.lambda);
// grantReadWriteData above only authorizes the base table ARN, not its GSIs
// (confirmed against the synthesized IAM policy in .amplify/artifacts/
// cdk.out — no `/index/*` resource is included), same finding documented
// at revokeCoachAccess's Query grants below. deleteGameSafe's handler now
// Queries Goal/Shot/Save by their physical `gameId` GSI names
// (goalsByGameId/shotsByGameId/savesByGameId) instead of scanning, so it
// needs an explicit dynamodb:Query grant scoped to those index ARNs.
backend.deleteGameSafe.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [
      `${goalTable.tableArn}/index/goalsByGameId`,
      `${shotTable.tableArn}/index/shotsByGameId`,
      `${saveTable.tableArn}/index/savesByGameId`,
    ],
  })
);
backend.deleteGameSafe.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.deleteGameSafe.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.deleteGameSafe.addEnvironment('PLAY_TIME_RECORD_TABLE', playTimeRecordTable.tableName);
backend.deleteGameSafe.addEnvironment('GOAL_TABLE', goalTable.tableName);
backend.deleteGameSafe.addEnvironment('SHOT_TABLE', shotTable.tableName);
backend.deleteGameSafe.addEnvironment('SAVE_TABLE', saveTable.tableName);
backend.deleteGameSafe.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.deleteGameSafe.addEnvironment('SUBSTITUTION_TABLE', substitutionTable.tableName);
backend.deleteGameSafe.addEnvironment('LINEUP_ASSIGNMENT_TABLE', lineupAssignmentTable.tableName);
backend.deleteGameSafe.addEnvironment('PLAYER_AVAILABILITY_TABLE', playerAvailabilityTable.tableName);
backend.deleteGameSafe.addEnvironment('GAME_PLAN_TABLE', gamePlanTable.tableName);
backend.deleteGameSafe.addEnvironment('PLANNED_ROTATION_TABLE', plannedRotationTable.tableName);
backend.deleteGameSafe.addEnvironment('QUEUED_SUBSTITUTION_TABLE', queuedSubstitutionTable.tableName);

// Grant table access for deleteTeamSafe Lambda (authoritative team delete with rollback)
teamTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
gameTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
teamRosterTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
teamInvitationTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
playTimeRecordTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
goalTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
shotTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
saveTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
gameNoteTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
substitutionTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
lineupAssignmentTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
playerAvailabilityTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
gamePlanTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
plannedRotationTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
backend.deleteTeamSafe.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.deleteTeamSafe.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.deleteTeamSafe.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);
backend.deleteTeamSafe.addEnvironment('TEAM_INVITATION_TABLE', teamInvitationTable.tableName);
backend.deleteTeamSafe.addEnvironment('PLAY_TIME_RECORD_TABLE', playTimeRecordTable.tableName);
backend.deleteTeamSafe.addEnvironment('GOAL_TABLE', goalTable.tableName);
backend.deleteTeamSafe.addEnvironment('SHOT_TABLE', shotTable.tableName);
backend.deleteTeamSafe.addEnvironment('SAVE_TABLE', saveTable.tableName);
backend.deleteTeamSafe.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.deleteTeamSafe.addEnvironment('SUBSTITUTION_TABLE', substitutionTable.tableName);
backend.deleteTeamSafe.addEnvironment('LINEUP_ASSIGNMENT_TABLE', lineupAssignmentTable.tableName);
backend.deleteTeamSafe.addEnvironment('PLAYER_AVAILABILITY_TABLE', playerAvailabilityTable.tableName);
backend.deleteTeamSafe.addEnvironment('GAME_PLAN_TABLE', gamePlanTable.tableName);
backend.deleteTeamSafe.addEnvironment('PLANNED_ROTATION_TABLE', plannedRotationTable.tableName);

// Grant table access for deletePlayerSafe Lambda (authoritative player delete with rollback)
playerTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
// TEAM-ARCHIVE-STEP8: read-only, for the archived-team delete guard.
teamTable.grantReadData(backend.deletePlayerSafe.resources.lambda);
teamRosterTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
playTimeRecordTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
goalTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
shotTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
saveTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
gameNoteTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
playerAvailabilityTable.grantReadWriteData(backend.deletePlayerSafe.resources.lambda);
backend.deletePlayerSafe.addEnvironment('PLAYER_TABLE', playerTable.tableName);
backend.deletePlayerSafe.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.deletePlayerSafe.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);
backend.deletePlayerSafe.addEnvironment('PLAY_TIME_RECORD_TABLE', playTimeRecordTable.tableName);
backend.deletePlayerSafe.addEnvironment('GOAL_TABLE', goalTable.tableName);
backend.deletePlayerSafe.addEnvironment('SHOT_TABLE', shotTable.tableName);
backend.deletePlayerSafe.addEnvironment('SAVE_TABLE', saveTable.tableName);
backend.deletePlayerSafe.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.deletePlayerSafe.addEnvironment('PLAYER_AVAILABILITY_TABLE', playerAvailabilityTable.tableName);

// Grant table access for restoreTeam Lambda (least-privilege: Team get/update only, no delete)
backend.restoreTeam.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
    resources: [teamTable.tableArn],
  })
);
backend.restoreTeam.addEnvironment('TEAM_TABLE', teamTable.tableName);

// Grant table access for assignTeamOwner Lambda (least-privilege: Team get/update only, no delete)
backend.assignTeamOwner.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
    resources: [teamTable.tableArn],
  })
);
backend.assignTeamOwner.addEnvironment('TEAM_TABLE', teamTable.tableName);

// Grant table access for archiveTeam Lambda (least-privilege: Team get/update;
// TeamInvitation scan + per-item update for the pending-invitation sweep)
backend.archiveTeam.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
    resources: [teamTable.tableArn],
  })
);
backend.archiveTeam.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Scan', 'dynamodb:UpdateItem'],
    resources: [teamInvitationTable.tableArn],
  })
);
backend.archiveTeam.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.archiveTeam.addEnvironment('TEAM_INVITATION_TABLE', teamInvitationTable.tableName);

// Grant table access for createGameSafe Lambda (TEAM-ARCHIVE-STEP11 Part 1)
backend.createGameSafe.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:PutItem'],
    resources: [gameTable.tableArn],
  })
);
backend.createGameSafe.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem'],
    resources: [teamTable.tableArn],
  })
);
backend.createGameSafe.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.createGameSafe.addEnvironment('TEAM_TABLE', teamTable.tableName);

// Grant table access for syncTeamCalendar Lambda (Calendar Feed Import).
// Least-privilege, matching exactly what handler.ts does: Scan the team's
// games (no GSI -- Finding 10) + Put new games + Update existing games on
// the Game table; Get + Update the Team record (status fields); Get + Put +
// Update on CalendarFeed (read a saved feed to re-sync, write a newly
// linked/replaced one -- no DeleteItem, that's unlinkTeamCalendar's job).
// No dynamodb:Query anywhere -- there's no GSI.
const calendarFeedTable = backend.data.resources.tables['CalendarFeed'];
backend.syncTeamCalendar.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Scan', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
    resources: [gameTable.tableArn],
  })
);
backend.syncTeamCalendar.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
    resources: [teamTable.tableArn],
  })
);
backend.syncTeamCalendar.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
    resources: [calendarFeedTable.tableArn],
  })
);
backend.syncTeamCalendar.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.syncTeamCalendar.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.syncTeamCalendar.addEnvironment('CALENDAR_FEED_TABLE', calendarFeedTable.tableName);

// Grant table access for unlinkTeamCalendar Lambda (least-privilege: Team
// get/update for the status-field clear, CalendarFeed delete only -- no
// PutItem, that's syncTeamCalendar's job).
backend.unlinkTeamCalendar.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
    resources: [teamTable.tableArn],
  })
);
backend.unlinkTeamCalendar.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:DeleteItem'],
    resources: [calendarFeedTable.tableArn],
  })
);
backend.unlinkTeamCalendar.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.unlinkTeamCalendar.addEnvironment('CALENDAR_FEED_TABLE', calendarFeedTable.tableName);

// Grant table access for revokeCoachAccess Lambda (ISSUE-162-REVOKE-COACH-
// ACCESS-CASCADE.md, file #8). Least-privilege, matching exactly what
// handler.ts does: Get + Update on Team (no Scan -- the original draft's
// cross-team remainingTeams scan is gone, Major 4 is moot); Query (not
// Scan) + Update + Get on TeamRoster/FieldPosition/Game/TeamInvitation --
// Data Model/API Impact's Minor-8 GSI-existence check (verified against
// the deployed CDK synth output in .amplify/artifacts/cdk.out before this
// handler was written) confirmed a teamId-hash-key, ALL-projection
// relationship GSI exists on all four (gsi-Team.roster/positions/games/
// invitations), so Query against the confirmed index is used instead of a
// full-table Scan -- table ARNs alone do not authorize a Query against a
// GSI, so each policy below also grants the specific index ARN.
const fieldPositionTable = backend.data.resources.tables['FieldPosition'];

backend.revokeCoachAccess.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
    resources: [teamTable.tableArn],
  })
);
backend.revokeCoachAccess.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:GetItem'],
    resources: [teamRosterTable.tableArn, `${teamRosterTable.tableArn}/index/gsi-Team.roster`],
  })
);
backend.revokeCoachAccess.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:GetItem'],
    resources: [fieldPositionTable.tableArn, `${fieldPositionTable.tableArn}/index/gsi-Team.positions`],
  })
);
backend.revokeCoachAccess.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:GetItem'],
    resources: [gameTable.tableArn, `${gameTable.tableArn}/index/gsi-Team.games`],
  })
);
backend.revokeCoachAccess.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:GetItem'],
    resources: [teamInvitationTable.tableArn, `${teamInvitationTable.tableArn}/index/gsi-Team.invitations`],
  })
);
backend.revokeCoachAccess.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.revokeCoachAccess.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);
backend.revokeCoachAccess.addEnvironment('FIELD_POSITION_TABLE', fieldPositionTable.tableName);
backend.revokeCoachAccess.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.revokeCoachAccess.addEnvironment('TEAM_INVITATION_TABLE', teamInvitationTable.tableName);

// ── Milestone B1: Fan Mode (public read-only) ──────────────────────────
// Following the CalendarFeed/GameNote least-privilege grant pattern: each
// Lambda only gets the specific actions its handler actually performs.
const shareLinkTable = backend.data.resources.tables['ShareLink'];
const fanViewRateLimitTable = backend.data.resources.tables['FanViewRateLimit'];

// generate-share-link: read Team (membership/archived-team check), read/
// write ShareLink (create-before-revoke), Query ShareLink's teamId index to
// find any existing active link of the same type to revoke.
teamTable.grantReadData(backend.generateShareLink.resources.lambda);
shareLinkTable.grantReadWriteData(backend.generateShareLink.resources.lambda);
backend.generateShareLink.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [`${shareLinkTable.tableArn}/index/shareLinksByTeamId`],
  })
);
backend.generateShareLink.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.generateShareLink.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);

// revoke-share-link: read ShareLink (resolve teamId) + Team (membership
// check), update ShareLink (set revokedAt).
teamTable.grantReadData(backend.revokeShareLink.resources.lambda);
shareLinkTable.grantReadWriteData(backend.revokeShareLink.resources.lambda);
backend.revokeShareLink.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.revokeShareLink.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);

// list-team-share-links: read Team (membership check), Query ShareLink's
// teamId index for the InvitationManagement.tsx display.
teamTable.grantReadData(backend.listTeamShareLinks.resources.lambda);
backend.listTeamShareLinks.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [`${shareLinkTable.tableArn}/index/shareLinksByTeamId`],
  })
);
backend.listTeamShareLinks.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.listTeamShareLinks.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);

// get-fan-game-view: guest + authenticated(identityPool) -- read ShareLink
// (token lookup) + Team (curated payload), read/write FanViewRateLimit
// (both rate-limit dimensions), Query Game's teamId index (4-branch
// selection), Query PlayTimeRecord/Goal/Substitution's gameId indexes
// (on-field lineup + recent events), read Player/FieldPosition (name/
// position lookups for the anonymized payload).
shareLinkTable.grantReadData(backend.getFanGameView.resources.lambda);
teamTable.grantReadData(backend.getFanGameView.resources.lambda);
fanViewRateLimitTable.grantReadWriteData(backend.getFanGameView.resources.lambda);
playerTable.grantReadData(backend.getFanGameView.resources.lambda);
fieldPositionTable.grantReadData(backend.getFanGameView.resources.lambda);
backend.getFanGameView.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [
      `${gameTable.tableArn}/index/gamesByTeamId`,
      `${playTimeRecordTable.tableArn}/index/playTimeRecordsByGameId`,
      `${goalTable.tableArn}/index/goalsByGameId`,
      `${substitutionTable.tableArn}/index/substitutionsByGameId`,
    ],
  })
);
backend.getFanGameView.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);
backend.getFanGameView.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.getFanGameView.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.getFanGameView.addEnvironment('FAN_VIEW_RATE_LIMIT_TABLE', fanViewRateLimitTable.tableName);
backend.getFanGameView.addEnvironment('PLAY_TIME_RECORD_TABLE', playTimeRecordTable.tableName);
backend.getFanGameView.addEnvironment('PLAYER_TABLE', playerTable.tableName);
backend.getFanGameView.addEnvironment('FIELD_POSITION_TABLE', fieldPositionTable.tableName);
backend.getFanGameView.addEnvironment('GOAL_TABLE', goalTable.tableName);
backend.getFanGameView.addEnvironment('SUBSTITUTION_TABLE', substitutionTable.tableName);

// delete-team-safe: ShareLink cascade (mirrors its existing TeamInvitation
// cascade by teamId).
shareLinkTable.grantReadWriteData(backend.deleteTeamSafe.resources.lambda);
backend.deleteTeamSafe.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);

// archive-team: extend its existing TeamInvitation-sweeping behavior to
// also revoke any active ShareLinks for the team (Query by teamId index +
// per-item conditional UpdateItem, same shape as the TeamInvitation sweep).
backend.archiveTeam.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query', 'dynamodb:UpdateItem'],
    resources: [shareLinkTable.tableArn, `${shareLinkTable.tableArn}/index/shareLinksByTeamId`],
  })
);
backend.archiveTeam.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);

// ── Milestone B2: Sideline Stat Tracker (public write) ─────────────────

// get-stat-tracker-view: guest + authenticated(identityPool) -- read
// ShareLink (token lookup) + Team (curated payload), read/write
// FanViewRateLimit (read-dimension rate limit), Query Game's teamId index
// (4-branch selection), Query TeamRoster's gsi-Team.roster index + read
// Player (active-roster picker payload). Save Auto-Goalkeeper Attribution
// adds: Query PlayTimeRecord's playTimeRecordsByGameId GSI + read
// FormationPosition (plain BatchGetItem on the base table), both only
// queried when game.status === 'in-progress', to derive
// activeGoalkeeperId. Live score fix adds: Query Goal's goalsByGameId GSI
// only (no grantReadData -- no full-table Scan/GetItem, no other Goal GSI),
// queried when the broader `isLive` holds (in-progress OR halftime), to
// derive ourScore/opponentScore via amplify/functions/shared/score.ts's
// resolveScore instead of the stale persisted Game row.
shareLinkTable.grantReadData(backend.getStatTrackerView.resources.lambda);
teamTable.grantReadData(backend.getStatTrackerView.resources.lambda);
fanViewRateLimitTable.grantReadWriteData(backend.getStatTrackerView.resources.lambda);
playerTable.grantReadData(backend.getStatTrackerView.resources.lambda);
playTimeRecordTable.grantReadData(backend.getStatTrackerView.resources.lambda);
formationPositionTable.grantReadData(backend.getStatTrackerView.resources.lambda);
backend.getStatTrackerView.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [
      `${gameTable.tableArn}/index/gamesByTeamId`,
      `${teamRosterTable.tableArn}/index/gsi-Team.roster`,
      `${playTimeRecordTable.tableArn}/index/playTimeRecordsByGameId`,
      `${goalTable.tableArn}/index/goalsByGameId`,
    ],
  })
);
backend.getStatTrackerView.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);
backend.getStatTrackerView.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.getStatTrackerView.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.getStatTrackerView.addEnvironment('FAN_VIEW_RATE_LIMIT_TABLE', fanViewRateLimitTable.tableName);
backend.getStatTrackerView.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);
backend.getStatTrackerView.addEnvironment('PLAYER_TABLE', playerTable.tableName);
backend.getStatTrackerView.addEnvironment('PLAY_TIME_RECORD_TABLE', playTimeRecordTable.tableName);
backend.getStatTrackerView.addEnvironment('FORMATION_POSITION_TABLE', formationPositionTable.tableName);
backend.getStatTrackerView.addEnvironment('GOAL_TABLE', goalTable.tableName);

// submit-stat-event: guest + authenticated(identityPool) -- read ShareLink
// (token lookup) + Team (fresh coaches[] + archived-team check via the
// shared pipeline), read/write FanViewRateLimit (write-dimension rate limit
// AND the clientEventId dedup marker, which reuses the same table), Query
// Game's teamId index (4-branch selection/tiebreak) and TeamRoster's
// gsi-Team.roster index (playerId/assistPlayerId membership validation).
// The actual Goal/Shot/Save WRITE itself does not need a DynamoDB table
// grant at all -- it goes through AppSync via the schema-level
// `allow.resource(submitStatEvent).to(['mutate'])` grant in
// amplify/data/resource.ts (see that file's comment for why this is
// schema-wide/mutate-verb-wide by construction, not a narrower per-model
// grant), which Amplify wires onto this Lambda's own execution role
// automatically -- confirmed live by this milestone's validation spike.
shareLinkTable.grantReadData(backend.submitStatEvent.resources.lambda);
teamTable.grantReadData(backend.submitStatEvent.resources.lambda);
fanViewRateLimitTable.grantReadWriteData(backend.submitStatEvent.resources.lambda);
backend.submitStatEvent.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [
      `${gameTable.tableArn}/index/gamesByTeamId`,
      `${teamRosterTable.tableArn}/index/gsi-Team.roster`,
    ],
  })
);
backend.submitStatEvent.addEnvironment('SHARE_LINK_TABLE', shareLinkTable.tableName);
backend.submitStatEvent.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.submitStatEvent.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.submitStatEvent.addEnvironment('FAN_VIEW_RATE_LIMIT_TABLE', fanViewRateLimitTable.tableName);
backend.submitStatEvent.addEnvironment('TEAM_ROSTER_TABLE', teamRosterTable.tableName);

// Grant table access for emailGameSummary Lambda ("Email Me a Game
// Summary" plan). Least-privilege, per-table PolicyStatements: GetItem on
// Game/Team; Query (not Scan, Major 1 / plan §3.7) on the confirmed
// Goal/GameNote relationship GSIs -- table ARN alone does not authorize a
// GSI Query (see revoke-coach-access's own comment on this above), so both
// the table and index ARNs are granted; GetItem+BatchGetItem on Player;
// AdminGetUser for server-side caller-email resolution (accept-invitation
// pattern); SES send reusing the identity/config-set ARNs already computed
// above for sendInvitationEmail; UpdateItem only on the new dedicated
// rate-limit table (Major 4 / plan §3.8).
backend.emailGameSummary.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem'],
    resources: [gameTable.tableArn, teamTable.tableArn],
  })
);

backend.emailGameSummary.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [
      goalTable.tableArn, `${goalTable.tableArn}/index/gsi-Game.goals`,
      gameNoteTable.tableArn, `${gameNoteTable.tableArn}/index/gsi-Game.gameNotes`,
    ],
  })
);

backend.emailGameSummary.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem'],
    resources: [playerTable.tableArn],
  })
);

backend.emailGameSummary.addEnvironment('GAME_TABLE', gameTable.tableName);
backend.emailGameSummary.addEnvironment('TEAM_TABLE', teamTable.tableName);
backend.emailGameSummary.addEnvironment('GOAL_TABLE', goalTable.tableName);
backend.emailGameSummary.addEnvironment('GAME_NOTE_TABLE', gameNoteTable.tableName);
backend.emailGameSummary.addEnvironment('PLAYER_TABLE', playerTable.tableName);

// Cognito email resolution (accept-invitation pattern, plan §3.4)
backend.emailGameSummary.addEnvironment('USER_POOL_ID', backend.auth.resources.userPool.userPoolId);
backend.emailGameSummary.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['cognito-idp:AdminGetUser'],
    resources: [backend.auth.resources.userPool.userPoolArn],
  })
);

// SES send (reuses the identity/config-set ARNs already computed above for sendInvitationEmail)
backend.emailGameSummary.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['ses:SendEmail', 'ses:SendRawEmail'],
    resources: [sesIdentityArn, sesConfigSetArn],
  })
);

// Rate limiting (Major 4 / plan §3.8) — Lambda-only table, UpdateItem only
// (atomic ADD counter), no GetItem/Query needed since checkRateLimit's
// single UpdateCommand with ReturnValues: 'ALL_NEW' both writes and reads.
const emailGameSummaryRateLimitTable = backend.data.resources.tables['EmailGameSummaryRateLimit'];
backend.emailGameSummary.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:UpdateItem'],
    resources: [emailGameSummaryRateLimitTable.tableArn],
  })
);
backend.emailGameSummary.addEnvironment('RATE_LIMIT_TABLE', emailGameSummaryRateLimitTable.tableName);
