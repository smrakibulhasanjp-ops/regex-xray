/**
 * Regex X-Ray — Pure SVG Railroad Flow Diagram Generator
 * Renders parsed AST from RegexXRayParser into a self-contained, zoomable & downloadable SVG.
 * Zero external dependencies.
 */

(function (global) {
  'use strict';

  const GROUP_COLORS = ['#2dd4bf', '#38bdf8', '#a78bfa', '#fbbf24', '#f472b6', '#4ade80'];

  const LAYOUT = {
    nodeHeight: 34,
    hGap: 18,
    vGap: 16,
    arc: 14,
    groupPadX: 16,
    groupPadTop: 24,
    groupPadBottom: 14,
    bypassSpace: 22,
    loopSpace: 26,
    terminalPad: 28,
    canvasPad: 24,
    charWidth: 7.8,
  };

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function measureBoxWidth(text, minW = 46, padX = 24) {
    const clean = String(text || '');
    return Math.max(minW, Math.ceil(clean.length * LAYOUT.charWidth + padX));
  }

  function truncate(str, maxLen = 28) {
    if (str.length <= maxLen) return str;
    return str.slice(0, maxLen - 1) + '…';
  }

  function formatCharClassSummary(node) {
    const tokens = node.items.map((it) => {
      if (it.type === 'CharRange') return `${it.from}–${it.to}`;
      if (it.type === 'Escape') return it.raw;
      if (it.value === ' ') return 'SPC';
      return it.value;
    });
    const joined = truncate(tokens.join(' '), 26);
    return (node.negated ? 'none of: ' : 'one of: ') + (joined || '∅');
  }

  function formatQuantLabel(q) {
    const lazy = q.greedy ? '' : ' lazy';
    if (q.min === 0 && q.max === 1) return q.greedy ? 'optional' : 'optional (lazy)';
    if (q.min === 0 && q.max === Infinity) return `0+ times${lazy}`;
    if (q.min === 1 && q.max === Infinity) return `1+ times${lazy}`;
    if (q.min === q.max) return `×${q.min}`;
    if (q.max === Infinity) return `${q.min}+ times${lazy}`;
    return `${q.min}–${q.max}×${lazy}`;
  }

  /**
   * Bottom-up layout builder returning { width, height, entryY, render(x, y) }
   */
  function layoutNode(node) {
    if (!node) {
      return layoutEmpty();
    }

    switch (node.type) {
      case 'Regex':
        return layoutNode(node.body);

      case 'Sequence':
        return layoutSequence(node);

      case 'Alternation':
        return layoutAlternation(node);

      case 'Quantifier':
        return layoutQuantifier(node);

      case 'Group':
        return layoutGroup(node);

      case 'Literal': {
        const display = `"${truncate(node.value.replace(/\n/g, '↵').replace(/\t/g, '⇥'), 24)}"`;
        return layoutPill(display, 'rx-node-literal', node.raw);
      }

      case 'CharClass': {
        const display = formatCharClassSummary(node);
        return layoutPill(display, node.negated ? 'rx-node-negclass' : 'rx-node-class', node.raw);
      }

      case 'Dot':
        return layoutPill('any char .', 'rx-node-escape', '.');

      case 'Escape':
        return layoutPill(node.label || node.raw, 'rx-node-escape', node.raw);

      case 'Anchor': {
        const map = {
          start: 'Start ^',
          end: 'End $',
          wordBoundary: 'Word \\b',
          nonWordBoundary: 'Non-Word \\B',
        };
        return layoutPill(map[node.kind] || node.raw, 'rx-node-anchor', node.raw, true);
      }

      case 'Backreference': {
        const lbl = node.named ? `Backref <${node.ref}>` : `Backref \\${node.ref}`;
        return layoutPill(lbl, 'rx-node-backref', node.raw);
      }

      default:
        return layoutEmpty();
    }
  }

  function layoutEmpty() {
    const w = 24;
    const h = LAYOUT.nodeHeight;
    const entryY = h / 2;
    return {
      width: w,
      height: h,
      entryY,
      render(x, y) {
        return `<line class="rx-track" x1="${x}" y1="${y + entryY}" x2="${x + w}" y2="${y + entryY}" />`;
      },
    };
  }

  function layoutPill(label, cls, tooltip, isCapsule = false) {
    const h = LAYOUT.nodeHeight;
    const w = measureBoxWidth(label, isCapsule ? 68 : 44, 24);
    const rx = isCapsule ? h / 2 : 8;
    const entryY = h / 2;

    return {
      width: w,
      height: h,
      entryY,
      render(x, y) {
        return `<g class="rx-item ${cls}" transform="translate(${x}, ${y})">
          <title>${esc(tooltip || label)}</title>
          <rect x="0" y="0" width="${w}" height="${h}" rx="${rx}" />
          <text x="${w / 2}" y="${h / 2 + 4.5}" text-anchor="middle">${esc(label)}</text>
        </g>`;
      },
    };
  }

  function layoutSequence(node) {
    if (!node.items || node.items.length === 0) {
      return layoutEmpty();
    }
    const children = node.items.map((it) => layoutNode(it));
    if (children.length === 1) return children[0];

    const maxAbove = Math.max(...children.map((c) => c.entryY));
    const maxBelow = Math.max(...children.map((c) => c.height - c.entryY));
    const height = maxAbove + maxBelow;
    const entryY = maxAbove;
    const gap = LAYOUT.hGap;
    const width = children.reduce((sum, c) => sum + c.width, 0) + gap * (children.length - 1);

    return {
      width,
      height,
      entryY,
      render(x, y) {
        let curX = x;
        const parts = [];
        const spineY = y + entryY;

        children.forEach((child, idx) => {
          const childY = spineY - child.entryY;
          parts.push(child.render(curX, childY));
          if (idx < children.length - 1) {
            const x1 = curX + child.width;
            const x2 = x1 + gap;
            parts.push(`<line class="rx-track" x1="${x1}" y1="${spineY}" x2="${x2}" y2="${spineY}" />`);
          }
          curX += child.width + gap;
        });

        return parts.join('\n');
      },
    };
  }

  function layoutAlternation(node) {
    const branches = node.branches.map((b) => layoutNode(b));
    const maxBranchW = Math.max(...branches.map((b) => b.width), 36);
    const arc = LAYOUT.arc;
    const sideW = arc * 2;
    const width = maxBranchW + sideW * 2;

    const vGap = LAYOUT.vGap;
    const totalH =
      branches.reduce((sum, b) => sum + b.height, 0) + vGap * Math.max(0, branches.length - 1);

    // Entry/exit align with the first branch's entryY so top flow stays flat and readable
    const entryY = branches[0].entryY;

    return {
      width,
      height: totalH,
      entryY,
      render(x, y) {
        const parts = [];
        const spineY = y + entryY;
        const leftX = x;
        const rightX = x + width;
        const innerLeft = x + sideW;
        const innerRight = x + width - sideW;

        let curY = y;
        branches.forEach((br, idx) => {
          const brY = curY + br.entryY;
          const padLeft = (maxBranchW - br.width) / 2;
          const childX = innerLeft + padLeft;

          if (idx === 0) {
            // Top straight trunk
            parts.push(`<line class="rx-track" x1="${leftX}" y1="${spineY}" x2="${childX}" y2="${spineY}" />`);
            parts.push(
              `<line class="rx-track" x1="${childX + br.width}" y1="${spineY}" x2="${rightX}" y2="${spineY}" />`
            );
          } else {
            // Smooth S-curve turnout from spineY down to brY
            const c1x = leftX + arc;
            const c2x = leftX + arc;
            parts.push(
              `<path class="rx-track" d="M ${leftX} ${spineY} C ${c1x} ${spineY}, ${c2x} ${brY}, ${innerLeft} ${brY} L ${childX} ${brY}" />`
            );
            const r1x = rightX - arc;
            const r2x = rightX - arc;
            parts.push(
              `<path class="rx-track" d="M ${childX + br.width} ${brY} L ${innerRight} ${brY} C ${r1x} ${brY}, ${r2x} ${spineY}, ${rightX} ${spineY}" />`
            );
          }

          parts.push(br.render(childX, curY));
          curY += br.height + vGap;
        });

        return parts.join('\n');
      },
    };
  }

  function layoutQuantifier(node) {
    const inner = layoutNode(node.body);
    const hasBypass = node.min === 0;
    const hasLoop = node.max === Infinity || node.max > 1;
    const isFixedSingle = node.min === 1 && node.max === 1;

    if (isFixedSingle) return inner;

    const sidePad = hasBypass || hasLoop ? 24 : 8;
    const topSpace = hasBypass ? LAYOUT.bypassSpace + 6 : 0;
    const bottomSpace = hasLoop ? LAYOUT.loopSpace + 10 : 0;

    const width = inner.width + sidePad * 2;
    const height = topSpace + inner.height + bottomSpace;
    const entryY = topSpace + inner.entryY;
    const quantLabel = formatQuantLabel(node);

    return {
      width,
      height,
      entryY,
      render(x, y) {
        const parts = [];
        const spineY = y + entryY;
        const innerX = x + sidePad;
        const innerY = y + topSpace;
        const leftX = x;
        const rightX = x + width;

        // Straight connector stubs into inner node
        parts.push(`<line class="rx-track" x1="${leftX}" y1="${spineY}" x2="${innerX}" y2="${spineY}" />`);
        parts.push(
          `<line class="rx-track" x1="${innerX + inner.width}" y1="${spineY}" x2="${rightX}" y2="${spineY}" />`
        );

        // Upper optional bypass track (for ?, *, {0,n})
        if (hasBypass) {
          const bypassY = y + 12;
          parts.push(
            `<path class="rx-track rx-bypass" d="M ${leftX} ${spineY} C ${leftX + 12} ${spineY}, ${leftX + 12} ${bypassY}, ${leftX + 24} ${bypassY} L ${rightX - 24} ${bypassY} C ${rightX - 12} ${bypassY}, ${rightX - 12} ${spineY}, ${rightX} ${spineY}" />`
          );
          // Forward arrow chevron at center of bypass
          const midX = x + width / 2;
          parts.push(
            `<polygon class="rx-arrow-bypass" points="${midX + 4},${bypassY} ${midX - 4},${bypassY - 4} ${midX - 4},${bypassY + 4}" />`
          );
          if (!hasLoop) {
            parts.push(
              `<text class="rx-quant-label rx-quant-opt" x="${midX}" y="${bypassY - 5}" text-anchor="middle">${esc(quantLabel)}</text>`
            );
          }
        }

        // Lower loopback track (for +, *, {n}, {n,}, {n,m})
        if (hasLoop) {
          const loopY = y + topSpace + inner.height + 16;
          const loopLeft = innerX - 12;
          const loopRight = innerX + inner.width + 12;
          parts.push(
            `<path class="rx-track rx-loop" d="M ${innerX + inner.width + 4} ${spineY} C ${loopRight + 10} ${spineY}, ${loopRight + 10} ${loopY}, ${loopRight - 6} ${loopY} L ${loopLeft + 6} ${loopY} C ${loopLeft - 10} ${loopY}, ${loopLeft - 10} ${spineY}, ${innerX - 4} ${spineY}" />`
          );
          // Reverse (left-pointing) arrow at center of loopback
          const midX = x + width / 2;
          parts.push(
            `<polygon class="rx-arrow-loop" points="${midX - 5},${loopY} ${midX + 3},${loopY - 4} ${midX + 3},${loopY + 4}" />`
          );
          parts.push(
            `<text class="rx-quant-label" x="${midX}" y="${loopY + 13}" text-anchor="middle">${esc(quantLabel)}</text>`
          );
        }

        parts.push(inner.render(innerX, innerY));
        return parts.join('\n');
      },
    };
  }

  function layoutGroup(node) {
    const inner = layoutNode(node.body);

    let headerText = 'Group';
    let color = '#64748b';
    if (node.kind === 'capturing') {
      headerText = `Group #${node.index}`;
      color = GROUP_COLORS[(node.index - 1) % GROUP_COLORS.length];
    } else if (node.kind === 'named') {
      headerText = `Group #${node.index} <${node.name}>`;
      color = GROUP_COLORS[(node.index - 1) % GROUP_COLORS.length];
    } else if (node.kind === 'nonCapturing') {
      headerText = 'Non-capturing';
      color = '#94a3b8';
    } else if (node.kind === 'lookahead') {
      headerText = 'Lookahead ?=';
      color = '#fbbf24';
    } else if (node.kind === 'negLookahead') {
      headerText = 'Neg Lookahead ?!';
      color = '#f87171';
    } else if (node.kind === 'lookbehind') {
      headerText = 'Lookbehind ?<=';
      color = '#fbbf24';
    } else if (node.kind === 'negLookbehind') {
      headerText = 'Neg Lookbehind ?<!';
      color = '#f87171';
    }

    const headerW = measureBoxWidth(headerText, 76, 18);
    const padX = LAYOUT.groupPadX;
    const padTop = LAYOUT.groupPadTop;
    const padBot = LAYOUT.groupPadBottom;

    const width = Math.max(inner.width + padX * 2, headerW + 24);
    const height = inner.height + padTop + padBot;
    const entryY = padTop + inner.entryY;

    return {
      width,
      height,
      entryY,
      render(x, y) {
        const innerX = x + (width - inner.width) / 2;
        const innerY = y + padTop;
        const spineY = y + entryY;

        const parts = [
          `<g class="rx-group" style="--grp-color: ${color}">`,
          `  <rect class="rx-group-box" x="${x}" y="${y + 6}" width="${width}" height="${height - 6}" rx="10" stroke="${color}" />`,
          `  <rect class="rx-group-pill" x="${x + 10}" y="${y - 3}" width="${headerW}" height="18" rx="5" stroke="${color}" />`,
          `  <text class="rx-group-label" x="${x + 10 + headerW / 2}" y="${y + 9.5}" text-anchor="middle" fill="${color}">${esc(headerText)}</text>`,
          `  <line class="rx-track" x1="${x}" y1="${spineY}" x2="${innerX}" y2="${spineY}" />`,
          `  <line class="rx-track" x1="${innerX + inner.width}" y1="${spineY}" x2="${x + width}" y2="${spineY}" />`,
          inner.render(innerX, innerY),
          `</g>`,
        ];
        return parts.join('\n');
      },
    };
  }

  /**
   * Render full standalone SVG string for a parsed Regex AST.
   */
  function renderRailroadSVG(ast, options = {}) {
    const theme = options.theme === 'light' ? 'light' : 'dark';
    const root = layoutNode(ast);

    const pad = LAYOUT.canvasPad;
    const termPad = LAYOUT.terminalPad;
    const totalW = Math.ceil(root.width + pad * 2 + termPad * 2);
    const totalH = Math.ceil(root.height + pad * 2);

    const startX = pad + 8;
    const bodyX = pad + termPad;
    const bodyY = pad;
    const spineY = bodyY + root.entryY;
    const endX = totalW - pad - 8;

    const palette =
      theme === 'light'
        ? {
            bg: '#f8fafc',
            track: '#64748b',
            bypass: '#d97706',
            loop: '#0d9488',
            litBg: '#fef3c7',
            litStroke: '#d97706',
            litText: '#78350f',
            clsBg: '#ede9fe',
            clsStroke: '#7c3aed',
            clsText: '#4c1d95',
            negBg: '#fee2e2',
            negStroke: '#dc2626',
            negText: '#7f1d1d',
            escBg: '#ccfbf1',
            escStroke: '#0d9488',
            escText: '#115e59',
            ancBg: '#e2e8f0',
            ancStroke: '#475569',
            ancText: '#0f172a',
            refBg: '#e0f2fe',
            refStroke: '#0284c7',
            refText: '#0c4a6e',
            grpFill: 'rgba(15, 23, 42, 0.03)',
            grpPillBg: '#ffffff',
            quantText: '#475569',
            termStroke: '#0d9488',
          }
        : {
            bg: '#0a111f',
            track: '#475569',
            bypass: '#fbbf24',
            loop: '#2dd4bf',
            litBg: '#272012',
            litStroke: '#f59e0b',
            litText: '#fef3c7',
            clsBg: '#1c1836',
            clsStroke: '#a78bfa',
            clsText: '#ede9fe',
            negBg: '#2b141a',
            negStroke: '#f87171',
            negText: '#fee2e2',
            escBg: '#0d262b',
            escStroke: '#2dd4bf',
            escText: '#ccfbf1',
            ancBg: '#1e293b',
            ancStroke: '#fbbf24',
            ancText: '#fde68a',
            refBg: '#0f2537',
            refStroke: '#38bdf8',
            refText: '#e0f2fe',
            grpFill: 'rgba(15, 23, 42, 0.45)',
            grpPillBg: '#0f172a',
            quantText: '#94a3b8',
            termStroke: '#2dd4bf',
          };

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" class="rx-railroad-svg" role="img" aria-label="Regex railroad diagram">
  <style>
    .rx-railroad-svg { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .rx-track { fill: none; stroke: ${palette.track}; stroke-width: 2; stroke-linecap: round; }
    .rx-bypass { stroke: ${palette.bypass}; stroke-width: 1.85; }
    .rx-loop { stroke: ${palette.loop}; stroke-width: 1.85; }
    .rx-arrow-bypass { fill: ${palette.bypass}; }
    .rx-arrow-loop { fill: ${palette.loop}; }
    .rx-item rect { stroke-width: 1.5; }
    .rx-item text { font-size: 12px; font-weight: 600; }
    .rx-node-literal rect { fill: ${palette.litBg}; stroke: ${palette.litStroke}; }
    .rx-node-literal text { fill: ${palette.litText}; }
    .rx-node-class rect { fill: ${palette.clsBg}; stroke: ${palette.clsStroke}; }
    .rx-node-class text { fill: ${palette.clsText}; }
    .rx-node-negclass rect { fill: ${palette.negBg}; stroke: ${palette.negStroke}; }
    .rx-node-negclass text { fill: ${palette.negText}; }
    .rx-node-escape rect { fill: ${palette.escBg}; stroke: ${palette.escStroke}; }
    .rx-node-escape text { fill: ${palette.escText}; }
    .rx-node-anchor rect { fill: ${palette.ancBg}; stroke: ${palette.ancStroke}; }
    .rx-node-anchor text { fill: ${palette.ancText}; }
    .rx-node-backref rect { fill: ${palette.refBg}; stroke: ${palette.refStroke}; }
    .rx-node-backref text { fill: ${palette.refText}; }
    .rx-group-box { fill: ${palette.grpFill}; stroke-width: 1.3; stroke-dasharray: 5 4; }
    .rx-group-pill { fill: ${palette.grpPillBg}; stroke-width: 1.1; }
    .rx-group-label { font-size: 10.5px; font-weight: 700; }
    .rx-quant-label { font-size: 10px; font-weight: 600; fill: ${palette.quantText}; }
    .rx-quant-opt { fill: ${palette.bypass}; }
  </style>
  <rect width="${totalW}" height="${totalH}" rx="10" fill="${palette.bg}" />
  <line class="rx-track" x1="${startX}" y1="${spineY}" x2="${bodyX}" y2="${spineY}" />
  <line class="rx-track" x1="${bodyX + root.width}" y1="${spineY}" x2="${endX}" y2="${spineY}" />
  ${root.render(bodyX, bodyY)}
  <g class="rx-terminals">
    <circle cx="${startX}" cy="${spineY}" r="6.5" fill="${palette.bg}" stroke="${palette.termStroke}" stroke-width="2.2" />
    <circle cx="${startX}" cy="${spineY}" r="2.5" fill="${palette.termStroke}" />
    <circle cx="${endX}" cy="${spineY}" r="6.5" fill="${palette.bg}" stroke="${palette.termStroke}" stroke-width="2.2" />
    <circle cx="${endX}" cy="${spineY}" r="3.4" fill="${palette.termStroke}" />
  </g>
</svg>`;
  }

  const api = { renderRailroadSVG };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.RegexXRayRailroad = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
