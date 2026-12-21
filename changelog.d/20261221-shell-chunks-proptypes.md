### Refactor — WindowFirstShell's lazy chunks and propTypes move to their own modules

`WindowFirstShell`'s `lazy()` declarations and warmers now live in `components/shell/shellChunks.js`, and its `propTypes` in `components/WindowFirstShell.propTypes.js`; nothing visible changes. The file sheds 58 counted lines.
