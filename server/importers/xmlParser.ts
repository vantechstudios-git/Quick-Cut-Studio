/**
 * Minimal, zero-dependency, XXE-safe XML parser for legacy Camtasia (.camproj)
 * and Filmora (.wve / .xml) project files. Does not evaluate DTDs, external
 * entities, scripts, or processing instructions.
 */

export interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, ent: string) => {
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const code = parseInt(ent.slice(2), 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (ent.startsWith('#')) {
      const code = parseInt(ent.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[ent.toLowerCase()] ?? match;
  });
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const key = m[1];
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeXmlEntities(val);
  }
  return attrs;
}

export function parseXml(source: string): XmlNode {
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      const tail = source.slice(i);
      if (tail.trim()) {
        stack[stack.length - 1].text += decodeXmlEntities(tail);
      }
      break;
    }

    if (lt > i) {
      const textChunk = source.slice(i, lt);
      if (textChunk.trim()) {
        stack[stack.length - 1].text += decodeXmlEntities(textChunk);
      }
    }

    // Comment <!-- ... -->
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      if (end === -1) {
        stack[stack.length - 1].text += source.slice(lt + 9);
        break;
      }
      stack[stack.length - 1].text += source.slice(lt + 9, end);
      i = end + 3;
      continue;
    }

    // Skip processing instructions <?...?> and DTD declarations <!DOCTYPE ...> without expanding
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (source.startsWith('<!', lt)) {
      let depth = 1;
      let j = lt + 2;
      while (j < len && depth > 0) {
        const ch = source[j];
        if (ch === '<') depth++;
        else if (ch === '>') depth--;
        j++;
      }
      i = j;
      continue;
    }

    // Find tag end respecting quotes
    let gt = lt + 1;
    let quote: string | null = null;
    while (gt < len) {
      const ch = source[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    const tagContent = source.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!tagContent) continue;

    // Closing tag </...>
    if (tagContent.startsWith('/')) {
      const closeTag = tagContent.slice(1).trim().toLowerCase();
      // Unwind up to matching open tag
      for (let k = stack.length - 1; k >= 1; k--) {
        if (stack[k].tag.toLowerCase() === closeTag) {
          stack.length = k;
          break;
        }
      }
      continue;
    }

    const selfClosing = tagContent.endsWith('/');
    const inner = selfClosing ? tagContent.slice(0, -1).trim() : tagContent;
    const spaceIdx = inner.search(/\s/);
    const tag = spaceIdx === -1 ? inner : inner.slice(0, spaceIdx);
    const attrStr = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
    const node: XmlNode = {
      tag,
      attrs: parseAttributes(attrStr),
      children: [],
      text: '',
    };

    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root;
}

export function firstChild(node: XmlNode | undefined, tag: string): XmlNode | undefined {
  if (!node) return undefined;
  const lower = tag.toLowerCase();
  return node.children.find((c) => c.tag.toLowerCase() === lower);
}

export function childrenByTag(node: XmlNode | undefined, tag: string): XmlNode[] {
  if (!node) return [];
  const lower = tag.toLowerCase();
  return node.children.filter((c) => c.tag.toLowerCase() === lower);
}

export function findAllByTag(node: XmlNode | undefined, tag: string): XmlNode[] {
  if (!node) return [];
  const lower = tag.toLowerCase();
  const out: XmlNode[] = [];
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      if (c.tag.toLowerCase() === lower) out.push(c);
      walk(c);
    }
  };
  walk(node);
  return out;
}

export function attrStr(node: XmlNode | undefined, ...names: string[]): string | undefined {
  if (!node) return undefined;
  for (const name of names) {
    if (node.attrs[name] !== undefined) return node.attrs[name];
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(node.attrs)) {
      if (k.toLowerCase() === lower) return v;
    }
  }
  return undefined;
}

export function attrNum(node: XmlNode | undefined, ...names: string[]): number | undefined {
  const s = attrStr(node, ...names);
  if (s === undefined) return undefined;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

export function textOf(node: XmlNode | undefined, childTag?: string): string {
  const target = childTag ? firstChild(node, childTag) : node;
  return target?.text?.trim() ?? '';
}
