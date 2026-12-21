import React from 'react';
import PropTypes from 'prop-types';

/**
 * The page footer: the two social links, under the shell. A plain `<footer>` root, so the app root's DOM is
 * unchanged by the extraction (shell-app-split-plan.md A2).
 *
 * @param {object} props the component props
 * @param {boolean} props.inert whether the map view is open over the page (the view covers it, so it is inert)
 * @param {boolean} props.hidden whether Operations is open (it is its own view, so the page footer is hidden)
 * @returns {React.ReactElement} the footer
 */
export default function AppFooter({ inert, hidden }) {
  return (
    <footer className="border-t border-line px-4 py-4 mt-8" inert={inert} hidden={hidden}>
      <div className="max-w-4xl mx-auto text-center text-xs text-ink-3">
        <div className="flex justify-center gap-4">
          <a
            href="https://www.instagram.com/photocastuk"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram"
            className="text-ink-3 hover:text-on transition-colors"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>
          </a>
          <a
            href="https://www.facebook.com/photocast"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Facebook"
            className="text-ink-3 hover:text-on transition-colors"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>
          </a>
        </div>
      </div>
    </footer>
  );
}

AppFooter.propTypes = {
  inert: PropTypes.bool.isRequired,
  hidden: PropTypes.bool.isRequired,
};
