import PropTypes from 'prop-types';
import PanelSection from '../data/PanelSection.jsx';
import { formatInstantUk } from '../../utils/conversions.js';
import { formatLastActive, roleLabel } from '../../utils/userAdmin.js';
import { busyClasses, textButtonClass } from './userFormClasses.js';
import focusHandoff from '../../utils/focusHandoff.js';
import { landOnPanelTitle } from './panelTitle.js';

/** A label and its value on one line. */
function Fact({ term, children, testId }) {
  return (
    <div className="flex gap-4 py-0.5 text-sm">
      <dt className="w-28 shrink-0 text-ink-3">{term}</dt>
      <dd className="min-w-0 break-words text-ink" data-testid={testId}>{children}</dd>
    </div>
  );
}

Fact.propTypes = { term: PropTypes.string.isRequired, children: PropTypes.node, testId: PropTypes.string };

/** The reader panel's Account section: address, role, last visit and, off the phone page, Edit. */
export function AccountSection({ user, hideEdit, onEdit }) {
  return (
    <PanelSection
      label="Account"
      action={hideEdit ? null : (
        <button type="button" className={textButtonClass} onClick={onEdit} data-testid={`edit-user-${user.id}`}>
          Edit
        </button>
      )}
    >
      <dl>
        <Fact term="Email">{user.email || '—'}</Fact>
        <Fact term="Role">{roleLabel(user.role)}</Fact>
        <Fact term="Last active">{formatLastActive(user.lastActiveAt)}</Fact>
      </dl>
    </PanelSection>
  );
}

AccountSection.propTypes = { user: PropTypes.object.isRequired, hideEdit: PropTypes.bool.isRequired, onEdit: PropTypes.func.isRequired };

/** The reader panel's Preferences and legal section: postcode, marketing consent with its Opt out, and terms. */
export function PreferencesSection({ user, onOptOut, optingOut }) {
  const termsDate = formatInstantUk(user.termsAcceptedAt, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <PanelSection label="Preferences and legal">
      <dl>
        <Fact term="Home postcode" testId={`home-postcode-${user.id}`}>
          {user.homePostcode || <span className="text-ink-3">Not set</span>}
        </Fact>
        <Fact term="Marketing">
          <span data-testid={`marketing-emails-${user.id}`}>{user.marketingEmailOptIn ? 'Yes' : 'No'}</span>
          {user.marketingEmailOptIn && (
            <button
              type="button"
              // The button goes once they are opted out.
              ref={focusHandoff(landOnPanelTitle)}
              className={`${textButtonClass} ml-3 max-[639px]:min-h-11 ${busyClasses}`}
              onClick={onOptOut}
              aria-disabled={optingOut || undefined}
              data-testid={`marketing-opt-out-${user.id}`}
            >
              {optingOut ? 'Opting out…' : 'Opt out'}
            </button>
          )}
        </Fact>
        <Fact term="Terms" testId={`terms-accepted-${user.id}`}>
          {termsDate
            ? `Accepted ${termsDate}${user.termsVersion ? ` · ${user.termsVersion}` : ''}`
            : <span className="text-ink-3">Not accepted</span>}
        </Fact>
      </dl>
    </PanelSection>
  );
}

PreferencesSection.propTypes = {
  user: PropTypes.object.isRequired, onOptOut: PropTypes.func.isRequired, optingOut: PropTypes.bool.isRequired,
};
