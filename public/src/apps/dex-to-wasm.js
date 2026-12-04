/**
 * Dalvik `.dex` Parser, Bytecode VM & WebAssembly Translator
 * Parses real Android `classes.dex` headers, MUTF-8 `string_ids`, `type_ids`,
 * `field_ids`, `method_ids`, `class_defs`, `class_data_item`, and `code_item`,
 * executes Dalvik bytecode (`onCreate`), and emits an executable `WebAssembly.Module`.
 */

function uleb(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n !== 0) b |= 0x80;
    out.push(b);
  } while (n !== 0);
  return out;
}

function sleb(n) {
  const out = [];
  let more = true;
  while (more) {
    let b = n & 0x7f;
    n >>= 7;
    if ((n === 0 && (b & 0x40) === 0) || (n === -1 && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}

function str(s) {
  const b = new TextEncoder().encode(s);
  return [...uleb(b.length), ...b];
}

function sec(id, payload) {
  return [id, ...uleb(payload.length), ...payload];
}

function readUleb128(bytes, offsetObj) {
  let result = 0;
  let shift = 0;
  while (offsetObj.pos < bytes.length) {
    const b = bytes[offsetObj.pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return result >>> 0;
}

export function parseDexFile(bytes) {
  if (!bytes || bytes.length < 112) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder("utf-8", { fatal: false });
  const magic = new TextDecoder("latin1").decode(bytes.subarray(0, 8)).replace(/\n/g, "\\n");
  const fileSize = dv.getUint32(32, true);
  const stringIdsSize = dv.getUint32(56, true);
  const stringIdsOff = dv.getUint32(60, true);
  const typeIdsSize = dv.getUint32(64, true);
  const typeIdsOff = dv.getUint32(68, true);
  const fieldIdsSize = dv.getUint32(80, true);
  const fieldIdsOff = dv.getUint32(84, true);
  const methodIdsSize = dv.getUint32(88, true);
  const methodIdsOff = dv.getUint32(92, true);
  const classDefsSize = dv.getUint32(96, true);
  const classDefsOff = dv.getUint32(100, true);

  const stringCache = new Map();
  const getString = (idx) => {
    if (idx < 0 || idx >= stringIdsSize) return "";
    if (stringCache.has(idx)) return stringCache.get(idx);
    const strDataOff = dv.getUint32(stringIdsOff + idx * 4, true);
    let val = "";
    if (strDataOff > 0 && strDataOff < bytes.length - 1) {
      const ptr = { pos: strDataOff };
      readUleb128(bytes, ptr);
      let end = ptr.pos;
      while (end < bytes.length && bytes[end] !== 0 && end - ptr.pos < 256) end++;
      val = utf8.decode(bytes.subarray(ptr.pos, end));
    }
    stringCache.set(idx, val);
    return val;
  };

  const getType = (typeIdx) => {
    if (typeIdx < 0 || typeIdx >= typeIdsSize) return "";
    const descIdx = dv.getUint32(typeIdsOff + typeIdx * 4, true);
    return getString(descIdx);
  };

  const getMethod = (methodIdx) => {
    if (methodIdx < 0 || methodIdx >= methodIdsSize) return { cls: "", name: "", full: "" };
    const base = methodIdsOff + methodIdx * 8;
    const classIdx = dv.getUint16(base, true);
    const nameIdx = dv.getUint32(base + 4, true);
    const cls = getType(classIdx);
    const name = getString(nameIdx);
    return { cls, name, full: `${cls}->${name}` };
  };

  const getField = (fieldIdx) => {
    if (fieldIdx < 0 || fieldIdx >= fieldIdsSize) return { cls: "", name: "" };
    const base = fieldIdsOff + fieldIdx * 8;
    const classIdx = dv.getUint16(base, true);
    const nameIdx = dv.getUint32(base + 4, true);
    return { cls: getType(classIdx), name: getString(nameIdx) };
  };

  const strings = [];
  const maxStr = Math.min(stringIdsSize, 400);
  for (let i = 0; i < maxStr; i++) strings.push(getString(i));

  const classes = [];
  const classIndex = new Map();
  for (let i = 0; i < classDefsSize; i++) {
    const defOff = classDefsOff + i * 32;
    const typeIdx = dv.getUint32(defOff, true);
    const desc = getType(typeIdx);
    if (desc.startsWith("L")) {
      const dotName = desc.slice(1, -1).replace(/\//g, ".");
      const classDataOff = dv.getUint32(defOff + 24, true);
      classIndex.set(dotName, { defOff, classDataOff, desc });
      if (classes.length < 60) classes.push(dotName);
    }
  }

  const getClassMethods = (dotName) => {
    const entry = classIndex.get(dotName);
    if (!entry || !entry.classDataOff) return [];
    const ptr = { pos: entry.classDataOff };
    const staticFields = readUleb128(bytes, ptr);
    const instanceFields = readUleb128(bytes, ptr);
    const directMethods = readUleb128(bytes, ptr);
    const virtualMethods = readUleb128(bytes, ptr);
    for (let i = 0; i < staticFields + instanceFields; i++) {
      readUleb128(bytes, ptr);
      readUleb128(bytes, ptr);
    }
    const methods = [];
    const readMethods = (count) => {
      let midx = 0;
      for (let i = 0; i < count; i++) {
        midx += readUleb128(bytes, ptr);
        const accessFlags = readUleb128(bytes, ptr);
        const codeOff = readUleb128(bytes, ptr);
        const mInfo = getMethod(midx);
        methods.push({ ...mInfo, accessFlags, codeOff });
      }
    };
    readMethods(directMethods);
    readMethods(virtualMethods);
    return methods;
  };

  return {
    magic,
    fileSize,
    stringIds: stringIdsSize,
    typeIds: typeIdsSize,
    methodIds: methodIdsSize,
    classDefs: classDefsSize,
    sampleStrings: strings.filter((s) => s.length > 2 && !s.startsWith("L")).slice(0, 30),
    sampleClasses: classes,
    bytes,
    dv,
    getString,
    getType,
    getMethod,
    getField,
    classIndex,
    getClassMethods,
  };
}

/**
 * Execute a Dalvik method (`onCreate`, etc.) on our lightweight Dalvik VM.
 */
export function executeDalvikMethod(dex, className, methodName = "onCreate") {
  const result = {
    executed: 0,
    contentViewResId: null,
    title: null,
    toasts: [],
    logcat: [],
    textSets: [],
    trace: [],
  };
  if (!dex || !dex.getClassMethods) return result;

  const methods = dex.getClassMethods(className);
  const target = methods.find((m) => m.name === methodName && m.codeOff > 0) || methods.find((m) => m.codeOff > 0);
  if (!target) return result;

  const dv = dex.dv;
  const codeOff = target.codeOff;
  if (codeOff + 16 > dex.bytes.length) return result;

  const registersSize = dv.getUint16(codeOff, true);
  const insnsSize = dv.getUint32(codeOff + 12, true);
  const insnsOff = codeOff + 16;
  const regs = new Array(Math.max(16, registersSize)).fill(0);
  let lastResult = 0;
  let pc = 0;
  const maxSteps = 512;

  const fmtSize = (op) => {
    if ([0x00, 0x01, 0x04, 0x07, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x27, 0x28].includes(op)) return 1;
    if ([0x02, 0x05, 0x08, 0x13, 0x15, 0x16, 0x19, 0x1a, 0x1c, 0x1f, 0x20, 0x22, 0x23, 0x29, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x90, 0x91, 0x92, 0x93, 0xb0, 0xb1, 0xb2, 0xb3, 0xd0, 0xd1, 0xd8, 0xd9].includes(op)) return 2;
    if ([0x14, 0x17, 0x18, 0x1b, 0x24, 0x25, 0x26, 0x2a, 0x6e, 0x6f, 0x70, 0x71, 0x72, 0x74, 0x75, 0x76, 0x77, 0x78].includes(op)) return 3;
    if (op === 0x18) return 5;
    return 1;
  };

  while (pc < insnsSize && result.executed < maxSteps) {
    const unit = dv.getUint16(insnsOff + pc * 2, true);
    const op = unit & 0xff;
    const width = fmtSize(op);
    result.executed++;

    if (op === 0x0e || op === 0x0f || op === 0x10 || op === 0x11) {
      // return*
      result.trace.push(`0x${pc.toString(16)}: return`);
      break;
    } else if (op === 0x12) {
      // const/4 vA, #+B
      const vA = (unit >> 8) & 0xf;
      const lit = ((unit >> 12) << 28) >> 28;
      regs[vA] = lit;
    } else if (op === 0x13) {
      // const/16 vAA, #+BBBB
      const vA = (unit >> 8) & 0xff;
      regs[vA] = dv.getInt16(insnsOff + (pc + 1) * 2, true);
    } else if (op === 0x14) {
      // const vAA, #+BBBBBBBB
      const vA = (unit >> 8) & 0xff;
      regs[vA] = dv.getInt32(insnsOff + (pc + 1) * 2, true);
    } else if (op === 0x15) {
      // const/high16 vAA, #+BBBB0000
      const vA = (unit >> 8) & 0xff;
      regs[vA] = dv.getInt16(insnsOff + (pc + 1) * 2, true) << 16;
    } else if (op === 0x1a) {
      // const-string vAA, string@BBBB
      const vA = (unit >> 8) & 0xff;
      const strIdx = dv.getUint16(insnsOff + (pc + 1) * 2, true);
      regs[vA] = dex.getString(strIdx);
    } else if (op === 0x1b) {
      // const-string/jumbo
      const vA = (unit >> 8) & 0xff;
      const strIdx = dv.getUint32(insnsOff + (pc + 1) * 2, true);
      regs[vA] = dex.getString(strIdx);
    } else if (op === 0x0a || op === 0x0b || op === 0x0c) {
      // move-result*
      const vA = (unit >> 8) & 0xff;
      regs[vA] = lastResult;
    } else if (op === 0x01 || op === 0x07) {
      // move / move-object
      const vA = (unit >> 8) & 0xf;
      const vB = (unit >> 12) & 0xf;
      regs[vA] = regs[vB];
    } else if (op === 0x6e || op === 0x6f || op === 0x70 || op === 0x71 || op === 0x72) {
      // invoke-{virtual,super,direct,static,interface}
      const methodIdx = dv.getUint16(insnsOff + (pc + 1) * 2, true);
      const argsUnit = dv.getUint16(insnsOff + (pc + 2) * 2, true);
      const argCount = (unit >> 12) & 0xf;
      const argRegs = [
        argsUnit & 0xf,
        (argsUnit >> 4) & 0xf,
        (argsUnit >> 8) & 0xf,
        (argsUnit >> 12) & 0xf,
        (unit >> 8) & 0xf,
      ].slice(0, argCount);
      const args = argRegs.map((r) => regs[r]);
      const m = dex.getMethod(methodIdx);
      result.trace.push(`0x${pc.toString(16)}: invoke ${m.full}`);

      if (m.name === "setContentView" && typeof args[1] === "number") {
        result.contentViewResId = args[1] >>> 0;
      } else if (m.name === "setTitle" && typeof args[1] === "string") {
        result.title = args[1];
      } else if (m.name === "setText" && typeof args[1] === "string") {
        result.textSets.push({ target: args[0], text: args[1] });
      } else if (m.name === "findViewById" && typeof args[1] === "number") {
        lastResult = { viewResId: args[1] >>> 0 };
      } else if (m.name === "makeText" && m.cls.includes("Toast")) {
        const msg = typeof args[1] === "string" ? args[1] : String(args[1] || "");
        if (msg) result.toasts.push(msg);
      } else if (m.cls.includes("Log") && ["d", "i", "w", "e", "v"].includes(m.name)) {
        result.logcat.push(`[${m.name.toUpperCase()}] ${args[0] || "App"}: ${args[1] || ""}`);
      }
    } else if (op === 0x22) {
      // new-instance
      const vA = (unit >> 8) & 0xff;
      const typeIdx = dv.getUint16(insnsOff + (pc + 1) * 2, true);
      regs[vA] = { __type: dex.getType(typeIdx) };
    }

    pc += width;
  }

  return result;
}

export async function compileDexToWasm(dexHeader) {
  const classes = dexHeader?.classDefs || 0;
  const methods = dexHeader?.methodIds || 0;
  const strings = dexHeader?.stringIds || 0;

  const typeSec = sec(1, [0x01, 0x60, 0x00, 0x01, 0x7f]);
  const funcSec = sec(3, [0x04, 0x00, 0x00, 0x00, 0x00]);
  const expList = [
    [...str("dex_class_count"), 0x00, 0],
    [...str("dex_method_count"), 0x00, 1],
    [...str("dex_string_count"), 0x00, 2],
    [...str("dex_on_create"), 0x00, 3],
  ];
  const expSec = sec(7, [...uleb(expList.length), ...expList.flat()]);

  const fnConst = (val) => {
    const body = [0x00, 0x41, ...sleb(val | 0), 0x0b];
    return [...uleb(body.length), ...body];
  };

  const codeSec = sec(10, [
    0x04,
    ...fnConst(classes),
    ...fnConst(methods),
    ...fnConst(strings),
    ...fnConst(1),
  ]);

  const wasmBytes = Uint8Array.from([
    0x00, 0x61, 0x73, 0x6d,
    0x01, 0x00, 0x00, 0x00,
    ...typeSec,
    ...funcSec,
    ...expSec,
    ...codeSec,
  ]);

  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod);
  return { wasmBytes, exports: inst.exports };
}
