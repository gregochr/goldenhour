import PropTypes from 'prop-types';

const ROLE_LABELS = {
  ADMIN: { text: 'Admin', cls: 'bg-danger/15 border-danger/50 text-danger-2' },
  PRO_USER: { text: 'Pro', cls: 'bg-caution/15 border-caution/50 text-caution' },
  LITE_USER: { text: 'Lite', cls: 'bg-tide/15 border-tide/50 text-tide-light' },
};

/** The reader's username, role badge and email address, as served in their settings. */
export default function ProfileSection({ settings }) {
  const roleBadge = settings.role ? ROLE_LABELS[settings.role] : null;
  return (
    <section>
      <h3 className="text-xs font-semibold text-ink-3 mb-2">Profile</h3>
      <div className="flex flex-col gap-1 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-ink">{settings.username}</span>
          {roleBadge && (
            <span className={`text-xs px-2 py-0.5 rounded-full border ${roleBadge.cls}`} data-testid="settings-role-badge">
              {roleBadge.text}
            </span>
          )}
        </div>
        {settings.email && <span className="text-ink-2">{settings.email}</span>}
      </div>
    </section>
  );
}

ProfileSection.propTypes = {
  settings: PropTypes.shape({
    username: PropTypes.string,
    role: PropTypes.string,
    email: PropTypes.string,
  }).isRequired,
};
