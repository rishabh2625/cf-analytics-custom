(function (root) {
  'use strict';

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  /**
   * Computes standard IEEE 802.3 CRC-32 for a Uint8Array.
   * @param {Uint8Array} bytes
   * @returns {number}
   */
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  /**
   * Encodes a JS Date into MS-DOS time and date 16-bit integers.
   * @param {Date} date
   * @returns {{dosTime: number, dosDate: number}}
   */
  function toDosDateTime(date) {
    const d = date instanceof Date ? date : new Date();
    const year = Math.max(1980, Math.min(2107, d.getFullYear()));
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const hours = d.getHours();
    const minutes = d.getMinutes();
    const seconds = Math.floor(d.getSeconds() / 2);

    const dosTime = (hours << 11) | (minutes << 5) | seconds;
    const dosDate = ((year - 1980) << 9) | (month << 5) | day;
    return { dosTime, dosDate };
  }

  /**
   * Builds an uncompressed (STORE) ZIP archive byte buffer from named entries.
   * Compatible with Windows Explorer, macOS Archive Utility, and unzip.
   * @param {Array<{name: string, data: Uint8Array, mtime?: Date}>} entries
   * @returns {Uint8Array}
   */
  function buildZipBytes(entries) {
    const encoder = new TextEncoder();
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const nameBytes = encoder.encode(String(entry.name || `file_${i}`));
      const dataBytes = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data || 0);
      const crc = crc32(dataBytes);
      const { dosTime, dosDate } = toDosDateTime(entry.mtime || new Date());

      // Local file header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // signature
      lv.setUint16(4, 20, true); // version needed (2.0)
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // compression: STORE (0)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true); // compressed size
      lv.setUint32(22, dataBytes.length, true); // uncompressed size
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true); // extra length
      localHeader.set(nameBytes, 30);

      localChunks.push(localHeader, dataBytes);

      // Central directory header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true); // signature
      cv.setUint16(4, 20, true); // version made by
      cv.setUint16(6, 20, true); // version needed
      cv.setUint16(8, 0x0800, true); // UTF-8 flag
      cv.setUint16(10, 0, true); // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true); // extra length
      cv.setUint16(32, 0, true); // comment length
      cv.setUint16(34, 0, true); // disk number start
      cv.setUint16(36, 0, true); // internal attrs
      cv.setUint32(38, 0, true); // external attrs
      cv.setUint32(42, offset, true); // relative offset of local header
      centralHeader.set(nameBytes, 46);

      centralChunks.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    let centralSize = 0;
    for (let i = 0; i < centralChunks.length; i++) {
      centralSize += centralChunks[i].length;
    }

    // End of central directory record (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true); // disk number
    ev.setUint16(6, 0, true); // start disk
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true); // comment length

    const totalLen = offset + centralSize + eocd.length;
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (let i = 0; i < localChunks.length; i++) {
      result.set(localChunks[i], pos);
      pos += localChunks[i].length;
    }
    for (let i = 0; i < centralChunks.length; i++) {
      result.set(centralChunks[i], pos);
      pos += centralChunks[i].length;
    }
    result.set(eocd, pos);
    return result;
  }

  /**
   * Sanitizes a user-entered problem name into a safe cross-platform folder name.
   * @param {string} rawName
   * @param {Date} [nowDate]
   * @returns {string}
   */
  function sanitizeFolderName(rawName, nowDate = new Date()) {
    const trimmed = String(rawName || '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '');

    if (!trimmed) {
      const y = nowDate.getFullYear();
      const m = String(nowDate.getMonth() + 1).padStart(2, '0');
      const d = String(nowDate.getDate()).padStart(2, '0');
      return `cf-scratchpad-${y}-${m}-${d}`;
    }

    const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
    if (reserved.test(trimmed)) {
      return `_${trimmed}`;
    }

    return trimmed.slice(0, 80);
  }

  /**
   * Infers a clean problem folder name from the active tab URL and title.
   * Handles Codeforces problem URLs and falls back cleanly for other sites.
   * @param {string} url
   * @param {string} [tabTitle]
   * @param {Date} [nowDate]
   * @returns {string}
   */
  function detectProblemFolderName(url, tabTitle = '', nowDate = new Date()) {
    const cleanTitle = String(tabTitle || '')
      .replace(/\s*-\s*(Codeforces|AtCoder|LeetCode|CodeChef|CSES)\s*$/i, '')
      .trim();

    if (url && typeof url === 'string') {
      try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (host === 'codeforces.com' || host.endsWith('.codeforces.com')) {
          const parts = parsed.pathname.split('/').filter(Boolean);
          let contestId = '';
          let index = '';

          if (parts[0] === 'problemset' && (parts[1] === 'problem' || parts[1] === 'gymProblem') && parts[2] && parts[3]) {
            contestId = parts[2];
            index = parts[3];
          } else if ((parts[0] === 'contest' || parts[0] === 'gym') && parts[1] && parts[2] === 'problem' && parts[3]) {
            contestId = parts[1];
            index = parts[3];
          } else if (parts[0] === 'group' && parts[2] === 'contest' && parts[3] && parts[4] === 'problem' && parts[5]) {
            contestId = parts[3];
            index = parts[5];
          }

          if (contestId && index) {
            const problemCode = `${decodeURIComponent(contestId)}${decodeURIComponent(index).toUpperCase()}`;
            // Strip redundant "Problem - 1497B" or leading "B. " if present
            const genericTitle = new RegExp(`^Problem\\s*-\\s*${problemCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
            if (cleanTitle && !genericTitle.test(cleanTitle)) {
              const shortName = cleanTitle.replace(/^[A-Z]\d*\.\s*/i, '').trim();
              if (shortName) {
                return sanitizeFolderName(`${problemCode}_${shortName}`, nowDate);
              }
            }
            return sanitizeFolderName(problemCode, nowDate);
          }
        }
      } catch (_err) {
        // Ignore invalid URL and fall back to title
      }
    }

    if (cleanTitle) {
      return sanitizeFolderName(cleanTitle, nowDate);
    }

    return sanitizeFolderName('', nowDate);
  }

  /**
   * Formats the saved notes text as Markdown with an optional problem heading.
   * @param {string} problemName
   * @param {string} noteText
   * @returns {string}
   */
  function buildNoteFileContent(problemName, noteText) {
    const cleanTitle = String(problemName || '').trim();
    const body = String(noteText || '').trimEnd();
    if (!cleanTitle) {
      return body ? `${body}\n` : '';
    }
    if (!body) {
      return `# ${cleanTitle}\n`;
    }
    return `# ${cleanTitle}\n\n${body}\n`;
  }

  /**
   * Finds the tight non-transparent bounding box of an RGBA pixel buffer,
   * expanded by `padding` pixels and clamped to [0..width, 0..height].
   * Returns null if every pixel is transparent (blank canvas).
   * @param {Uint8ClampedArray|Uint8Array} rgbaData
   * @param {number} width
   * @param {number} height
   * @param {number} [padding]
   * @returns {{x: number, y: number, width: number, height: number}|null}
   */
  function computeTrimBounds(rgbaData, width, height, padding = 24) {
    if (!rgbaData || width <= 0 || height <= 0) {
      return null;
    }

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x++) {
        const alpha = rgbaData[rowOffset + x * 4 + 3];
        if (alpha > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      return null;
    }

    const pad = Math.max(0, Number(padding) || 0);
    const x = Math.max(0, minX - pad);
    const y = Math.max(0, minY - pad);
    const right = Math.min(width, maxX + 1 + pad);
    const bottom = Math.min(height, maxY + 1 + pad);

    return {
      x,
      y,
      width: right - x,
      height: bottom - y,
    };
  }

  const exported = {
    crc32,
    buildZipBytes,
    sanitizeFolderName,
    detectProblemFolderName,
    buildNoteFileContent,
    computeTrimBounds,
  };

  root.CFScratchpadUtils = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
