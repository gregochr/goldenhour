### Engineering — MapView: camera controllers and state move to components/map/camera and useMapCamera

The map's three camera controllers (`HeatBoundsController`, `FlyToController`, `FitBoundsController`) and their geometry helpers now live in `components/map/camera/`, and the fly and fit targets, heat-fit nonce, jump-fit sequence, in-flight flag and own-move stamp move into `hooks/useMapCamera.js`. Each new file has its own test suite. No behaviour change.
