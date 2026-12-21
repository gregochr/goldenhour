### Refactor — App's map handoffs and banner doors move into hooks

The Map handoffs (the shared nonce, the map, sheet and Find channels with the rewind seed, and the three door handlers) now live in `useMapHandoffs`, and the aurora banner's two doors with the Operations route live in `useBannerDoors`, with no visible change. `App.jsx` sheds 51 counted lines (426 to 375); the suppression sum is unchanged (324 to 324 on main as of this change).
