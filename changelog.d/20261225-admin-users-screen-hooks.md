### Changed — the admin Users screen is in smaller pieces

The list, the open panel and Edit account's save now live in `useUsersList`, `useUserPanel` and `useAccountEdit`; the
temporary-password window and the phone's Edit button are their own components; Add user and Edit account share one
email check. No change in what the screen shows or sends. New tests pin each write, its order, and what becomes of a
password.
