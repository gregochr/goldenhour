import PropTypes from 'prop-types';

/** A postcode lookup's answer, typed or located. */
export const lookupShape = PropTypes.shape({
  postcode: PropTypes.string.isRequired,
  placeName: PropTypes.string,
  latitude: PropTypes.number.isRequired,
  longitude: PropTypes.number.isRequired,
});
