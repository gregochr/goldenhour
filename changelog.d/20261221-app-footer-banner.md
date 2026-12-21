### Refactor — App's footer and backend-down banner become their own components

The page footer and the backend-down banner moved out of `App.jsx` into `components/app/AppFooter.jsx` and `components/app/BackendDownBanner.jsx`, with no visible change; `App.jsx` sheds 31 counted lines (579 to 548), and the footer's `hidden` while Operations is open is now tested.
