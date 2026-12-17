/**
 * Regex X-Ray — Recursive-Descent JS RegExp Parser, Plain-English Explainer & ReDoS Auditor
 * Zero dependencies. Works in browser (window.RegexXRayParser) and Node (module.exports).
 */

(function (global) {
  'use strict';

  const SHORTHAND_ESCAPES = {
    d: { label: 'digit \\d', desc: 'any ASCII digit (0–9)', cls: 'digit' },
    D: { label: 'non-digit \\D', desc: 'any character that is NOT a digit (0–9)', cls: 'nondigit' },
    w: { label: 'word \\w', desc: 'any word character (A–Z, a–z, 0–9, or _)', cls: 'word' },
    W: { label: 'non-word \\W', desc: 'any character that is NOT a word character', cls: 'nonword' },
    s: { label: 'whitespace \\s', desc: 'any whitespace character (space, tab, newline)', cls: 'space' },
    S: { label: 'non-whitespace \\S', desc: 'any non-whitespace character', cls: 'nonspace' },
  };

  const CONTROL_ESCAPES = {
    n: { label: 'newline \\n', desc: 'newline (line feed, U+000A)', char: '\n' },
    r: { label: 'CR \\r', desc: 'carriage return (U+000D)', char: '\r' },
    t: { label: 'tab \\t', desc: 'horizontal tab (U+0009)', char: '\t' },
    f: { label: 'form feed \\f', desc: 'form feed (U+000C)', char: '\f' },
    v: { label: 'vert tab \\v', desc: 'vertical tab (U+000B)', char: '\v' },
    '0': { label: 'NUL \\0', desc: 'null character (U+0000)', char: '\0' },
  };

  class RegexSyntaxError extends Error {
    constructor(message, index) {
      super(message);
      this.name = 'RegexSyntaxError';
      this.index = index;
    }
  }

  /**
   * Recursive-Descent Parser for JavaScript Regular Expressions.
   */
  class Parser {
    constructor(pattern) {
      this.src = String(pattern || '');
      this.pos = 0;
      this.groupCount = 0;
      this.namedGroups = new Set();
    }

    peek(offset = 0) {
      return this.src[this.pos + offset];
    }

    eof() {
      return this.pos >= this.src.length;
    }

    parse() {
      const body = this.parseAlternation();
      if (!this.eof()) {
        throw new RegexSyntaxError(`Unexpected character "${this.peek()}"`, this.pos);
      }
      return {
        type: 'Regex',
        source: this.src,
        groupCount: this.groupCount,
        body,
      };
    }

    parseAlternation() {
      const start = this.pos;
      const branches = [this.parseSequence()];
      while (!this.eof() && this.peek() === '|') {
        this.pos++; // consume '|'
        branches.push(this.parseSequence());
      }
      if (branches.length === 1) {
        return branches[0];
      }
      return {
        type: 'Alternation',
        branches,
        start,
        end: this.pos,
        raw: this.src.slice(start, this.pos),
      };
    }

    parseSequence() {
      const start = this.pos;
      const rawItems = [];

      while (!this.eof()) {
        const ch = this.peek();
        if (ch === '|' || ch === ')') break;
        const item = this.parseQuantifiedAtom();
        if (item) rawItems.push(item);
      }

      // Merge adjacent unquantified single-character literals for cleaner AST & diagrams
      const items = [];
      for (const node of rawItems) {
        const prev = items[items.length - 1];
        if (
          prev &&
          prev.type === 'Literal' &&
          node.type === 'Literal' &&
          !prev.escaped &&
          !node.escaped
        ) {
          prev.value += node.value;
          prev.raw += node.raw;
          prev.end = node.end;
        } else {
          items.push(node);
        }
      }

      return {
        type: 'Sequence',
        items,
        start,
        end: this.pos,
        raw: this.src.slice(start, this.pos),
      };
    }

    parseQuantifiedAtom() {
      const atomStart = this.pos;
      const atom = this.parseAtom();
      const quant = this.tryParseQuantifier();

      if (!quant) return atom;

      if (atom.type === 'Anchor') {
        throw new RegexSyntaxError(
          `Cannot apply quantifier "${quant.raw}" to anchor "${atom.raw}"`,
          quant.start
        );
      }

      return {
        type: 'Quantifier',
        min: quant.min,
        max: quant.max,
        greedy: quant.greedy,
        symbol: quant.raw,
        body: atom,
        start: atomStart,
        end: quant.end,
        raw: this.src.slice(atomStart, quant.end),
      };
    }

    parseAtom() {
      const start = this.pos;
      const ch = this.peek();

      if (ch === '^') {
        this.pos++;
        return { type: 'Anchor', kind: 'start', raw: '^', start, end: this.pos };
      }
      if (ch === '$') {
        this.pos++;
        return { type: 'Anchor', kind: 'end', raw: '$', start, end: this.pos };
      }
      if (ch === '.') {
        this.pos++;
        return { type: 'Dot', raw: '.', start, end: this.pos };
      }
      if (ch === '(') {
        return this.parseGroup();
      }
      if (ch === '[') {
        return this.parseCharClass();
      }
      if (ch === '\\') {
        return this.parseEscape(false);
      }
      if (ch === '*' || ch === '+' || ch === '?') {
        throw new RegexSyntaxError(`Nothing to repeat before "${ch}"`, start);
      }

      // Check stray quantifier brace like {2} at start of atom
      if (ch === '{' && /^\{\d+(?:,\d*)?\}/.test(this.src.slice(this.pos))) {
        throw new RegexSyntaxError(`Nothing to repeat before "${ch}"`, start);
      }

      this.pos++;
      return {
        type: 'Literal',
        value: ch,
        raw: ch,
        escaped: false,
        start,
        end: this.pos,
      };
    }

    parseGroup() {
      const start = this.pos;
      this.pos++; // consume '('

      let kind = 'capturing';
      let index = null;
      let name = null;

      if (this.peek() === '?') {
        this.pos++; // consume '?'
        const next = this.peek();
        if (next === ':') {
          this.pos++;
          kind = 'nonCapturing';
        } else if (next === '=') {
          this.pos++;
          kind = 'lookahead';
        } else if (next === '!') {
          this.pos++;
          kind = 'negLookahead';
        } else if (next === '<') {
          const after = this.peek(1);
          if (after === '=') {
            this.pos += 2;
            kind = 'lookbehind';
          } else if (after === '!') {
            this.pos += 2;
            kind = 'negLookbehind';
          } else {
            // Named capturing group (?<name>...)
            this.pos++; // consume '<'
            const nameStart = this.pos;
            while (!this.eof() && this.peek() !== '>') {
              this.pos++;
            }
            if (this.eof() || this.peek() !== '>') {
              throw new RegexSyntaxError('Unterminated named capture group', nameStart);
            }
            name = this.src.slice(nameStart, this.pos);
            if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
              throw new RegexSyntaxError(`Invalid capture group name "${name}"`, nameStart);
            }
            this.pos++; // consume '>'
            kind = 'named';
            this.groupCount += 1;
            index = this.groupCount;
            this.namedGroups.add(name);
          }
        } else {
          throw new RegexSyntaxError(`Invalid group specifier "(?${next || ''}"`, start);
        }
      } else {
        this.groupCount += 1;
        index = this.groupCount;
      }

      const body = this.parseAlternation();
      if (this.eof() || this.peek() !== ')') {
        throw new RegexSyntaxError('Unclosed group "(" — missing ")"', start);
      }
      this.pos++; // consume ')'

      return {
        type: 'Group',
        kind,
        index,
        name,
        body,
        start,
        end: this.pos,
        raw: this.src.slice(start, this.pos),
      };
    }

    parseCharClass() {
      const start = this.pos;
      this.pos++; // consume '['

      let negated = false;
      if (this.peek() === '^') {
        negated = true;
        this.pos++;
      }

      const items = [];
      let first = true;

      while (!this.eof()) {
        if (this.peek() === ']' && !first) {
          this.pos++; // consume ']'
          return {
            type: 'CharClass',
            negated,
            items,
            start,
            end: this.pos,
            raw: this.src.slice(start, this.pos),
          };
        }
        first = false;

        const elemStart = this.pos;
        const elem = this.parseCharClassAtom();

        // Check range: elem - nextElem (where next char after '-' is not ']')
        if (
          this.peek() === '-' &&
          this.peek(1) !== undefined &&
          this.peek(1) !== ']' &&
          elem.charValue !== undefined
        ) {
          this.pos++; // consume '-'
          const right = this.parseCharClassAtom();
          if (right.charValue !== undefined) {
            if (elem.charValue.codePointAt(0) > right.charValue.codePointAt(0)) {
              throw new RegexSyntaxError(
                `Character range out of order: "${elem.raw}-${right.raw}"`,
                elemStart
              );
            }
            items.push({
              type: 'CharRange',
              from: elem.charValue,
              to: right.charValue,
              raw: `${elem.raw}-${right.raw}`,
              start: elemStart,
              end: right.end,
            });
          } else {
            items.push(elem);
            items.push({ type: 'Char', value: '-', raw: '-', start: elem.end, end: elem.end + 1 });
            items.push(right);
          }
        } else {
          items.push(elem);
        }
      }

      throw new RegexSyntaxError('Unterminated character class "[" — missing "]"', start);
    }

    parseCharClassAtom() {
      const start = this.pos;
      if (this.peek() === '\\') {
        const esc = this.parseEscape(true);
        return esc;
      }
      const ch = this.src[this.pos++];
      return {
        type: 'Char',
        value: ch,
        charValue: ch,
        raw: ch,
        start,
        end: this.pos,
      };
    }

    parseEscape(inCharClass) {
      const start = this.pos;
      this.pos++; // consume '\'
      if (this.eof()) {
        throw new RegexSyntaxError('Trailing backslash "\\" at end of pattern', start);
      }

      const ch = this.src[this.pos++];

      // Word boundaries (outside char class)
      if (!inCharClass && (ch === 'b' || ch === 'B')) {
        return {
          type: 'Anchor',
          kind: ch === 'b' ? 'wordBoundary' : 'nonWordBoundary',
          raw: '\\' + ch,
          start,
          end: this.pos,
        };
      }

      // Backspace inside char class (\b)
      if (inCharClass && ch === 'b') {
        return {
          type: 'Escape',
          kind: 'control',
          code: 'b',
          label: 'backspace \\b',
          desc: 'backspace character (U+0008)',
          charValue: '\b',
          raw: '\\b',
          start,
          end: this.pos,
        };
      }

      // Shorthand character classes (\d, \D, \w, \W, \s, \S)
      if (SHORTHAND_ESCAPES[ch]) {
        const info = SHORTHAND_ESCAPES[ch];
        return {
          type: 'Escape',
          kind: 'shorthand',
          code: ch,
          label: info.label,
          desc: info.desc,
          cls: info.cls,
          raw: '\\' + ch,
          start,
          end: this.pos,
        };
      }

      // Named backreference \k<name>
      if (!inCharClass && ch === 'k' && this.peek() === '<') {
        this.pos++; // consume '<'
        const nameStart = this.pos;
        while (!this.eof() && this.peek() !== '>') this.pos++;
        if (this.eof() || this.peek() !== '>') {
          throw new RegexSyntaxError('Unterminated named backreference \\k<...>', start);
        }
        const name = this.src.slice(nameStart, this.pos);
        this.pos++; // consume '>'
        return {
          type: 'Backreference',
          ref: name,
          named: true,
          raw: this.src.slice(start, this.pos),
          start,
          end: this.pos,
        };
      }

      // Numbered backreference \1..\99 (outside char class)
      if (!inCharClass && ch >= '1' && ch <= '9') {
        let digits = ch;
        while (!this.eof() && this.peek() >= '0' && this.peek() <= '9' && digits.length < 2) {
          digits += this.src[this.pos++];
        }
        return {
          type: 'Backreference',
          ref: parseInt(digits, 10),
          named: false,
          raw: '\\' + digits,
          start,
          end: this.pos,
        };
      }

      // Control escapes (\n, \r, \t, \f, \v, \0)
      if (CONTROL_ESCAPES[ch]) {
        const info = CONTROL_ESCAPES[ch];
        return {
          type: 'Escape',
          kind: 'control',
          code: ch,
          label: info.label,
          desc: info.desc,
          charValue: info.char,
          raw: '\\' + ch,
          start,
          end: this.pos,
        };
      }

      // Hex escape \xHH
      if (ch === 'x') {
        const hex = this.src.slice(this.pos, this.pos + 2);
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          this.pos += 2;
          const codePoint = parseInt(hex, 16);
          const charValue = String.fromCharCode(codePoint);
          return {
            type: 'Escape',
            kind: 'hex',
            code: hex,
            label: `\\x${hex}`,
            desc: `character with hex code 0x${hex.toUpperCase()} (${codePoint})`,
            charValue,
            raw: `\\x${hex}`,
            start,
            end: this.pos,
          };
        }
      }

      // Unicode escape \uHHHH or \u{HHHH}
      if (ch === 'u') {
        if (this.peek() === '{') {
          const closeIdx = this.src.indexOf('}', this.pos + 1);
          if (closeIdx !== -1) {
            const hex = this.src.slice(this.pos + 1, closeIdx);
            if (/^[0-9A-Fa-f]{1,6}$/.test(hex)) {
              const cp = parseInt(hex, 16);
              if (cp <= 0x10ffff) {
                this.pos = closeIdx + 1;
                return {
                  type: 'Escape',
                  kind: 'unicode',
                  code: hex,
                  label: `\\u{${hex}}`,
                  desc: `Unicode code point U+${hex.toUpperCase()}`,
                  charValue: String.fromCodePoint(cp),
                  raw: `\\u{${hex}}`,
                  start,
                  end: this.pos,
                };
              }
            }
          }
        } else {
          const hex = this.src.slice(this.pos, this.pos + 4);
          if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
            this.pos += 4;
            const cp = parseInt(hex, 16);
            return {
              type: 'Escape',
              kind: 'unicode',
              code: hex,
              label: `\\u${hex}`,
              desc: `Unicode character U+${hex.toUpperCase()}`,
              charValue: String.fromCharCode(cp),
              raw: `\\u${hex}`,
              start,
              end: this.pos,
            };
          }
        }
      }

      // Escaped literal character (e.g. \., \/, \-, \\, \+)
      if (inCharClass) {
        return {
          type: 'Char',
          value: ch,
          charValue: ch,
          escaped: true,
          raw: '\\' + ch,
          start,
          end: this.pos,
        };
      }

      return {
        type: 'Literal',
        value: ch,
        raw: '\\' + ch,
        escaped: true,
        start,
        end: this.pos,
      };
    }

    tryParseQuantifier() {
      if (this.eof()) return null;
      const start = this.pos;
      const ch = this.peek();

      let min = 0;
      let max = 0;

      if (ch === '*') {
        this.pos++;
        min = 0;
        max = Infinity;
      } else if (ch === '+') {
        this.pos++;
        min = 1;
        max = Infinity;
      } else if (ch === '?') {
        this.pos++;
        min = 0;
        max = 1;
      } else if (ch === '{') {
        const rest = this.src.slice(this.pos);
        const match = rest.match(/^\{(\d+)(?:,(\d*))?\}/);
        if (!match) return null; // Literal '{'
        min = parseInt(match[1], 10);
        if (match[2] === undefined) {
          max = min;
        } else if (match[2] === '') {
          max = Infinity;
        } else {
          max = parseInt(match[2], 10);
          if (max < min) {
            throw new RegexSyntaxError(
              `Quantifier bounds out of order: "${match[0]}"`,
              start
            );
          }
        }
        this.pos += match[0].length;
      } else {
        return null;
      }

      let greedy = true;
      if (this.peek() === '?') {
        greedy = false;
        this.pos++;
      }

      return {
        min,
        max,
        greedy,
        start,
        end: this.pos,
        raw: this.src.slice(start, this.pos),
      };
    }
  }

  function parseRegex(pattern) {
    const parser = new Parser(pattern);
    return parser.parse();
  }

  // =========================================================================
  // Plain-English AST Explainer
  // =========================================================================

  function formatQuantifierEnglish(q) {
    const mode = q.greedy ? 'greedy' : 'lazy (as few as possible)';
    if (q.min === 0 && q.max === 1) {
      return `Optional (0 or 1 time, ${mode})`;
    }
    if (q.min === 0 && q.max === Infinity) {
      return `0 or more times (${mode})`;
    }
    if (q.min === 1 && q.max === Infinity) {
      return `1 or more times (${mode})`;
    }
    if (q.min === q.max) {
      return `Exactly ${q.min} ${q.min === 1 ? 'time' : 'times'}`;
    }
    if (q.max === Infinity) {
      return `At least ${q.min} times (${mode})`;
    }
    return `Between ${q.min} and ${q.max} times (${mode})`;
  }

  function describeCharClass(node) {
    const parts = node.items.map((item) => {
      if (item.type === 'CharRange') {
        return `${printableChar(item.from)}–${printableChar(item.to)}`;
      }
      if (item.type === 'Escape') {
        return item.desc;
      }
      return printableChar(item.value);
    });
    const prefix = node.negated
      ? 'Match any character EXCEPT: '
      : 'Match any single character in: ';
    return prefix + (parts.length ? parts.join(', ') : '(empty set)');
  }

  function printableChar(ch) {
    if (ch === ' ') return 'Space';
    if (ch === '\t') return 'Tab';
    if (ch === '\n') return 'Newline';
    if (ch === '\r') return 'CR';
    return `"${ch}"`;
  }

  function explainAST(ast, flags = '') {
    const entries = [];
    const multiline = flags.includes('m');
    const dotAll = flags.includes('s');

    function walk(node, depth, quantNote) {
      if (!node) return;
      const suffix = quantNote ? ` — ${quantNote}` : '';

      switch (node.type) {
        case 'Regex':
          walk(node.body, 0, null);
          break;

        case 'Sequence':
          if (node.items.length === 0) {
            entries.push({
              depth,
              raw: '(empty)',
              category: 'literal',
              title: 'Empty match',
              detail: 'Matches zero characters',
              start: node.start,
              end: node.end,
            });
          } else {
            node.items.forEach((item) => walk(item, depth, null));
          }
          break;

        case 'Alternation':
          entries.push({
            depth,
            raw: '|',
            category: 'alternation',
            title: `Alternation (${node.branches.length} branches)${suffix}`,
            detail: 'Matches the first branch below that succeeds',
            start: node.start,
            end: node.end,
          });
          node.branches.forEach((branch, idx) => {
            entries.push({
              depth: depth + 1,
              raw: `Branch ${idx + 1}`,
              category: 'branch',
              title: `Alternative #${idx + 1}`,
              detail: '',
              start: branch.start,
              end: branch.end,
            });
            walk(branch, depth + 2, null);
          });
          break;

        case 'Quantifier': {
          const qText = formatQuantifierEnglish(node);
          if (node.body.type === 'Group' || node.body.type === 'Alternation') {
            walk(node.body, depth, qText);
          } else {
            walk(node.body, depth, qText);
          }
          break;
        }

        case 'Group': {
          let title = '';
          let detail = '';
          let cat = 'group';
          if (node.kind === 'capturing') {
            title = `Capturing Group #${node.index}${suffix}`;
            detail = `Captures matched substring as $${node.index}`;
          } else if (node.kind === 'named') {
            title = `Named Capture Group #${node.index} <${node.name}>${suffix}`;
            detail = `Captures matched substring as "$<${node.name}>" (also $${node.index})`;
          } else if (node.kind === 'nonCapturing') {
            title = `Non-capturing Group (?:...)${suffix}`;
            detail = 'Groups tokens together without creating a capture backreference';
          } else if (node.kind === 'lookahead') {
            title = `Positive Lookahead (?=...)${suffix}`;
            detail = 'Asserts what immediately follows matches, without consuming characters';
            cat = 'anchor';
          } else if (node.kind === 'negLookahead') {
            title = `Negative Lookahead (?!...)${suffix}`;
            detail = 'Asserts what immediately follows does NOT match, without consuming characters';
            cat = 'anchor';
          } else if (node.kind === 'lookbehind') {
            title = `Positive Lookbehind (?<=...)${suffix}`;
            detail = 'Asserts what immediately precedes matches, without consuming characters';
            cat = 'anchor';
          } else if (node.kind === 'negLookbehind') {
            title = `Negative Lookbehind (?<!...)${suffix}`;
            detail = 'Asserts what immediately precedes does NOT match, without consuming characters';
            cat = 'anchor';
          }
          entries.push({
            depth,
            raw: node.raw.length > 34 ? node.raw.slice(0, 31) + '…)' : node.raw,
            category: cat,
            title,
            detail,
            groupIndex: node.index,
            start: node.start,
            end: node.end,
          });
          walk(node.body, depth + 1, null);
          break;
        }

        case 'Literal':
          entries.push({
            depth,
            raw: node.raw,
            category: 'literal',
            title: `Literal "${node.value}"${suffix}`,
            detail: node.escaped
              ? `Matches the literal character "${node.value}" (escaped)`
              : `Matches the exact characters "${node.value}"`,
            start: node.start,
            end: node.end,
          });
          break;

        case 'CharClass':
          entries.push({
            depth,
            raw: node.raw,
            category: 'charclass',
            title: `${node.negated ? 'Negated ' : ''}Character Class${suffix}`,
            detail: describeCharClass(node),
            start: node.start,
            end: node.end,
          });
          break;

        case 'Dot':
          entries.push({
            depth,
            raw: '.',
            category: 'escape',
            title: `Wildcard Dot${suffix}`,
            detail: dotAll
              ? 'Matches ANY character including line breaks (s flag enabled)'
              : 'Matches any single character except line terminators (\\n, \\r)',
            start: node.start,
            end: node.end,
          });
          break;

        case 'Escape':
          entries.push({
            depth,
            raw: node.raw,
            category: 'escape',
            title: `${node.label}${suffix}`,
            detail: `Matches ${node.desc}`,
            start: node.start,
            end: node.end,
          });
          break;

        case 'Anchor': {
          const map = {
            start: multiline
              ? ['Start of Line', 'Asserts position at the start of any line (m flag)']
              : ['Start of String', 'Asserts position at the very beginning of the input'],
            end: multiline
              ? ['End of Line', 'Asserts position at the end of any line (m flag)']
              : ['End of String', 'Asserts position at the very end of the input'],
            wordBoundary: ['Word Boundary', 'Asserts transition between a word char (\\w) and non-word char'],
            nonWordBoundary: ['Non-Word Boundary', 'Asserts position is NOT at a word boundary'],
          };
          const [t, d] = map[node.kind] || ['Anchor', 'Zero-width assertion'];
          entries.push({
            depth,
            raw: node.raw,
            category: 'anchor',
            title: t,
            detail: d,
            start: node.start,
            end: node.end,
          });
          break;
        }

        case 'Backreference':
          entries.push({
            depth,
            raw: node.raw,
            category: 'group',
            title: `Backreference ${node.named ? `<${node.ref}>` : `#${node.ref}`}${suffix}`,
            detail: `Matches the exact same text previously captured by group ${node.named ? `<${node.ref}>` : `#${node.ref}`}`,
            start: node.start,
            end: node.end,
          });
          break;
      }
    }

    walk(ast, 0, null);
    return entries;
  }

  // =========================================================================
  // ReDoS Catastrophic Backtracking Static AST Auditor
  // =========================================================================

  /**
   * Build a lightweight ASCII character-set approximation (0..127 bitset array) for overlap checks.
   */
  function makeEmptySet() {
    return { any: false, bits: new Uint8Array(128) };
  }

  function makeFullSet() {
    const s = { any: true, bits: new Uint8Array(128) };
    s.bits.fill(1);
    return s;
  }

  function markRange(set, fromCode, toCode) {
    const a = Math.max(0, fromCode);
    const b = Math.min(127, toCode);
    for (let i = a; i <= b; i++) set.bits[i] = 1;
  }

  function markChar(set, ch) {
    const code = ch.charCodeAt(0);
    if (code < 128) set.bits[code] = 1;
  }

  function markShorthand(set, cls) {
    if (cls === 'digit') {
      markRange(set, 48, 57);
    } else if (cls === 'nondigit') {
      for (let i = 0; i < 128; i++) if (i < 48 || i > 57) set.bits[i] = 1;
    } else if (cls === 'word') {
      markRange(set, 48, 57);
      markRange(set, 65, 90);
      markRange(set, 97, 122);
      set.bits[95] = 1;
    } else if (cls === 'nonword') {
      for (let i = 0; i < 128; i++) {
        const isW = (i >= 48 && i <= 57) || (i >= 65 && i <= 90) || (i >= 97 && i <= 122) || i === 95;
        if (!isW) set.bits[i] = 1;
      }
    } else if (cls === 'space') {
      [9, 10, 11, 12, 13, 32].forEach((c) => (set.bits[c] = 1));
    } else if (cls === 'nonspace') {
      const sp = new Set([9, 10, 11, 12, 13, 32]);
      for (let i = 0; i < 128; i++) if (!sp.has(i)) set.bits[i] = 1;
    }
  }

  function unionSets(a, b) {
    const out = makeEmptySet();
    out.any = a.any || b.any;
    for (let i = 0; i < 128; i++) out.bits[i] = a.bits[i] | b.bits[i];
    return out;
  }

  function setsOverlap(a, b) {
    if (!a || !b) return false;
    if (a.any || b.any) {
      // Check the other set is non-empty
      for (let i = 0; i < 128; i++) {
        if ((a.any && b.bits[i]) || (b.any && a.bits[i])) return true;
      }
      return a.any && b.any;
    }
    for (let i = 0; i < 128; i++) {
      if (a.bits[i] && b.bits[i]) return true;
    }
    return false;
  }

  function canMatchEmpty(node) {
    if (!node) return true;
    switch (node.type) {
      case 'Regex':
        return canMatchEmpty(node.body);
      case 'Anchor':
        return true;
      case 'Literal':
        return node.value.length === 0;
      case 'Dot':
      case 'CharClass':
      case 'Escape':
        return false;
      case 'Backreference':
        return true;
      case 'Quantifier':
        return node.min === 0 || canMatchEmpty(node.body);
      case 'Group':
        if (
          node.kind === 'lookahead' ||
          node.kind === 'negLookahead' ||
          node.kind === 'lookbehind' ||
          node.kind === 'negLookbehind'
        ) {
          return true;
        }
        return canMatchEmpty(node.body);
      case 'Sequence':
        return node.items.every((it) => canMatchEmpty(it));
      case 'Alternation':
        return node.branches.some((br) => canMatchEmpty(br));
      default:
        return false;
    }
  }

  /**
   * Approximate set of first characters that a node can consume.
   */
  function firstCharSet(node) {
    if (!node) return makeEmptySet();
    switch (node.type) {
      case 'Regex':
        return firstCharSet(node.body);
      case 'Dot':
        return makeFullSet();
      case 'Literal': {
        const s = makeEmptySet();
        if (node.value.length > 0) markChar(s, node.value[0]);
        return s;
      }
      case 'Escape': {
        const s = makeEmptySet();
        if (node.kind === 'shorthand') markShorthand(s, node.cls);
        else if (node.charValue) markChar(s, node.charValue);
        return s;
      }
      case 'CharClass': {
        const s = makeEmptySet();
        for (const item of node.items) {
          if (item.type === 'CharRange') {
            markRange(s, item.from.charCodeAt(0), item.to.charCodeAt(0));
          } else if (item.type === 'Escape' && item.kind === 'shorthand') {
            markShorthand(s, item.cls);
          } else if (item.charValue) {
            markChar(s, item.charValue);
          } else if (item.value) {
            markChar(s, item.value);
          }
        }
        if (node.negated) {
          for (let i = 0; i < 128; i++) s.bits[i] = s.bits[i] ? 0 : 1;
        }
        return s;
      }
      case 'Quantifier':
        return firstCharSet(node.body);
      case 'Group':
        if (
          node.kind === 'lookahead' ||
          node.kind === 'negLookahead' ||
          node.kind === 'lookbehind' ||
          node.kind === 'negLookbehind'
        ) {
          return makeEmptySet();
        }
        return firstCharSet(node.body);
      case 'Alternation':
        return node.branches.reduce((acc, br) => unionSets(acc, firstCharSet(br)), makeEmptySet());
      case 'Sequence': {
        let acc = makeEmptySet();
        for (const it of node.items) {
          acc = unionSets(acc, firstCharSet(it));
          if (!canMatchEmpty(it)) break;
        }
        return acc;
      }
      case 'Backreference':
        return makeFullSet();
      default:
        return makeEmptySet();
    }
  }

  function hasRepeatingQuantifier(node) {
    if (!node) return null;
    if (node.type === 'Quantifier' && (node.max === Infinity || node.max > 1)) {
      return node;
    }
    if (node.type === 'Group') {
      if (node.kind === 'lookahead' || node.kind === 'negLookahead' || node.kind === 'lookbehind' || node.kind === 'negLookbehind') {
        return null;
      }
      return hasRepeatingQuantifier(node.body);
    }
    if (node.type === 'Sequence') {
      for (const it of node.items) {
        const found = hasRepeatingQuantifier(it);
        if (found) return found;
      }
    }
    if (node.type === 'Alternation') {
      for (const br of node.branches) {
        const found = hasRepeatingQuantifier(br);
        if (found) return found;
      }
    }
    return null;
  }

  function auditReDoS(ast) {
    const findings = [];
    const seenKeys = new Set();

    function addFinding(key, finding) {
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      findings.push(finding);
    }

    function walk(node, insideRepeating) {
      if (!node) return;

      if (node.type === 'Quantifier') {
        const isUnbounded = node.max === Infinity;
        const isRepeating = isUnbounded || node.max > 1;

        // 1. Nested quantifiers (e.g. (a+)+, (\w+)*, (a{1,5})+)
        if (isRepeating) {
          const innerRepeat = hasRepeatingQuantifier(node.body);
          if (innerRepeat && (isUnbounded || innerRepeat.max === Infinity)) {
            addFinding(`nested:${node.start}:${innerRepeat.start}`, {
              severity: 'high',
              title: 'Nested Quantifiers (Exponential Backtracking)',
              snippet: node.raw,
              reason: `Repeating group "${node.raw}" contains another quantifier "${innerRepeat.raw}". On non-matching input, NFA engines can explore O(2ⁿ) partition paths.`,
              remediation:
                'Collapse redundant quantifiers (e.g. replace (a+)+ with a+), anchor boundaries, or separate repeated tokens with a mutually exclusive delimiter.',
            });
          }
        }

        // 2. Overlapping alternation branches inside a repeating quantifier (e.g. (a|aa)+, (\w|\d)+)
        if (isRepeating) {
          const checkAlt = (target) => {
            if (!target) return;
            if (target.type === 'Group') {
              checkAlt(target.body);
              return;
            }
            if (target.type === 'Alternation') {
              const sets = target.branches.map((b) => ({
                branch: b,
                first: firstCharSet(b),
                empty: canMatchEmpty(b),
              }));
              for (let i = 0; i < sets.length; i++) {
                if (isUnbounded && sets[i].empty) {
                  addFinding(`empty-alt:${node.start}:${i}`, {
                    severity: 'high',
                    title: 'Empty-Matching Branch Inside Unbounded Loop',
                    snippet: node.raw,
                    reason: `Branch #${i + 1} inside "${node.raw}" can match zero characters while repeated unboundedly.`,
                    remediation: 'Make each branch consume at least one mandatory character, or move the optionality outside the group.',
                  });
                }
                for (let j = i + 1; j < sets.length; j++) {
                  if (setsOverlap(sets[i].first, sets[j].first)) {
                    addFinding(`overlap-alt:${node.start}:${i}:${j}`, {
                      severity: 'high',
                      title: 'Overlapping Alternation Under Quantifier',
                      snippet: node.raw,
                      reason: `Branches "${sets[i].branch.raw || 'ε'}" and "${sets[j].branch.raw || 'ε'}" inside "${node.raw}" can match the same starting characters, causing exponential backtracking.`,
                      remediation:
                        'Factor out shared prefixes (e.g. change (a|aa)+ to a+) or ensure alternation branches start with disjoint character sets.',
                    });
                  }
                }
              }
            }
          };
          checkAlt(node.body);
        }

        walk(node.body, insideRepeating || isRepeating);
        return;
      }

      if (node.type === 'Sequence') {
        // 3. Adjacent overlapping unbounded quantifiers (e.g. .*.*, \w+\w+, \s+\s+)
        let wildcardCount = 0;
        for (let i = 0; i < node.items.length; i++) {
          const curr = node.items[i];
          if (curr.type === 'Quantifier' && curr.max === Infinity && curr.body.type === 'Dot') {
            wildcardCount++;
          }
          if (i + 1 < node.items.length) {
            const next = node.items[i + 1];
            if (
              curr.type === 'Quantifier' &&
              curr.max === Infinity &&
              next.type === 'Quantifier' &&
              next.max === Infinity
            ) {
              if (setsOverlap(firstCharSet(curr.body), firstCharSet(next.body))) {
                addFinding(`adj:${curr.start}:${next.start}`, {
                  severity: 'caution',
                  title: 'Adjacent Overlapping Unbounded Quantifiers',
                  snippet: `${curr.raw}${next.raw}`,
                  reason: `"${curr.raw}" and "${next.raw}" can consume the same characters, causing O(n²) polynomial backtracking on long non-matching strings.`,
                  remediation:
                    'Merge adjacent overlapping quantifiers or insert a non-overlapping boundary/delimiter character between them.',
                });
              }
            }
          }
          walk(curr, insideRepeating);
        }

        // 4. Multiple unbounded dot wildcards separated in same sequence (e.g. .*foo.*bar)
        if (wildcardCount >= 2) {
          addFinding(`multi-dot:${node.start}`, {
            severity: 'caution',
            title: 'Multiple Unbounded Wildcards (.* / .+)',
            snippet: node.raw.length > 44 ? node.raw.slice(0, 41) + '…' : node.raw,
            reason: `Sequence contains ${wildcardCount} unbounded dot wildcards, which can degrade to O(n²) backtracking on adversarial inputs lacking trailing anchors.`,
            remediation:
              'Replace broad .* wildcards with negated character classes (e.g. [^/]* or [^\\s]+) to bound matching linearly.',
          });
        }
        return;
      }

      if (node.type === 'Alternation') {
        node.branches.forEach((b) => walk(b, insideRepeating));
        return;
      }

      if (node.type === 'Group') {
        walk(node.body, insideRepeating);
        return;
      }

      if (node.type === 'Regex') {
        walk(node.body, false);
      }
    }

    walk(ast, false);

    const hasHigh = findings.some((f) => f.severity === 'high');
    const hasCaution = findings.some((f) => f.severity === 'caution');

    if (hasHigh) {
      return {
        level: 'high',
        label: 'HIGH RISK · ReDoS',
        complexity: 'Exponential O(2ⁿ)',
        summary: 'Catastrophic backtracking vulnerability detected. Adversarial input can freeze the JS event loop.',
        findings,
      };
    }
    if (hasCaution) {
      return {
        level: 'caution',
        label: 'CAUTION · Backtracking',
        complexity: 'Polynomial O(n²)',
        summary: 'Potential quadratic backtracking detected on long non-matching strings. Consider tightening character classes.',
        findings,
      };
    }
    return {
      level: 'safe',
      label: 'SAFE · Linear',
      complexity: 'Linear O(n)',
      summary: 'No nested quantifiers, overlapping quantifier branches, or adjacent ambiguous wildcards detected.',
      findings: [],
    };
  }

  const api = {
    parseRegex,
    explainAST,
    auditReDoS,
    RegexSyntaxError,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.RegexXRayParser = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
