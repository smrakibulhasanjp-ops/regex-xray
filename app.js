/**
 * Regex X-Ray — Workbench Controller
 * Live matching, hover capture inspection, SVG railroad diagramming,
 * Plain-English AST explainer, ReDoS auditor, Replace Mode & 4-language Code Export.
 */

(function () {
  'use strict';

  const ParserAPI = window.RegexXRayParser;
  const RailroadAPI = window.RegexXRayRailroad;
  const THEME_KEY = 'regex_xray_theme_v1';

  // 10 Built-in Curated Production Recipes (Preloads Semantic Version on open)
  const RECIPES = [
    {
      id: 'semver',
      name: 'Semantic Version',
      pattern: '^(?<major>0|[1-9]\\d*)\\.(?<minor>0|[1-9]\\d*)\\.(?<patch>0|[1-9]\\d*)(?:-(?<prerelease>[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+(?<build>[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$',
      flags: 'gm',
      replace: 'v$<major>.$<minor>.$<patch>',
      sample: `1.0.0\n2.14.3-beta.2+build.409\n0.9.1-rc.1\n10.2.0+exp.sha.5114f85\n01.2.3 (invalid leading zero)\nv1.2 (missing patch)`,
    },
    {
      id: 'email',
      name: 'Email Address',
      pattern: '(?<user>[a-zA-Z0-9._%+-]+)@(?<domain>[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})',
      flags: 'g',
      replace: '$<user> [at] $<domain>',
      sample: `Reach out to ada.lovelace@analytical-engine.org or dev+alerts@cloud.io.\nInvalid examples: user@, @domain.com, plain-text.`,
    },
    {
      id: 'url',
      name: 'URL (HTTP/S)',
      pattern: '(?<protocol>https?)://(?<host>[\\w.-]+)(?::(?<port>\\d+))?(?<path>/[^\\s?#]*)?(?:\\?(?<query>[^\\s#]*))?',
      flags: 'g',
      replace: '$<host>$<path>',
      sample: `Docs: https://developer.mozilla.org/en-US/docs/Web/JavaScript?ref=xray\nLocal: http://localhost:8080/api/v2/health\nNot a URL: ftp://legacy.internal`,
    },
    {
      id: 'iso-date',
      name: 'ISO-8601 Date',
      pattern: '(?<year>\\d{4})-(?<month>0[1-9]|1[0-2])-(?<day>0[1-9]|[12]\\d|3[01])(?:T(?<time>\\d{2}:\\d{2}:\\d{2})(?<tz>Z|[+-]\\d{2}:\\d{2})?)?',
      flags: 'g',
      replace: '$<day>/$<month>/$<year>',
      sample: `Deploy: 2026-12-17T14:30:00Z\nScheduled: 2026-07-04T09:15:00-05:00\nDate only: 2026-03-21\nInvalid: 2026-13-45`,
    },
    {
      id: 'ipv4',
      name: 'IPv4 Address',
      pattern: '\\b(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)){3}\\b',
      flags: 'g',
      replace: '[REDACTED_IP]',
      sample: `Gateway 192.168.1.1 routed packet from 10.0.42.255 to 8.8.8.8.\nRejected invalid octet: 999.12.0.1 and 256.1.1.1.`,
    },
    {
      id: 'uuid',
      name: 'UUID v4',
      pattern: '\\b[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\b',
      flags: 'gi',
      replace: 'uuid:$&',
      sample: `request_id=550e8400-e29b-41d4-a716-446655440000\ntrace_id=f47ac10b-58cc-4372-a567-0e02b2c3d479\nnot_v4=550e8400-e29b-11d4-a716-446655440000`,
    },
    {
      id: 'hex-color',
      name: 'Hex Color',
      pattern: '#(?<hex>[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\\b',
      flags: 'g',
      replace: '0x$<hex>',
      sample: `Palette: primary #2DD4BF, accent #FBBF24, surface #0F172A, short #fff.\nIgnored: #12345 and #GGGGGG.`,
    },
    {
      id: 'markdown-link',
      name: 'Markdown Link',
      pattern: '\\[(?<label>[^\\]]+)\\]\\((?<href>https?://[^)\\s]+)\\)',
      flags: 'g',
      replace: '<a href="$<href>">$<label></a>',
      sample: `Read the [Regex X-Ray Guide](https://example.com/regex-xray) or browse [MDN RegExp Docs](https://developer.mozilla.org).`,
    },
    {
      id: 'jwt',
      name: 'JWT Token',
      pattern: '(?<header>eyJ[A-Za-z0-9_-]+)\\.(?<payload>eyJ[A-Za-z0-9_-]+)\\.(?<signature>[A-Za-z0-9_-]+)',
      flags: 'g',
      replace: 'JWT(hdr=$<header>)',
      sample: `Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c`,
    },
    {
      id: 'strong-password',
      name: 'Strong Password',
      pattern: '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@$!%*?&])[A-Za-z\\d@$!%*?&]{10,}$',
      flags: 'gm',
      replace: '••••••••••',
      sample: `Tr0ub4dor&3!Pass\nweakpass123\nShort1!\nCorrectHorse99$`,
    },
  ];

  // State
  let activeRecipeId = 'semver';
  let activeFlags = new Set(['g', 'm']);
  let activeTab = 'matches';
  let activeCodeLang = 'js';
  let zoomLevel = 1.0;
  let lastMatches = [];
  let lastSvgString = '';

  const dom = {
    recipesBar: document.getElementById('recipesBar'),
    patternBar: document.getElementById('patternBar'),
    patternInput: document.getElementById('patternInput'),
    flagBtns: document.querySelectorAll('.flag-btn'),
    matchCountPill: document.getElementById('matchCountPill'),
    execTimePill: document.getElementById('execTimePill'),
    groupCountPill: document.getElementById('groupCountPill'),
    redosBadgeBtn: document.getElementById('redosBadgeBtn'),
    redosBadgeText: document.getElementById('redosBadgeText'),
    syntaxErrorBanner: document.getElementById('syntaxErrorBanner'),

    railroadViewport: document.getElementById('railroadViewport'),
    railroadStage: document.getElementById('railroadStage'),
    diagramMeta: document.getElementById('diagramMeta'),
    zoomInBtn: document.getElementById('zoomInBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    zoomResetBtn: document.getElementById('zoomResetBtn'),
    downloadSvgBtn: document.getElementById('downloadSvgBtn'),

    testStringInput: document.getElementById('testStringInput'),
    highlightSurface: document.getElementById('highlightSurface'),
    clearTestBtn: document.getElementById('clearTestBtn'),

    tabBtns: document.querySelectorAll('.tab-btn'),
    tabPanes: document.querySelectorAll('.tab-pane'),
    matchesContent: document.getElementById('matchesContent'),
    explainerContent: document.getElementById('explainerContent'),
    redosContent: document.getElementById('redosContent'),
    replaceInput: document.getElementById('replaceInput'),
    replaceOutput: document.getElementById('replaceOutput'),
    copyReplaceBtn: document.getElementById('copyReplaceBtn'),
    langBtns: document.querySelectorAll('.lang-btn'),
    codeOutput: document.getElementById('codeOutput'),
    copyCodeBtn: document.getElementById('copyCodeBtn'),

    copyPatternBtn: document.getElementById('copyPatternBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeLabel: document.getElementById('themeLabel'),
    matchTooltip: document.getElementById('matchTooltip'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove('visible'), 2200);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function getFlagsString() {
    return ['g', 'i', 'm', 's', 'u'].filter((f) => activeFlags.has(f)).join('');
  }

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    dom.themeLabel.textContent = resolved === 'light' ? 'Dark' : 'Light';
    try {
      localStorage.setItem(THEME_KEY, resolved);
    } catch (_) {}
    runAnalysis();
  }

  // ---- Render Recipes ----
  function renderRecipes() {
    dom.recipesBar.innerHTML = '';
    RECIPES.forEach((r) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recipe-chip' + (r.id === activeRecipeId ? ' active' : '');
      btn.textContent = r.name;
      btn.addEventListener('click', () => loadRecipe(r));
      dom.recipesBar.appendChild(btn);
    });
  }

  function loadRecipe(recipe) {
    activeRecipeId = recipe.id;
    dom.patternInput.value = recipe.pattern;
    dom.testStringInput.value = recipe.sample;
    dom.replaceInput.value = recipe.replace || '$&';
    activeFlags = new Set(recipe.flags.split(''));
    syncFlagButtons();
    renderRecipes();
    setZoom(1.0);
    runAnalysis();
  }

  function syncFlagButtons() {
    dom.flagBtns.forEach((btn) => {
      btn.classList.toggle('active', activeFlags.has(btn.dataset.flag));
    });
  }

  // ---- Core Evaluation Pipeline ----
  function runAnalysis() {
    const pattern = dom.patternInput.value;
    const flags = getFlagsString();
    const sample = dom.testStringInput.value;

    // 1. Parse AST with custom recursive-descent parser
    let ast = null;
    let parseErr = null;
    try {
      ast = ParserAPI.parseRegex(pattern);
    } catch (err) {
      parseErr = err;
    }

    // 2. Validate with JS RegExp engine
    let regex = null;
    let engineErr = null;
    try {
      regex = new RegExp(pattern, flags);
    } catch (err) {
      engineErr = err;
    }

    const activeError = engineErr || parseErr;
    if (activeError) {
      dom.patternBar.classList.add('has-error');
      dom.syntaxErrorBanner.hidden = false;
      const idxHint = typeof activeError.index === 'number' ? ` (at column ${activeError.index + 1})` : '';
      dom.syntaxErrorBanner.textContent = `Syntax Error${idxHint}: ${activeError.message}`;
    } else {
      dom.patternBar.classList.remove('has-error');
      dom.syntaxErrorBanner.hidden = true;
    }

    // 3. Railroad SVG Diagram + Explainer + ReDoS Audit (from AST)
    if (ast) {
      dom.groupCountPill.textContent = `${ast.groupCount} ${ast.groupCount === 1 ? 'group' : 'groups'}`;

      lastSvgString = RailroadAPI.renderRailroadSVG(ast, { theme: getTheme() });
      dom.railroadStage.innerHTML = lastSvgString;
      const svgEl = dom.railroadStage.querySelector('svg');
      if (svgEl) {
        const w = svgEl.getAttribute('width');
        const h = svgEl.getAttribute('height');
        dom.diagramMeta.textContent = `${w} × ${h}px vector schematic`;
      }

      const explanation = ParserAPI.explainAST(ast, flags);
      renderExplainer(explanation);

      const audit = ParserAPI.auditReDoS(ast);
      renderReDoS(audit);
    } else {
      dom.railroadStage.innerHTML = `<div class="empty-state">Fix the syntax error above to render the SVG railroad diagram.</div>`;
      dom.explainerContent.innerHTML = `<div class="empty-state">Waiting for a valid pattern to explain.</div>`;
      dom.redosContent.innerHTML = `<div class="empty-state">Waiting for a valid pattern to audit.</div>`;
    }

    // 4. Execute live matching & replace preview (with safety cap at 1000 matches)
    if (regex && pattern.length > 0) {
      const t0 = performance.now();
      const matches = collectMatches(regex, sample, flags.includes('g'));
      const elapsed = performance.now() - t0;

      lastMatches = matches;
      dom.matchCountPill.textContent = `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`;
      dom.execTimePill.textContent = `${elapsed.toFixed(2)} ms`;

      renderHighlightedSample(sample, matches);
      renderMatchesTable(matches);
      renderReplacePreview(regex, sample);
    } else {
      lastMatches = [];
      dom.matchCountPill.textContent = '0 matches';
      dom.execTimePill.textContent = '0.00 ms';
      dom.highlightSurface.textContent = sample;
      dom.matchesContent.innerHTML = `<div class="empty-state">${
        pattern.length === 0 ? 'Enter a regular expression to inspect matches.' : 'Fix syntax error to test matches.'
      }</div>`;
      dom.replaceOutput.textContent = sample;
    }

    // 5. Update Code Export tab
    renderCodeExport(pattern, flags);
  }

  function collectMatches(regex, text, isGlobal) {
    const out = [];
    const MAX_MATCHES = 800;

    if (!isGlobal) {
      const m = regex.exec(text);
      if (m) out.push(formatMatchRecord(m, 0));
      return out;
    }

    regex.lastIndex = 0;
    let m;
    let safety = 0;
    while ((m = regex.exec(text)) !== null && safety < MAX_MATCHES) {
      out.push(formatMatchRecord(m, out.length));
      if (m[0].length === 0) {
        regex.lastIndex += 1;
        if (regex.lastIndex > text.length) break;
      }
      safety++;
    }
    return out;
  }

  function formatMatchRecord(m, idx) {
    const groups = [];
    for (let i = 1; i < m.length; i++) {
      groups.push({ index: i, value: m[i] });
    }
    return {
      idx: idx + 1,
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
      groups,
      namedGroups: m.groups ? { ...m.groups } : null,
    };
  }

  // ---- Highlighted Sample Rendering ----
  function renderHighlightedSample(sample, matches) {
    if (!matches.length) {
      dom.highlightSurface.textContent = sample;
      return;
    }

    let html = '';
    let cursor = 0;
    matches.forEach((m, i) => {
      if (m.start < cursor) return;
      if (m.start > cursor) {
        html += escapeHtml(sample.slice(cursor, m.start));
      }
      const cls = i % 2 === 0 ? 'rx-match-a' : 'rx-match-b';
      if (m.text.length === 0) {
        html += `<span class="rx-empty-match" data-match-idx="${i}" title="Empty match at ${m.start}"></span>`;
      } else {
        html += `<mark class="rx-match ${cls}" data-match-idx="${i}">${escapeHtml(m.text)}</mark>`;
      }
      cursor = m.end;
    });
    if (cursor < sample.length) {
      html += escapeHtml(sample.slice(cursor));
    }
    dom.highlightSurface.innerHTML = html;
  }

  // ---- Matches & Capture Groups Table ----
  function renderMatchesTable(matches) {
    if (!matches.length) {
      dom.matchesContent.innerHTML = `<div class="empty-state">No matches found in the test string.</div>`;
      return;
    }

    const rows = matches
      .map((m) => {
        const groupChips = [];
        if (m.namedGroups && Object.keys(m.namedGroups).length > 0) {
          Object.entries(m.namedGroups).forEach(([k, v]) => {
            groupChips.push(
              `<span class="group-chip"><strong>&lt;${escapeHtml(k)}&gt;</strong>${
                v === undefined ? '<em>undefined</em>' : escapeHtml(v)
              }</span>`
            );
          });
        } else if (m.groups.length > 0) {
          m.groups.forEach((g) => {
            groupChips.push(
              `<span class="group-chip"><strong>$${g.index}</strong>${
                g.value === undefined ? '<em>undefined</em>' : escapeHtml(g.value)
              }</span>`
            );
          });
        }

        return `<tr>
          <td><span class="match-idx-badge">#${m.idx}</span></td>
          <td class="mono-cell">${m.start}–${m.end}</td>
          <td><code class="match-val-code">${escapeHtml(m.text === '' ? '(empty)' : m.text)}</code></td>
          <td>${groupChips.length ? `<div class="group-chip-list">${groupChips.join('')}</div>` : '<span style="color:var(--text-muted)">—</span>'}</td>
        </tr>`;
      })
      .join('');

    dom.matchesContent.innerHTML = `
      <table class="matches-table">
        <thead>
          <tr>
            <th>#</th>
            <th>SPAN</th>
            <th>MATCH</th>
            <th>CAPTURE GROUPS</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // ---- Plain-English AST Explainer ----
  function renderExplainer(entries) {
    if (!entries.length) {
      dom.explainerContent.innerHTML = `<div class="empty-state">Empty regular expression.</div>`;
      return;
    }

    const html = entries
      .map((item) => {
        const indent = Math.min(item.depth, 6) * 16;
        return `<div class="explain-item cat-${item.category}" style="margin-left:${indent}px">
          <span class="explain-token" title="${escapeHtml(item.raw)}">${escapeHtml(item.raw)}</span>
          <div class="explain-body">
            <div class="explain-title">${escapeHtml(item.title)}</div>
            ${item.detail ? `<div class="explain-detail">${escapeHtml(item.detail)}</div>` : ''}
          </div>
        </div>`;
      })
      .join('');

    dom.explainerContent.innerHTML = `<div class="explain-list">${html}</div>`;
  }

  // ---- ReDoS Security Auditor ----
  function renderReDoS(audit) {
    dom.redosBadgeBtn.className = `redos-pill ${audit.level}`;
    dom.redosBadgeText.textContent = `${audit.label} · ${audit.complexity}`;

    const findingsHtml = audit.findings.length
      ? audit.findings
          .map(
            (f) => `<div class="redos-finding ${f.severity}">
            <h4>${escapeHtml(f.title)}</h4>
            <span class="redos-snippet">${escapeHtml(f.snippet)}</span>
            <p>${escapeHtml(f.reason)}</p>
            <p class="redos-fix">Fix: ${escapeHtml(f.remediation)}</p>
          </div>`
          )
          .join('')
      : `<div class="empty-state" style="padding:14px 8px">No catastrophic backtracking patterns detected in the parsed AST.</div>`;

    dom.redosContent.innerHTML = `
      <div class="redos-summary-card ${audit.level}">
        <div class="redos-summary-head">
          <span class="redos-summary-title">${escapeHtml(audit.label)}</span>
          <span class="redos-summary-title">${escapeHtml(audit.complexity)}</span>
        </div>
        <div style="font-size:0.82rem">${escapeHtml(audit.summary)}</div>
      </div>
      ${findingsHtml}
      <div class="redos-demo-bar">
        <span class="sub-hint">Want to see the static AST auditor catch an exponential trap?</span>
        <button type="button" class="tool-btn sm" id="demoRedosBtn">Test Vulnerable Pattern (a+)+$</button>
      </div>
    `;

    const demoBtn = document.getElementById('demoRedosBtn');
    if (demoBtn) {
      demoBtn.addEventListener('click', () => {
        activeRecipeId = null;
        renderRecipes();
        dom.patternInput.value = '^([a-z]+)+$';
        dom.testStringInput.value = 'validword\nalso_safe_short_input';
        runAnalysis();
        showToast('Loaded classic nested-quantifier ReDoS example');
      });
    }
  }

  // ---- Live Replace Mode ----
  function renderReplacePreview(regex, sample) {
    const replacement = dom.replaceInput.value;
    try {
      dom.replaceOutput.textContent = sample.replace(regex, replacement);
    } catch (err) {
      dom.replaceOutput.textContent = `Replace error: ${err.message}`;
    }
  }

  // ---- Multi-Language Code Export ----
  function renderCodeExport(pattern, flags) {
    const escapedJs = pattern.replace(/\\/g, '\\').replace(/\//g, '\\/');
    const escapedStr = pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const pyFlags = [];
    if (flags.includes('i')) pyFlags.push('re.IGNORECASE');
    if (flags.includes('m')) pyFlags.push('re.MULTILINE');
    if (flags.includes('s')) pyFlags.push('re.DOTALL');
    const pyFlagArg = pyFlags.length ? `, ${pyFlags.join(' | ')}` : '';
    // Python named groups use (?P<name>...)
    const pyPattern = pattern.replace(/\(\?<([A-Za-z_]\w*)>/g, '(?P<$1>');
    const goFlags = (flags.includes('i') ? 'i' : '') + (flags.includes('m') ? 'm' : '') + (flags.includes('s') ? 's' : '');
    const goPrefix = goFlags ? `(?${goFlags})` : '';
    const goPattern = pattern.replace(/\(\?<([A-Za-z_]\w*)>/g, '(?P<$1>').replace(/`/g, '` + "`" + `');
    const rustPrefix = goPrefix;
    const rustPattern = pattern.replace(/#/g, '\\#');

    const snippets = {
      js: `// JavaScript (ES2018+)
const regex = /${escapedJs}/${flags};
const input = \`...\`;

for (const match of input.matchAll(regex)) {
  console.log('Match:', match[0], 'Index:', match.index);
  if (match.groups) console.log('Groups:', match.groups);
}`,

      py: `# Python 3 (stdlib re)
import re

pattern = re.compile(r"""${pyPattern}"""${pyFlagArg})
text = "..."

for m in pattern.finditer(text):
    print("Match:", m.group(0), "Span:", m.span())
    if m.groupdict():
        print("Groups:", m.groupdict())`,

      go: `// Go (stdlib regexp — linear-time RE2 engine)
package main

import (
\t"fmt"
\t"regexp"
)

func main() {
\tre := regexp.MustCompile(\`${goPrefix}${goPattern}\`)
\tmatches := re.FindAllStringSubmatch("...", -1)
\tfor _, m := range matches {
\t\tfmt.Println("Match:", m[0], "Groups:", m[1:])
\t}
}`,

      rs: `// Rust (regex crate — guaranteed linear-time NFA)
use regex::Regex;

fn main() {
    let re = Regex::new(r#"${rustPrefix}${rustPattern}"#).unwrap();
    let text = "...";

    for caps in re.captures_iter(text) {
        println!("Match: {}", &caps[0]);
    }
}`,
    };

    dom.codeOutput.textContent = snippets[activeCodeLang] || snippets.js;
    // Keep unused variable warning away if needed
    void escapedStr;
  }

  // ---- Zoom & Download SVG ----
  function setZoom(next) {
    zoomLevel = Math.max(0.4, Math.min(2.4, Math.round(next * 100) / 100));
    dom.railroadStage.style.transform = `scale(${zoomLevel})`;
    dom.zoomResetBtn.textContent = `${Math.round(zoomLevel * 100)}%`;
  }

  function downloadDiagramSVG() {
    if (!lastSvgString) {
      showToast('No diagram to export');
      return;
    }
    const blob = new Blob([lastSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `regex-xray-${activeRecipeId || 'diagram'}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 500);
    showToast('Downloaded SVG railroad diagram');
  }

  async function copyText(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(successMsg);
        return;
      }
    } catch (_) {}
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (_) {}
    document.body.removeChild(ta);
    showToast(successMsg);
  }

  // ---- Hover Match Tooltip ----
  function showMatchTooltip(matchIdx, clientX, clientY) {
    const m = lastMatches[matchIdx];
    if (!m) return;

    let rowsHtml = `<div class="tooltip-head">Match #${m.idx} · [${m.start}..${m.end}]</div>`;
    rowsHtml += `<div class="tooltip-row"><span>Full</span><span>${escapeHtml(m.text.slice(0, 48))}</span></div>`;

    if (m.namedGroups && Object.keys(m.namedGroups).length > 0) {
      Object.entries(m.namedGroups).forEach(([k, v]) => {
        rowsHtml += `<div class="tooltip-row"><strong>&lt;${escapeHtml(k)}&gt;</strong><span>${
          v === undefined ? 'undef' : escapeHtml(String(v).slice(0, 36))
        }</span></div>`;
      });
    } else if (m.groups.length > 0) {
      m.groups.forEach((g) => {
        rowsHtml += `<div class="tooltip-row"><strong>$${g.index}</strong><span>${
          g.value === undefined ? 'undef' : escapeHtml(String(g.value).slice(0, 36))
        }</span></div>`;
      });
    }

    dom.matchTooltip.innerHTML = rowsHtml;
    dom.matchTooltip.hidden = false;

    const pad = 14;
    const tipRect = dom.matchTooltip.getBoundingClientRect();
    let left = clientX + pad;
    let top = clientY + pad;
    if (left + tipRect.width > window.innerWidth - 10) {
      left = Math.max(10, clientX - tipRect.width - pad);
    }
    if (top + tipRect.height > window.innerHeight - 10) {
      top = Math.max(10, clientY - tipRect.height - pad);
    }
    dom.matchTooltip.style.left = `${left}px`;
    dom.matchTooltip.style.top = `${top}px`;
  }

  function hideMatchTooltip() {
    dom.matchTooltip.hidden = true;
  }

  // ---- Switch Inspector Tabs ----
  function switchTab(tabId) {
    activeTab = tabId;
    dom.tabBtns.forEach((btn) => {
      const isAct = btn.dataset.tab === tabId;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    dom.tabPanes.forEach((pane) => {
      const isAct = pane.id === `tab-${tabId}`;
      pane.classList.toggle('active', isAct);
      pane.hidden = !isAct;
    });
  }

  // ---- Wire Events ----
  function bindEvents() {
    dom.patternInput.addEventListener('input', () => {
      activeRecipeId = null;
      renderRecipes();
      runAnalysis();
    });

    dom.testStringInput.addEventListener('input', runAnalysis);
    dom.replaceInput.addEventListener('input', runAnalysis);

    dom.flagBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = btn.dataset.flag;
        if (activeFlags.has(f)) activeFlags.delete(f);
        else activeFlags.add(f);
        syncFlagButtons();
        runAnalysis();
      });
    });

    dom.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    dom.redosBadgeBtn.addEventListener('click', () => switchTab('redos'));

    dom.langBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCodeLang = btn.dataset.lang;
        dom.langBtns.forEach((b) => b.classList.toggle('active', b === btn));
        renderCodeExport(dom.patternInput.value, getFlagsString());
      });
    });

    dom.zoomInBtn.addEventListener('click', () => setZoom(zoomLevel + 0.15));
    dom.zoomOutBtn.addEventListener('click', () => setZoom(zoomLevel - 0.15));
    dom.zoomResetBtn.addEventListener('click', () => setZoom(1.0));
    dom.downloadSvgBtn.addEventListener('click', downloadDiagramSVG);

    dom.clearTestBtn.addEventListener('click', () => {
      dom.testStringInput.value = '';
      runAnalysis();
    });

    dom.copyPatternBtn.addEventListener('click', () => {
      copyText(`/${dom.patternInput.value}/${getFlagsString()}`, 'Copied /pattern/flags');
    });

    dom.copyReplaceBtn.addEventListener('click', () => {
      copyText(dom.replaceOutput.textContent, 'Copied replace output');
    });

    dom.copyCodeBtn.addEventListener('click', () => {
      copyText(dom.codeOutput.textContent, `Copied ${activeCodeLang.toUpperCase()} snippet`);
    });

    dom.themeToggleBtn.addEventListener('click', () => {
      applyTheme(getTheme() === 'light' ? 'dark' : 'light');
    });

    // Hover tooltips on live matches
    dom.highlightSurface.addEventListener('mousemove', (e) => {
      const target = e.target.closest('[data-match-idx]');
      if (target) {
        showMatchTooltip(Number(target.dataset.matchIdx), e.clientX, e.clientY);
      } else {
        hideMatchTooltip();
      }
    });
    dom.highlightSurface.addEventListener('mouseleave', hideMatchTooltip);
  }

  // ---- Boot ----
  function init() {
    let savedTheme = 'dark';
    try {
      savedTheme = localStorage.getItem(THEME_KEY) || 'dark';
    } catch (_) {}
    document.documentElement.setAttribute('data-theme', savedTheme === 'light' ? 'light' : 'dark');
    dom.themeLabel.textContent = savedTheme === 'light' ? 'Dark' : 'Light';

    bindEvents();
    loadRecipe(RECIPES[0]); // Preload Semantic Version
  }

  init();
})();
