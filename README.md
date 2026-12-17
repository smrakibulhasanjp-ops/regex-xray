<p align="center">
  <img src="./assets/banner.svg" alt="Regex X-Ray — Visual Regex Debugger, Railroad Diagrammer & ReDoS Auditor" width="100%" />
</p>

<h1 align="center">regex-xray</h1>

<p align="center">
  <strong>Interactive visual regular expression debugger, SVG railroad diagrammer, plain-English AST explainer &amp; ReDoS security auditor — 100% client-side, zero dependencies.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/dependencies-0-2dd4bf?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/ReDoS-static%20AST%20audit-fbbf24?style=flat-square" alt="ReDoS Auditor" />
  <img src="https://img.shields.io/badge/export-SVG%20%7C%20JS%20%7C%20Py%20%7C%20Go%20%7C%20Rust-38bdf8?style=flat-square" alt="Multi-Language Export" />
  <img src="https://img.shields.io/badge/license-MIT-94a3b8?style=flat-square" alt="MIT License" />
</p>

---

Regular expressions are famously write-only — and one misplaced nested quantifier can take down a production Node.js server via **ReDoS** (Regular Expression Denial of Service). **regex-xray** parses your pattern with a bespoke recursive-descent AST parser directly in the browser to visualize, explain, audit, test, and export it with zero external CDNs or telemetry.

## Features

- **Live SVG Railroad Flow Diagrams** ([`railroad.js`](./railroad.js)) — Turns your parsed AST into a crisp, zoomable vector schematic with start/end terminals, curved bypass tracks for `?`/`*`, loopback arrows for `+`/`*`/`{n,m}`, parallel branches for `|`, and color-coded dashed group containers. Export any diagram as a standalone `.svg` with one click.
- **Plain-English AST Explainer** ([`regex-parser.js`](./regex-parser.js)) — Indented, color-coded token-by-token explanation that adapts to active flags (`m`, `s`, `i`, `g`, `u`).
- **Static ReDoS Security Auditor** — Inspects the AST before running untrusted input, flagging catastrophic backtracking traps with exact vulnerable snippets and remediation guidance.
- **Live Match, Capture Group & Replace Tester** — Alternating high-contrast match tints, hover tooltips showing match spans and named/numbered capture groups (`$1`, `$<name>`), structured match table, and real-time **Replace Mode**.
- **4-Language Code Export** — One-click idiomatic snippets for **JavaScript**, **Python** (auto-converting `(?<name>...)` to `(?P<name>...)`), **Go** (linear RE2), and **Rust** (`regex` crate).
- **10 Built-in Production Recipes** — Semantic Version (preloaded), Email, URL, ISO-8601 Date, IPv4, UUID v4, Hex Color, Markdown Link, JWT Token, and Strong Password.

---

## ReDoS Protection & Static AST Auditing

Unlike naive timeout-based fuzzers that hang your tab, **regex-xray** performs **static structural AST analysis** across character-set bitmasks to identify:

| Risk Level | Pattern Class | Example | Complexity |
| :--- | :--- | :--- | :--- |
| **HIGH RISK** | Nested repeating quantifiers | `(a+)+`, `(\w+)*`, `(a{1,5})+` | Exponential $O(2^n)$ |
| **HIGH RISK** | Overlapping alternation inside a quantifier | `(a\|aa)+`, `(\w\|\d)+`, `(foo\|foobar)*` | Exponential $O(2^n)$ |
| **HIGH RISK** | Empty-matching branch inside unbounded loop | `(a\|)+` | Exponential / Infinite |
| **CAUTION** | Adjacent overlapping unbounded quantifiers | `.*.*`, `\w+\w+`, `\s+\s+` | Polynomial $O(n^2)$ |
| **CAUTION** | Multiple unbounded dot wildcards | `.*foo.*bar` | Polynomial $O(n^2)$ |

> **Tip:** Open the **ReDoS Audit** tab and click **Test Vulnerable Pattern `(a+)+$`** to watch the static auditor detect an exponential trap live without freezing your browser.

---

## Supported Regular Expression Constructs

- **Literals & Escapes:** Plain strings, escaped metacharacters (`\.`, `\\`, `\/`), shorthands (`\d`, `\D`, `\w`, `\W`, `\s`, `\S`), control escapes (`\n`, `\r`, `\t`, `\f`, `\v`, `\0`), hex (`\xHH`), and Unicode (`\uHHHH`, `\u{HHHH}`).
- **Character Classes:** Ranges and sets (`[a-z0-9_-]`) and negated classes (`[^...]`).
- **Anchors & Boundaries:** Start/end (`^`, `$`), word/non-word boundaries (`\b`, `\B`), wildcard dot (`.`).
- **Groups & Lookarounds:** Capturing `(...)`, named capturing `(?<name>...)`, non-capturing `(?:...)`, positive/negative lookaheads (`(?=...)`, `(?!...)`), positive/negative lookbehinds (`(?<=...)`, `(?<!...)`).
- **Quantifiers:** Greedy & lazy `*`, `+`, `?`, `{n}`, `{n,}`, `{n,m}` (`*?`, `+?`, `??`, `{n,m}?`).
- **Alternation & Backreferences:** Parallel branches (`a|b|c`), numbered (`\1`–`\99`), and named (`\k<name>`) backreferences.
- **Flags:** `g` (global), `i` (ignore case), `m` (multiline), `s` (dotAll), `u` (unicode).

---

## Run Locally or Deploy to GitHub Pages

Zero build step required — open `index.html` directly in your browser, or run a local static server:

```bash
npx serve .
# or
python3 -m http.server 8080
```

### Deploy on GitHub Pages in 30 Seconds

1. Push this repository to GitHub.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch** → `main` → `/ (root)` → **Save**.
4. The included `.nojekyll` file ensures instant, dependency-free hosting.

---

## License

MIT © 2026 Regex X-Ray Contributors. See [LICENSE](./LICENSE).
