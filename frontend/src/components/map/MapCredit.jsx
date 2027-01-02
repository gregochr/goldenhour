import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import { creditHtml } from '../../utils/mapCredit.js';

/**
 * The Met Office credit in the map's credit bar (weather-warnings-plan.md section 18.3): while a warning chip, a region
 * label's warning line or the lens strip is on the map, Leaflet's attribution begins with the served line. Done through
 * the control's own prefix, which survives Leaflet's redraws of the control (a basemap swap rewrites its HTML), and
 * the previous prefix is put back after. The control's height is reported, so the sheets and the chrome can stand on it.
 *
 * <p>Guarded with optional chaining like {@code ZoomControlPositioner}: a test harness's {@code useMap()} stub may have
 * no {@code attributionControl}.
 *
 * @param {object} props
 * @param {?{line: string, url: ?string}} [props.credit] what to print, or null for none
 * @param {function(number): void} [props.onHeight] told the control's height, and 0 when the credit goes
 */
export default function MapCredit({ credit = null, onHeight = undefined }) {
  const map = useMap();
  const html = credit ? creditHtml(credit) : null;
  useEffect(() => {
    const control = html ? map?.attributionControl : null;
    if (!control?.setPrefix) return undefined;
    const before = control.options?.prefix;
    control.setPrefix(html);
    const box = control.getContainer?.();
    const report = () => {
      if (box?.offsetHeight > 0) onHeight?.(box.offsetHeight);
    };
    report();
    const observer = box && typeof ResizeObserver === 'function' ? new ResizeObserver(report) : null;
    observer?.observe(box);
    return () => {
      observer?.disconnect();
      control.setPrefix(before);
      onHeight?.(0);
    };
  }, [map, html, onHeight]);
  return null;
}

MapCredit.propTypes = {
  credit: PropTypes.shape({ line: PropTypes.string.isRequired, url: PropTypes.string }),
  onHeight: PropTypes.func,
};
