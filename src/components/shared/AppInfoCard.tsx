interface AppInfoCardProps {
  /** Present (non-null) when a demo team is active for this coach -- renders the "Remove Demo Data" card. */
  demoTeamId: string | null;
  onRemoveDemoData: () => void;
}

/**
 * App Information card -- version, build date, GitHub link, and (when a
 * demo team is active) the "Remove Demo Data" card. Pulled out of
 * `Management.tsx`'s `activeSection === 'app'` block (Step A, m5) so both
 * `Management.tsx` ('classic', unchanged tab) and `UserProfile.tsx`
 * ('new'-only App Info section, Step C) mount the exact same markup.
 */
export function AppInfoCard({ demoTeamId, onRemoveDemoData }: AppInfoCardProps) {
  return (
    <div className="app-info-section">
      <div className="app-info-card">
        <h3>App Information</h3>
        <div className="app-info-item">
          <span className="info-label">Version:</span>
          <span className="info-value">{import.meta.env.VITE_APP_VERSION || '1.0.0'}</span>
        </div>
        <div className="app-info-item">
          <span className="info-label">Build Date:</span>
          <span className="info-value">
            {import.meta.env.VITE_BUILD_TIMESTAMP
              ? new Date(import.meta.env.VITE_BUILD_TIMESTAMP).toLocaleString()
              : 'Unknown'}
          </span>
        </div>
        <div className="app-info-item">
          <span className="info-label">Source Code:</span>
          <span className="info-value">
            <a
              href="https://github.com/amcolosk/soccer-app-game-management"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--primary-green)', textDecoration: 'underline' }}
            >
              GitHub Repository
            </a>
          </span>
        </div>
      </div>

      {demoTeamId && (
        <div className="app-info-card" style={{ marginTop: '16px' }}>
          <h3>Demo Data</h3>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            You have a demo team active. This is sample data for exploring the app.
          </p>
          <button onClick={onRemoveDemoData} className="btn-delete" style={{ width: 'auto' }}>
            Remove Demo Data
          </button>
        </div>
      )}
    </div>
  );
}
