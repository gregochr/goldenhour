// Self-hosted web font. Figtree is the one typeface for the whole app: headings, labels, data and
// the wordmark. Bundled and served same-origin (hashed, immutable-cached), never from a third-party
// stylesheet. Latin subset only; the @font-face family name ('Figtree') matches the --font-sans
// token in index.css @theme. Weights: 400 body, 500 and 600 labels and buttons, 700 emphasis,
// 800 headings and the wordmark. There is no monospace and no serif face: numbers use
// `tabular-nums`, labels are sentence-case sans.
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-700.css';
import '@fontsource/figtree/latin-800.css';
