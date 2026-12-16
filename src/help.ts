/**
 * TeamTrack Help System - Types and Content
 *
 * Single-module barrel for the Phase 1 context-aware help feature.
 * Exports HelpScreenKey (type) and HELP_CONTENT (value).
 *
 * Internal interfaces (HelpTask, HelpTip, ScreenHelpContent, HelpContentRegistry)
 * are not exported to avoid knip "unused export" warnings in Phase 1.
 * They can be exported in Phase 2 when additional consumers exist.
 *
 * Phase 2 note: OnboardingContent is intentionally omitted here until
 * OnboardingOverlay.tsx is implemented.
 */

// ---------------------------------------------------------------------------
// Exported types - these have consumers in Phase 1
// ---------------------------------------------------------------------------

/**
 * Identifies which help article to display.
 * One key per distinct screen context where help content differs meaningfully.
 *
 * GameManagement uses four keys - one per game state - because each state
 * surfaces different affordances and the coach's questions differ entirely.
 *
 * Management uses five keys - one per sub-section - because Teams setup help
 * is unrelated to Sharing/Permissions help.
 */
export type HelpScreenKey =
  // Home screen
  | 'home'
  // Game Management - four states derived from gameState.status
  | 'game-scheduled'
  | 'game-in-progress'
  | 'game-halftime'
  | 'game-completed'
  // Season Reports
  | 'season-reports'
  // Management - five sub-sections matching activeSection values ('classic' only)
  | 'manage-teams'
  | 'manage-players'
  | 'manage-formations'
  | 'manage-sharing'
  | 'manage-app'
  // My Team hub -- 'new'-only surfaces (Phase 3 Item 2). Each is a distinct
  // context with its own flow, not a reuse of the manage-* keys above,
  // which describe Management.tsx's tab/expand-collapse interaction model.
  | 'manage-team-list'
  | 'manage-team-page'
  | 'manage-players-new'
  | 'manage-formations-library'
  // User Profile
  | 'profile'
  // Formation Visual Editor (modal, sub-context of manage-formations)
  | 'formation-visual-editor';

// ---------------------------------------------------------------------------
// Internal types - used for type-checking HELP_CONTENT; not exported in Phase 1
// ---------------------------------------------------------------------------

/**
 * A single "How do I...?" task entry.
 * Displayed as a numbered list of steps under a bolded title.
 */
interface HelpTask {
  /** e.g. "Make a substitution mid-game" */
  title: string;
  /** Ordered, imperative instructions. Max 6 steps per task. */
  steps: string[];
}

/**
 * A pro tip, shortcut, or important warning.
 * Displayed as a highlighted callout card with a green left border.
 */
interface HelpTip {
  /** Plain text only. No markdown, no HTML. Keep under 80 characters. */
  text: string;
}

/**
 * The complete help article for one screen context.
 */
interface ScreenHelpContent {
  /**
   * Display title in the modal header.
   * Should match the screen name as the coach sees it in the UI.
   */
  screenTitle: string;

  /**
  * 1-2 sentence plain-English description of what this screen is for.
   * Written for a first-time coach, not a developer.
   */
  overview: string;

  /**
   * "How do I...?" task entries. Each renders as a titled numbered step list.
   * Limit to 4 tasks per screen. Most common questions first.
   */
  tasks: HelpTask[];

  /**
   * Pro tips, shortcuts, or important warnings.
   * Limit to 3 per screen.
   */
  tips: HelpTip[];

  /**
   * Optional. Other screen keys a coach might need next.
   * Rendered as navigation affordances at the bottom of the modal.
   * Max 2 related screens.
   */
  relatedScreens?: HelpScreenKey[];
}

/**
 * The complete registry of all help articles, keyed by HelpScreenKey.
 * TypeScript enforces that all 13 keys are present.
 */
type HelpContentRegistry = Record<HelpScreenKey, ScreenHelpContent>;

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

/**
 * The complete registry of all 13 screen help articles.
 * TypeScript's Record type ensures a compile error if any key is missing.
 */
export const HELP_CONTENT: HelpContentRegistry = {
  // @help-content: home
  'home': {
    screenTitle: 'Games List',
    overview: 'This is your home screen - it shows all your games grouped by status: active, upcoming, and past. Tap any game card to open it.',
    tasks: [
      {
        title: 'Schedule a new game',
        steps: [
          'Tap "+ Schedule New Game" at the top of the screen.',
          'Select your team from the dropdown.',
          'Enter the opponent name and choose a date and time.',
          'Toggle "Home Game" on if you are playing at your home field.',
          'Tap "Create" to save the game.',
        ],
      },
      {
        title: 'Open an existing game',
        steps: [
          'Tap the game card in the list to open it.',
        ],
      },
      {
        title: 'Delete a game',
        steps: [
          'Tap the game card to open it.',
          'Scroll to the bottom of the game screen.',
          'Tap "Delete Game" and confirm.',
        ],
      },
    ],
    tips: [
      { text: 'Active and in-progress games always appear at the top of the list.' },
      { text: 'Completed games appear at the bottom, sorted most recent first.' },
    ],
    relatedScreens: ['game-scheduled', 'manage-teams'],
  },

  // @help-content: game-scheduled
  'game-scheduled': {
    screenTitle: 'Game Management - Pre-Game',
    overview: 'Before kick-off, set up your lineup and mark which players are available. Use the Plan tab to configure rotations. When the roster is ready, tap "Start Game" to begin.',
    tasks: [
      {
        title: 'Mark a player\'s availability',
        steps: [
          'Tap "+ Mark a player unavailable".',
          'Pick the player from the list of available players.',
          'Choose their status: Absent, Late Arrival, or Injured.',
          'To change or clear a status later, tap their status pill in the exceptions list to pick a new one, or tap "Undo" to mark them available again.',
        ],
      },
      {
        title: 'Understand availability statuses',
        steps: [
          'Available - player is present and ready to play from kick-off.',
          'Absent - player is not at the game; excluded from all rotations.',
          'Late Arrival - player will arrive partway through the game.',
          'For Late Arrival, enter the expected arrival minute so the planner accounts for them.',
        ],
      },
      {
        title: 'Set the starting lineup',
        steps: [
          'The Plan tab shows your lineup positions.',
          'Use the select dropdowns to assign players to positions.',
          'All positions must be filled before starting the game.',
        ],
      },
      {
        title: 'Start the game',
        steps: [
          'Confirm all availability is set correctly.',
          'Tap "Start Game" in the top bar or at the bottom of the screen.',
        ],
      },
    ],
    tips: [
      { text: 'Setting availability before kick-off enables fair rotation calculations.' },
      { text: 'Late Arrival players are included in rotations from their expected arrival time.' },
    ],
    relatedScreens: ['game-in-progress'],
  },

  // @help-content: game-in-progress
  'game-in-progress': {
    screenTitle: 'Game Management - In Progress',
    overview: 'Manage the live game: swap players in and out, record goals, log notes, and track who needs more time on the field.',
    tasks: [
      {
        title: 'Make a substitution',
        steps: [
          'Go to the Lineup tab.',
          'Tap the position you want to change.',
          'Select the bench player you want to bring on.',
          'Confirm the substitution.',
        ],
      },
      {
        title: 'Record a goal',
        steps: [
          'Go to the Goals tab.',
          'Tap "+ Home Goal" or "+ Away Goal".',
          'Optionally select the goal scorer from your roster.',
          'Tap "Save Goal".',
        ],
      },
      {
        title: 'Log a player note (card or gold star)',
        steps: [
          'Go to the Notes tab.',
          'Tap the icon next to the player\'s name.',
          'Choose Yellow Card, Red Card, or Gold Star.',
        ],
      },
      {
        title: 'Find the next player to bring on',
        steps: [
          'Go to the Bench tab.',
          'Players are sorted by least play time - bring on the player at the top.',
        ],
      },
    ],
    tips: [
      { text: 'The rotation widget shows when the next planned rotation is due.' },
      { text: 'Bench tab automatically sorts by least play time to guide fair rotation.' },
      { text: 'Pause the timer during stoppages to keep play-time records accurate.' },
    ],
    relatedScreens: ['game-halftime'],
  },

  // @help-content: game-halftime
  'game-halftime': {
    screenTitle: 'Game Management - Halftime',
    overview: 'Adjust your lineup for the second half before restarting. The halftime lineup defaults to the second-half rotation from your Game Planner.',
    tasks: [
      {
        title: 'Change a player\'s starting position for the second half',
        steps: [
          'The Lineup tab shows the proposed halftime lineup.',
          'Tap a position to swap the player assigned to it.',
          'Select the replacement player from the list.',
        ],
      },
      {
        title: 'Understand the halftime lineup',
        steps: [
          'If you have a Game Planner rotation set, the halftime lineup is pre-populated from it.',
          'If no planner is set, the halftime lineup mirrors the end-of-first-half lineup.',
          'Changes here do not affect first-half play-time records.',
        ],
      },
      {
        title: 'Start the second half',
        steps: [
          'Review the halftime lineup on the Lineup tab.',
          'Tap "Start 2nd Half" when ready.',
        ],
      },
    ],
    tips: [
      { text: 'Changes to the lineup at halftime don\'t affect first-half play-time records.' },
      { text: 'If the planner has a second-half rotation, the halftime lineup is pre-filled.' },
    ],
    relatedScreens: ['game-in-progress'],
  },

  // @help-content: game-completed
  'game-completed': {
    screenTitle: 'Game Management - Completed',
    overview: 'Review the final result and play-time summary for each player. This game\'s data is automatically included in your Season Report.',
    tasks: [
      {
        title: 'View play time per player',
        steps: [
          'The completed game screen shows a play-time summary for each player.',
          'Scroll down to see all players and their minutes played.',
        ],
      },
      {
        title: 'Navigate to the Season Report',
        steps: [
          'Tap the Reports tab in the bottom navigation.',
          'Select your team to view cumulative season stats.',
        ],
      },
    ],
    tips: [
      { text: 'Play-time data from this game feeds the Season Report automatically.' },
      { text: 'Completed games cannot be restarted. Contact support if ended in error.' },
    ],
    relatedScreens: ['season-reports', 'home'],
  },

  // @help-content: season-reports
  'season-reports': {
    screenTitle: 'Season Reports',
    overview: 'View cumulative play time, goals, and statistics for every player across all completed games in the season.',
    tasks: [
      {
        title: 'Read a player\'s season stats',
        steps: [
          'Find the player row in the stats table.',
          'Columns show total play time, goals, assists, gold stars, and cards.',
          'Tap the player row to expand their game-by-game breakdown.',
        ],
      },
      {
        title: 'Sort the stats table',
        steps: [
          'Tap a column header (e.g., "Play Time" or "Goals") to sort by that column.',
          'Tap again to reverse the sort order.',
        ],
      },
      {
        title: 'Filter by team',
        steps: [
          'If you manage multiple teams, use the team selector at the top.',
          'Select a team to show stats for that team only.',
        ],
      },
    ],
    tips: [
      { text: 'Only completed games are included in season totals.' },
      { text: 'Gold stars and cards are tracked per game and summed here.' },
    ],
    relatedScreens: ['game-completed', 'home'],
  },

  // @help-content: manage-teams
  'manage-teams': {
    screenTitle: 'Management - Teams',
    overview: 'Create and configure your teams, including half length, maximum players on field, and the formation used for lineups.',
    tasks: [
      {
        title: 'Create a new team',
        steps: [
          'Tap "+ Add Team".',
          'Enter the team name.',
          'Set the half length in minutes.',
          'Set the maximum number of players on the field.',
          'Choose a formation from the list.',
          'Tap "Save" to create the team.',
        ],
      },
      {
        title: 'Edit an existing team',
        steps: [
          'Tap the team name to expand its settings.',
          'Tap "Edit" to change the team details.',
          'Update the fields and tap "Save".',
        ],
      },
      {
        title: 'Delete a team',
        steps: [
          'Swipe the team row to the left to reveal the delete action.',
          'Tap "Delete" and confirm.',
          'Warning: deleting a team removes all associated roster entries and games.',
        ],
      },
    ],
    tips: [
      { text: 'Half length and max players affect the rotation planner\'s calculations.' },
      { text: 'You can share a team with another coach from the Sharing tab.' },
    ],
    relatedScreens: ['manage-formations', 'manage-sharing'],
  },

  // @help-content: manage-players
  'manage-players': {
    screenTitle: 'Management - Players',
    overview: 'Manage your player roster - add players, assign jersey numbers, set preferred positions, and assign players to teams.',
    tasks: [
      {
        title: 'Add a new player',
        steps: [
          'Tap "+ Add Player".',
          'Enter the player\'s first and last name.',
          'Enter their jersey number.',
          'Tap "Save" to add the player.',
        ],
      },
      {
        title: 'Assign a player to a team',
        steps: [
          'Find the player in the players list.',
          'Expand their entry and tap "Add to Team".',
          'Select the team from the dropdown.',
          'Tap "Save".',
        ],
      },
      {
        title: 'Set preferred positions for a player',
        steps: [
          'Expand the player\'s entry.',
          'Tap position chips to toggle them on or off.',
          'Selected positions are the player\'s preferences for the rotation planner.',
        ],
      },
      {
        title: 'Remove a player from a team',
        steps: [
          'Find the player in the team\'s roster.',
          'Swipe their roster entry to the left.',
          'Tap "Remove" and confirm.',
        ],
      },
    ],
    tips: [
      { text: 'Jersey numbers are used to sort players in the bench and lineup views.' },
      { text: 'Preferred positions guide the rotation planner when assigning field spots.' },
      { text: 'When a player has no preferred position set, the planner also considers their recent season history as a fallback hint.' },
    ],
    relatedScreens: ['manage-teams'],
  },

  // @help-content: manage-formations
  'manage-formations': {
    screenTitle: 'Management - Formations',
    overview: 'Create and manage field formations that define the position slots available in your lineup and Game Planner.',
    tasks: [
      {
        title: 'Create a new formation',
        steps: [
          'Tap "+ Add Formation".',
          'Enter a name for the formation (e.g., "4-3-3").',
          'Set the number of field players.',
          'Add position slots with names and abbreviations.',
          'Tap "Save".',
        ],
      },
      {
        title: 'Assign a formation to a team',
        steps: [
          'Go to the Teams tab.',
          'Expand the team and tap "Edit".',
          'Select the formation from the dropdown.',
          'Tap "Save".',
        ],
      },
      {
        title: 'Delete a formation',
        steps: [
          'Swipe the formation row to the left.',
          'Tap "Delete" and confirm.',
          'Note: formations in use by a team cannot be deleted.',
        ],
      },
    ],
    tips: [
      { text: 'A formation defines the position names shown in the Game Planner and live game.' },
      { text: 'Built-in formation templates are available to start from common configurations.' },
    ],
    relatedScreens: ['manage-teams'],
  },

  // @help-content: manage-team-list
  'manage-team-list': {
    screenTitle: 'My Team',
    overview: 'Create new teams and switch between your active teams. Tap a team to open its page, where you configure formation, roster, sharing, and calendar sync.',
    tasks: [
      {
        title: 'Create a new team',
        steps: [
          'Tap "+ Create New Team".',
          'Fill in the name, half length, max players, and formation.',
          'Tap "Create" to save the team.',
        ],
      },
      {
        title: 'Open a team to edit it',
        steps: [
          'Tap the team\'s card.',
          'Its page opens with formation, roster, sharing, and calendar sections.',
          'There is no inline expand on this list -- all editing happens on the team\'s own page.',
        ],
      },
      {
        title: 'Switch between active and archived teams',
        steps: [
          'Use the Active/Archived toggle near the top of the list.',
        ],
      },
      {
        title: 'Restore or permanently delete an archived team',
        steps: [
          'Switch to the Archived Teams view.',
          'Use the action row shown directly on the archived team\'s card.',
        ],
      },
    ],
    tips: [
      { text: 'Half length and max players affect the rotation planner\'s calculations.' },
    ],
    relatedScreens: ['manage-team-page', 'manage-formations-library'],
  },

  // @help-content: manage-team-page
  'manage-team-page': {
    screenTitle: 'Team Page',
    overview: 'Manage everything about one team from a single page: its formation, roster, co-coach sharing, and calendar sync.',
    tasks: [
      {
        title: 'Change or edit a team\'s formation',
        steps: [
          'Use the "Change formation" dropdown in the Formation section to switch to a different formation.',
          'Or tap "Edit layout" to rearrange this formation\'s positions.',
        ],
      },
      {
        title: 'Add or remove a player from this team\'s roster',
        steps: [
          'Use "+ Add Player to Roster" to add an existing player.',
          'Use the remove action on a roster row to take a player off this team.',
        ],
      },
      {
        title: 'Invite a co-coach, or turn on calendar sync',
        steps: [
          'Use the Sharing card directly on this page -- there is no separate tab to switch to first.',
          'Use the Calendar Feed Settings card to link an .ics calendar feed.',
        ],
      },
      {
        title: 'Edit team details',
        steps: [
          'Use the "Edit team details" section to change the name, max players, or half length.',
          'Archive, Restore, Assign Owner, and Delete Permanently live in the "⋯" menu at the top of the page instead.',
        ],
      },
    ],
    tips: [
      { text: 'An archived team\'s page is read-only except for the "⋯" menu\'s lifecycle actions.' },
    ],
    relatedScreens: ['manage-team-list', 'manage-formations-library'],
  },

  // @help-content: manage-players-new
  'manage-players-new': {
    screenTitle: 'All Players',
    overview: 'Manage every player you coach, across all your teams, from one list -- create new players, edit their details, and see which team each is rostered to.',
    tasks: [
      {
        title: 'Add a new player',
        steps: [
          'Tap "+ Add Player".',
          'Enter the player\'s first and last name, and optionally a birth year.',
          'Tap "Add" to save the player.',
        ],
      },
      {
        title: 'Edit a player\'s name or birth year',
        steps: [
          'Tap the edit icon on the player\'s row.',
          'Update the fields and save.',
        ],
      },
      {
        title: 'See which team a player is assigned to',
        steps: [
          'Each player\'s card shows the team(s) and jersey number they\'re rostered under.',
          '"Not assigned to any team" means they aren\'t on any roster yet -- add them from that team\'s page.',
        ],
      },
      {
        title: 'Delete a player',
        steps: [
          'Tap the delete action on the player\'s row.',
          'An impact warning appears if they\'re on a roster or have game history.',
        ],
      },
    ],
    tips: [
      { text: 'Player creation and roster assignment are two separate steps -- create here, then add to a team\'s roster from its page.' },
    ],
    relatedScreens: ['manage-team-page'],
  },

  // @help-content: manage-formations-library
  'manage-formations-library': {
    screenTitle: 'Formations Library',
    overview: 'See every formation you\'ve created, which teams use each one, and create, edit, or delete formations independent of any one team.',
    tasks: [
      {
        title: 'Create a formation from scratch',
        steps: [
          'Tap "+ Create Formation".',
          'This formation is not tied to any team until you assign it from a team\'s page.',
        ],
      },
      {
        title: 'See which teams use a formation',
        steps: [
          'Each formation\'s card shows a "Used by" line listing the teams using it.',
          'Editing a formation used by more than one team changes the layout for all of them.',
        ],
      },
      {
        title: 'Edit a formation\'s layout or details',
        steps: [
          'Tap "Edit layout" to rearrange positions, or the edit icon to rename or resize.',
        ],
      },
      {
        title: 'Delete an unused formation',
        steps: [
          'Deleting is only possible when no team currently uses the formation.',
          'Remove or reassign it from any using teams first.',
        ],
      },
    ],
    tips: [
      { text: 'A formation shared across teams edits once for all of them -- check "Used by" before changing a shared layout.' },
    ],
    relatedScreens: ['manage-team-page', 'manage-team-list'],
  },

  // @help-content: manage-sharing
  'manage-sharing': {
    screenTitle: 'Management - Sharing & Permissions',
    overview: 'Invite other coaches to view or co-manage your team. Manage pending invitations you have sent and accept ones sent to you.',
    tasks: [
      {
        title: 'Invite a coach to your team',
        steps: [
          'Tap "Invite Coach".',
          'Enter the coach\'s email address.',
          'Select which team to share.',
          'Tap "Send Invitation".',
        ],
      },
      {
        title: 'Check pending invitations you have sent',
        steps: [
          'Scroll down to the "Sent Invitations" list.',
          'Each entry shows the recipient email and status (Pending or Accepted).',
        ],
      },
      {
        title: 'Accept an invitation sent to you',
        steps: [
          'Go to your Profile (tap the Profile tab in the bottom nav).',
          'Pending invitations appear at the top of the Profile screen.',
          'Tap "Accept" or "Decline" next to the invitation.',
        ],
      },
    ],
    tips: [
      { text: 'Invited coaches can view game data but cannot delete the team or send invitations.' },
      { text: 'Invitations expire after 7 days if not accepted.' },
    ],
    relatedScreens: ['manage-teams', 'profile'],
  },

  // @help-content: manage-app
  'manage-app': {
    screenTitle: 'Management - App Settings',
    overview: 'Configure app-wide preferences, view the current app version, and access developer tools. Settings here apply to all teams.',
    tasks: [
      {
        title: 'View the app version',
        steps: [
          'The current app version is shown at the bottom of this section.',
        ],
      },
      {
        title: 'Report a bug or give feedback',
        steps: [
          'Tap the ? button in the bottom-right corner of any screen.',
          'Tap "Report a Bug" in the menu.',
          'Describe the issue and tap "Submit Report".',
        ],
      },
    ],
    tips: [
      { text: 'App settings here affect all your teams, not just one.' },
    ],
    relatedScreens: ['profile'],
  },

  // @help-content: profile
  'profile': {
    screenTitle: 'Profile',
    overview: 'Manage your account details, change your password, accept team invitations from other coaches, and sign out.',
    tasks: [
      {
        title: 'Change your password',
        steps: [
          'Enter your current password in the "Current Password" field.',
          'Enter your new password in "New Password".',
          'Confirm the new password in "Confirm Password".',
          'Tap "Change Password".',
        ],
      },
      {
        title: 'Accept a pending team invitation',
        steps: [
          'Pending invitations appear at the top of this screen.',
          'Tap "Accept" to join the team, or "Decline" to reject the invitation.',
        ],
      },
      {
        title: 'Sign out',
        steps: [
          'Scroll to the bottom of the Profile screen.',
          'Tap "Sign Out".',
        ],
      },
      {
        title: 'Delete your account',
        steps: [
          'Scroll to the bottom of the Profile screen.',
          'Tap "Delete Account".',
          'Read the warning carefully - this action is permanent.',
          'Confirm deletion.',
        ],
      },
    ],
    tips: [
      { text: 'Pending team invitations from other coaches appear here, not in Manage.' },
      { text: 'Deleting your account is permanent and removes all your data.' },
    ],
    relatedScreens: ['manage-sharing'],
  },

  // @help-content: formation-visual-editor
  'formation-visual-editor': {
    screenTitle: 'Customize Formation Layout',
    overview: "Drag position nodes to reposition them on the pitch. On mobile, select a node then use the arrow buttons to nudge it. Tap Save when you're happy with the layout.",
    tasks: [
      {
        title: 'Move a position node',
        steps: [
          'On desktop: click and drag the position node to the new location.',
          'On mobile: tap a node to select it, then tap the arrow buttons below the pitch.',
          'Use the keyboard arrow keys when a node is focused for fine-grained control.',
        ],
      },
      {
        title: 'Save or discard your layout',
        steps: [
          'Tap Save to write the layout to the database.',
          'Tap Reset to revert to the last saved layout without closing the editor.',
          'Tap Cancel to exit without saving (you will be asked to confirm if you have unsaved changes).',
        ],
      },
    ],
    tips: [
      { text: 'Forward positions should be near the top; the goalkeeper near the bottom.' },
      { text: "If another coach saves while you have the editor open, a conflict warning will appear and Save will be blocked until you reload." },
    ],
    relatedScreens: ['manage-formations'],
  },
};