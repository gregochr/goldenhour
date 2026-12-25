### Changed — the API client and the sign-up call are smaller

No behaviour change. `axiosClient`'s 401 handling now has the single-flight refresh, the text error body parsing and the
password-change check as named functions, and `authApi.register` takes one object instead of six arguments. Two rows
leave the ESLint suppressions list.
