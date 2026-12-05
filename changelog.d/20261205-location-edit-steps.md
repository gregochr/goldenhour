### Refactor — locationEdit.js's long functions become named steps

The admin location editor's form builder, height and tide-point rules and the edit and add save planners in `utils/locationEdit.js` now delegate to small named pure helpers in the same file. Every exported function, payload, validation message and error order is unchanged, and no screen looks or behaves differently. The lint suppression baseline falls (408 to 403 on main as of this change).
