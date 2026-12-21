/* Import only the main document text into an editable persona draft. */
(function (g) {
  'use strict';
  const documentPath = 'word/document.xml', xmlLimit = 2 * 1024 * 1024, textLimit = 30000;
  const invalid = () => { throw new Error('不是有效或受支持的 DOCX 文档'); };
  function documentEntry(data) {
    const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const u16 = p => d.getUint16(p, true), u32 = p => d.getUint32(p, true);
    const searchStart = Math.max(0, data.length - 65557);
    let end = data.length - 22;
    for (; end >= searchStart; end--) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === data.length) break;
    }
    if (end < searchStart || u16(end + 4) || u16(end + 6) ||
        u16(end + 8) !== u16(end + 10) || u16(end + 10) > 1024) invalid();
    const count = u16(end + 10), start = u32(end + 16);
    if (start > end || start + u32(end + 12) !== end) invalid();
    const same = (offset, length, name) => length === name.length &&
      Array.from(name).every((c, index) => data[offset + index] === c.charCodeAt(0));
    let target, contentTypes = false, p = start;
    for (let i = 0; i < count; i++) {
      if (p + 46 > end || u32(p) !== 0x02014b50) invalid();
      const length = u16(p + 28), next = p + 46 + length + u16(p + 30) + u16(p + 32);
      if (next > end) invalid();
      if (same(p + 46, length, '[Content_Types].xml')) contentTypes = true;
      if (same(p + 46, length, documentPath)) {
        if (target || u16(p + 34)) invalid();
        const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16);
        const packed = u32(p + 20), raw = u32(p + 24), header = u32(p + 42);
        if ((flags & 0x2041) || ![0, 8].includes(method) || !raw || raw > xmlLimit ||
            !packed || header + 30 > start || u32(header) !== 0x04034b50 ||
            u16(header + 6) !== flags || u16(header + 8) !== method) invalid();
        const nameSize = u16(header + 26), begin = header + 30 + nameSize + u16(header + 28);
        if (begin > start || !same(header + 30, nameSize, documentPath) || begin + packed > start) invalid();
        target = { method, crc, raw, payload:data.subarray(begin, begin + packed) };
      }
      p = next;
    }
    if (!contentTypes || !target || p !== end) invalid();
    return target;
  }
  async function restore(entry) {
    if (entry.method === 0) {
      if (entry.payload.length !== entry.raw) invalid();
      return entry.payload;
    }
    let stream;
    try { stream = new DecompressionStream('deflate-raw'); }
    catch (_) { throw new Error('当前浏览器暂不支持读取 DOCX；可复制正文到人设栏'); }
    let read = 0, written = 0;
    const output = new Uint8Array(entry.raw);
    const input = new ReadableStream({ pull(controller) {
      if (read === entry.payload.length) { controller.close(); return; }
      const end = Math.min(entry.payload.length, read + 1024);
      controller.enqueue(entry.payload.subarray(read, end));
      read = end;
    }});
    const reader = input.pipeThrough(stream).getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (written + value.length > entry.raw) invalid();
        output.set(value, written);
        written += value.length;
      }
      if (written !== entry.raw) invalid();
      return output;
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }
  function checksum(bytes) {
    let crc = 0xffffffff;
    for (const value of bytes) {
      crc ^= value;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function textOf(bytes) {
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' :
      bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    const xml = new TextDecoder(encoding, { fatal:true }).decode(bytes);
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet\b/i.test(xml)) invalid();
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const root = doc.documentElement, ns = root?.namespaceURI;
    if (root?.localName !== 'document' ||
        !['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(ns)) invalid();
    const body = Array.from(root.children).find(n => n.namespaceURI === ns && n.localName === 'body');
    if (!body) invalid();
    const ignored = new Set(['del','moveFrom','txbxContent','drawing','pict','object','altChunk']);
    const paragraphs = [];
    let previousParagraph = null, length = 0;
    const walk = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      let depth = 0, parentParagraph = null, omit = false;
      for (let parent = node; parent && parent !== body; parent = parent.parentElement) {
        if (++depth > 128) invalid();
        if (parent.namespaceURI === ns && ignored.has(parent.localName)) omit = true;
        if (!parentParagraph && parent.namespaceURI === ns && parent.localName === 'p') parentParagraph = parent;
      }
      if (omit || node.namespaceURI !== ns || !parentParagraph) continue;
      if (previousParagraph !== parentParagraph) {
        if (paragraphs.length) length++;
        paragraphs.push([]);
        previousParagraph = parentParagraph;
      }
      const text = node.localName === 't' ? node.textContent : node.localName === 'tab' ? '\t' :
        ['br','cr'].includes(node.localName) ? '\n' : '';
      length += text.length;
      if (length > textLimit) throw new Error('人设超过 30,000 字，已保留原内容');
      if (text) paragraphs.at(-1).push(text);
    }
    const result = paragraphs.map(parts => parts.join('')).join('\n');
    if (!result.trim()) throw new Error('文档没有可导入的正文');
    return result;
  }
  g.MaoPersonaDocx = Object.freeze({ async read(file) {
    if (!file || !/\.docx$/i.test(file.name) || file.size < 22) invalid();
    if (file.size > 8 * 1024 * 1024) throw new Error('DOCX 超过 8 MB，已保留原内容');
    const entry = documentEntry(new Uint8Array(await file.arrayBuffer()));
    const bytes = await restore(entry);
    if (checksum(bytes) !== entry.crc) invalid();
    return textOf(bytes);
  }});
})(window);
