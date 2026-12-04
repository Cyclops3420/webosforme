/**
 * Binary Android XML (AXML) & Resource Table (resources.arsc) Parser
 */

function readU16(b, o) {
  return b[o] | (b[o + 1] << 8);
}

function readU32(b, o) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function readStringPool(bytes, chunkOffset) {
  const stringCount = readU32(bytes, chunkOffset + 8);
  const flags = readU32(bytes, chunkOffset + 16);
  const stringsStart = readU32(bytes, chunkOffset + 20);
  const isUtf8 = (flags & 0x100) !== 0;
  const headerSize = readU16(bytes, chunkOffset + 2);
  const offsetsBase = chunkOffset + headerSize;
  const dataBase = chunkOffset + stringsStart;
  const utf8Dec = new TextDecoder("utf-8", { fatal: false });
  const utf16Dec = new TextDecoder("utf-16le", { fatal: false });
  const out = new Array(stringCount);

  for (let i = 0; i < stringCount; i++) {
    const strOff = dataBase + readU32(bytes, offsetsBase + i * 4);
    if (strOff >= bytes.length) {
      out[i] = "";
      continue;
    }
    if (isUtf8) {
      let p = strOff;
      // Skip UTF-16 char length (1 or 2 bytes)
      if ((bytes[p++] & 0x80) !== 0) p++;
      // Read UTF-8 byte length (1 or 2 bytes)
      let byteLen = bytes[p++];
      if ((byteLen & 0x80) !== 0) {
        byteLen = ((byteLen & 0x7f) << 8) | bytes[p++];
      }
      out[i] = utf8Dec.decode(bytes.subarray(p, Math.min(bytes.length, p + byteLen)));
    } else {
      let p = strOff;
      let charLen = readU16(bytes, p);
      p += 2;
      if ((charLen & 0x8000) !== 0) {
        charLen = ((charLen & 0x7fff) << 16) | readU16(bytes, p);
        p += 2;
      }
      out[i] = utf16Dec.decode(bytes.subarray(p, Math.min(bytes.length, p + charLen * 2)));
    }
  }
  return out;
}

function formatTypedValue(dataType, data, stringPool) {
  switch (dataType) {
    case 0x03: // TYPE_STRING
      return stringPool[data] ?? "";
    case 0x01: // TYPE_REFERENCE
      return `@0x${data.toString(16).padStart(8, "0")}`;
    case 0x10: // TYPE_INT_DEC
      return String(data | 0);
    case 0x11: // TYPE_INT_HEX
      return `0x${data.toString(16)}`;
    case 0x12: // TYPE_INT_BOOLEAN
      return data !== 0 ? "true" : "false";
    case 0x1c: // TYPE_INT_COLOR_ARGB8
    case 0x1d: // TYPE_INT_COLOR_RGB8
    case 0x1e: // TYPE_INT_COLOR_ARGB4
    case 0x1f: // TYPE_INT_COLOR_RGB4
      return `#${data.toString(16).padStart(8, "0")}`;
    case 0x05: {
      // TYPE_DIMENSION
      const units = ["px", "dp", "sp", "pt", "in", "mm"];
      const unit = units[data & 0xf] || "px";
      const val = (data >> 8) | 0;
      return `${val}${unit}`;
    }
    default:
      return data ? `0x${data.toString(16)}` : "";
  }
}

/**
 * Parse a binary Android XML file (AndroidManifest.xml or res/layout/*.xml)
 * into a tree of { tag, attrs, children }.
 */
export function parseBinaryXml(bytes) {
  if (!bytes || bytes.length < 16) return null;
  const fileType = readU16(bytes, 0);
  if (fileType !== 0x0003) return null;

  let offset = readU16(bytes, 2);
  let strings = [];
  let resIds = [];
  const root = { tag: "__root__", attrs: {}, children: [] };
  const stack = [root];

  while (offset + 8 <= bytes.length) {
    const chunkType = readU16(bytes, offset);
    const headerSize = readU16(bytes, offset + 2);
    const chunkSize = readU32(bytes, offset + 4);
    if (chunkSize < 8 || offset + chunkSize > bytes.length) break;

    if (chunkType === 0x0001) {
      strings = readStringPool(bytes, offset);
    } else if (chunkType === 0x0180) {
      const count = Math.floor((chunkSize - headerSize) / 4);
      resIds = new Array(count);
      for (let i = 0; i < count; i++) {
        resIds[i] = readU32(bytes, offset + headerSize + i * 4);
      }
    } else if (chunkType === 0x0102) {
      // RES_XML_START_ELEMENT_TYPE
      const nameIdx = readU32(bytes, offset + 20);
      const attrStart = readU16(bytes, offset + 24);
      const attrSize = readU16(bytes, offset + 26) || 20;
      const attrCount = readU16(bytes, offset + 28);
      const tag = strings[nameIdx] || "View";
      const attrs = {};
      let aOff = offset + 16 + attrStart;

      for (let i = 0; i < attrCount; i++) {
        if (aOff + 20 > bytes.length) break;
        const aNameIdx = readU32(bytes, aOff + 4);
        const rawIdx = readU32(bytes, aOff + 8);
        const dataType = bytes[aOff + 15];
        const data = readU32(bytes, aOff + 16);
        const aName = strings[aNameIdx] || `attr_${aNameIdx}`;
        let val = "";
        if (dataType === 0x03) {
          val = strings[data] ?? (rawIdx !== 0xffffffff ? strings[rawIdx] ?? "" : "");
        } else {
          val = formatTypedValue(dataType, data, strings);
        }
        attrs[aName] = { value: val, dataType, data, resId: resIds[aNameIdx] || 0 };
        aOff += attrSize;
      }

      const node = { tag, attrs, children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    } else if (chunkType === 0x0103) {
      if (stack.length > 1) stack.pop();
    }

    offset += chunkSize;
  }

  return root.children[0] || null;
}

/**
 * Extract structured manifest metadata from parsed AndroidManifest.xml AXML tree.
 */
export function extractManifestInfo(manifestTree) {
  if (!manifestTree) {
    return { packageName: "", appLabel: "", launchActivity: "", activities: [], permissions: [] };
  }
  const packageName = manifestTree.attrs?.package?.value || "";
  const appNode = manifestTree.children.find((c) => c.tag === "application");
  const appLabel = appNode?.attrs?.label?.value || "";
  const permissions = manifestTree.children
    .filter((c) => c.tag === "uses-permission")
    .map((c) => c.attrs?.name?.value)
    .filter(Boolean);

  const activities = [];
  let launchActivity = "";
  if (appNode) {
    for (const c of appNode.children) {
      if (c.tag === "activity" || c.tag === "activity-alias") {
        let name = c.attrs?.name?.value || c.attrs?.targetActivity?.value || "";
        if (name.startsWith(".") && packageName) name = packageName + name;
        if (name) activities.push(name);
        const isMain = c.children.some(
          (f) =>
            f.tag === "intent-filter" &&
            f.children.some((a) => a.tag === "action" && a.attrs?.name?.value === "android.intent.action.MAIN")
        );
        if (isMain && !launchActivity) launchActivity = name;
      }
    }
  }
  return { packageName, appLabel, launchActivity: launchActivity || activities[0] || "", activities, permissions };
}

/**
 * Parse resources.arsc into a lookup Map: resId (number) -> { idHex, type, name, dataType, data, value }
 */
export function parseResourcesArsc(bytes) {
  const map = new Map();
  if (!bytes || bytes.length < 16) return map;
  if (readU16(bytes, 0) !== 0x0002) return map;

  let offset = readU16(bytes, 2);
  let globalStrings = [];

  while (offset + 8 <= bytes.length) {
    const chunkType = readU16(bytes, offset);
    const headerSize = readU16(bytes, offset + 2);
    const chunkSize = readU32(bytes, offset + 4);
    if (chunkSize < 8 || offset + chunkSize > bytes.length) break;

    if (chunkType === 0x0001) {
      globalStrings = readStringPool(bytes, offset);
    } else if (chunkType === 0x0200) {
      // RES_TABLE_PACKAGE_TYPE
      const pkgId = readU32(bytes, offset + 8);
      let typeStrings = [];
      let keyStrings = [];
      let pOff = offset + headerSize;
      const pkgEnd = offset + chunkSize;
      const typeStringsRel = readU32(bytes, offset + 268);
      const keyStringsRel = readU32(bytes, offset + 276);

      if (typeStringsRel) typeStrings = readStringPool(bytes, offset + typeStringsRel);
      if (keyStringsRel) keyStrings = readStringPool(bytes, offset + keyStringsRel);

      while (pOff + 8 <= pkgEnd) {
        const subType = readU16(bytes, pOff);
        const subHdr = readU16(bytes, pOff + 2);
        const subSize = readU32(bytes, pOff + 4);
        if (subSize < 8 || pOff + subSize > pkgEnd) break;

        if (subType === 0x0201) {
          // RES_TABLE_TYPE_TYPE
          const typeId = bytes[pOff + 8];
          const entryCount = readU32(bytes, pOff + 12);
          const entriesStart = readU32(bytes, pOff + 16);
          const typeName = typeStrings[typeId - 1] || `type_${typeId}`;
          const offsetsBase = pOff + subHdr;

          for (let e = 0; e < entryCount; e++) {
            if (offsetsBase + e * 4 + 4 > pkgEnd) break;
            const eRel = readU32(bytes, offsetsBase + e * 4);
            if (eRel === 0xffffffff) continue;
            const eOff = pOff + entriesStart + eRel;
            if (eOff + 8 > pkgEnd) continue;

            const entrySize = readU16(bytes, eOff);
            const entryFlags = readU16(bytes, eOff + 2);
            const keyIdx = readU32(bytes, eOff + 4);
            const resId = ((pkgId << 24) | (typeId << 16) | e) >>> 0;
            const keyName = keyStrings[keyIdx] || `res_${e}`;

            if ((entryFlags & 0x0001) === 0 && eOff + entrySize + 8 <= pkgEnd) {
              const vOff = eOff + entrySize;
              const dataType = bytes[vOff + 3];
              const data = readU32(bytes, vOff + 4);
              const value = formatTypedValue(dataType, data, globalStrings);
              if (!map.has(resId) || dataType === 0x03) {
                map.set(resId, {
                  idHex: `0x${resId.toString(16).padStart(8, "0")}`,
                  type: typeName,
                  name: keyName,
                  dataType,
                  data,
                  value,
                });
              }
            }
          }
        }
        pOff += subSize;
      }
    }

    offset += chunkSize;
  }

  return map;
}
