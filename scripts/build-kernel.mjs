import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_PATH = path.resolve(__dirname, "../public/assets/kernel.wasm");

/**
 * Minimal zero-dependency WebAssembly binary encoder for the custom WebOS microkernel.
 * Keeps Render builds instantaneous without requiring rustc/emcc.
 */
function uleb(n) {
  const out = [];
  do {
    let byte = n & 0x7f;
    n >>>= 7;
    if (n !== 0) byte |= 0x80;
    out.push(byte);
  } while (n !== 0);
  return out;
}

function sleb(n) {
  const out = [];
  let more = true;
  while (more) {
    let byte = n & 0x7f;
    n >>= 7;
    if ((n === 0 && (byte & 0x40) === 0) || (n === -1 && (byte & 0x40) !== 0)) {
      more = false;
    } else {
      byte |= 0x80;
    }
    out.push(byte);
  }
  return out;
}

function str(s) {
  const bytes = Buffer.from(s, "utf8");
  return [...uleb(bytes.length), ...bytes];
}

function section(id, payload) {
  return [id, ...uleb(payload.length), ...payload];
}

// Opcodes
const OP = {
  block: 0x02,
  loop: 0x03,
  if: 0x04,
  else: 0x05,
  end: 0x0b,
  br: 0x0c,
  br_if: 0x0d,
  return: 0x0f,
  local_get: 0x20,
  local_set: 0x21,
  local_tee: 0x22,
  i32_load: 0x28,
  i32_store: 0x36,
  i32_const: 0x41,
  i32_eqz: 0x45,
  i32_eq: 0x46,
  i32_lt_s: 0x48,
  i32_gt_s: 0x4a,
  i32_add: 0x6a,
  i32_sub: 0x6b,
  i32_mul: 0x6c,
};

const VOID = 0x40;
const I32 = 0x7f;

// Function types:
// 0: (i32) -> i32
// 1: () -> i32
const typeSection = section(1, [
  ...uleb(2),
  0x60, 1, I32, 1, I32,
  0x60, 0, 1, I32,
]);

// Function signatures:
// 0: k_init(budget_mb: i32) -> i32       [type 0]
// 1: k_alloc_pid(mem_mb: i32) -> i32     [type 0]
// 2: k_free_pid(pid: i32) -> i32         [type 0]
// 3: k_get_used_mb() -> i32              [type 1]
// 4: k_get_budget_mb() -> i32            [type 1]
// 5: k_tick() -> i32                     [type 1]
const funcSection = section(3, [...uleb(6), 0, 0, 0, 1, 1, 1]);

// Memory: 1 page (64 KiB) initial, 16 pages max
const memSection = section(5, [...uleb(1), 0x01, ...uleb(1), ...uleb(16)]);

// Exports
const exportsList = [
  [...str("memory"), 0x02, 0],
  [...str("k_init"), 0x00, 0],
  [...str("k_alloc_pid"), 0x00, 1],
  [...str("k_free_pid"), 0x00, 2],
  [...str("k_get_used_mb"), 0x00, 3],
  [...str("k_get_budget_mb"), 0x00, 4],
  [...str("k_tick"), 0x00, 5],
];
const exportSection = section(7, [
  ...uleb(exportsList.length),
  ...exportsList.flat(),
]);

function encodeFunc(locals, body) {
  const localGroups = locals.map(([count, type]) => [...uleb(count), type]).flat();
  const payload = [...uleb(locals.length), ...localGroups, ...body, OP.end];
  return [...uleb(payload.length), ...payload];
}

// 0: k_init(budget_mb) -> budget_mb
// Stores budget at 0x00, used=0 at 0x04, tick=0 at 0x08, next_pid=1 at 0x0C, clears 64 slots at 0x100
const fnInit = encodeFunc([[1, I32]], [
  // [0x00] = budget_mb
  OP.i32_const, 0, OP.local_get, 0, OP.i32_store, 2, 0,
  // [0x04] = 0 (used_mb)
  OP.i32_const, 4, OP.i32_const, 0, OP.i32_store, 2, 0,
  // [0x08] = 0 (tick)
  OP.i32_const, 8, OP.i32_const, 0, OP.i32_store, 2, 0,
  // [0x0C] = 1 (next_pid)
  OP.i32_const, 12, OP.i32_const, 1, OP.i32_store, 2, 0,
  // local 1 = i = 0
  OP.i32_const, 0, OP.local_set, 1,
  OP.loop, VOID,
    // addr = 256 + i * 8
    OP.i32_const, ...sleb(256),
    OP.local_get, 1, OP.i32_const, 8, OP.i32_mul, OP.i32_add,
    OP.i32_const, 0, OP.i32_store, 2, 0,
    // i++
    OP.local_get, 1, OP.i32_const, 1, OP.i32_add, OP.local_tee, 1,
    OP.i32_const, ...sleb(64), OP.i32_lt_s,
    OP.br_if, 0,
  OP.end,
  OP.local_get, 0,
]);

// 1: k_alloc_pid(mem_mb) -> pid or -1
// locals: 1=i, 2=addr, 3=pid, 4=used, 5=budget
const fnAllocPid = encodeFunc([[5, I32]], [
  // used = [0x04], budget = [0x00]
  OP.i32_const, 4, OP.i32_load, 2, 0, OP.local_set, 4,
  OP.i32_const, 0, OP.i32_load, 2, 0, OP.local_set, 5,
  // if (used + mem_mb > budget) return -1
  OP.local_get, 4, OP.local_get, 0, OP.i32_add,
  OP.local_get, 5, OP.i32_gt_s,
  OP.if, VOID,
    OP.i32_const, ...sleb(-1), OP.return,
  OP.end,
  // scan 64 slots for pid == 0
  OP.i32_const, 0, OP.local_set, 1,
  OP.loop, VOID,
    OP.i32_const, ...sleb(256),
    OP.local_get, 1, OP.i32_const, 8, OP.i32_mul, OP.i32_add,
    OP.local_tee, 2,
    OP.i32_load, 2, 0,
    OP.i32_eqz,
    OP.if, VOID,
      // pid = [0x0C]; [0x0C] = pid + 1
      OP.i32_const, 12, OP.i32_load, 2, 0, OP.local_tee, 3,
      OP.i32_const, 12,
      OP.local_get, 3, OP.i32_const, 1, OP.i32_add,
      OP.i32_store, 2, 0,
      // [addr] = pid
      OP.local_get, 2, OP.local_get, 3, OP.i32_store, 2, 0,
      // [addr + 4] = mem_mb
      OP.local_get, 2, OP.i32_const, 4, OP.i32_add,
      OP.local_get, 0, OP.i32_store, 2, 0,
      // [0x04] = used + mem_mb
      OP.i32_const, 4, OP.local_get, 4, OP.local_get, 0, OP.i32_add, OP.i32_store, 2, 0,
      OP.local_get, 3, OP.return,
    OP.end,
    OP.local_get, 1, OP.i32_const, 1, OP.i32_add, OP.local_tee, 1,
    OP.i32_const, ...sleb(64), OP.i32_lt_s,
    OP.br_if, 0,
  OP.end,
  OP.i32_const, ...sleb(-1),
]);

// 2: k_free_pid(pid) -> 1 or 0
// locals: 1=i, 2=addr, 3=mem_mb
const fnFreePid = encodeFunc([[3, I32]], [
  OP.local_get, 0, OP.i32_eqz,
  OP.if, VOID,
    OP.i32_const, 0, OP.return,
  OP.end,
  OP.i32_const, 0, OP.local_set, 1,
  OP.loop, VOID,
    OP.i32_const, ...sleb(256),
    OP.local_get, 1, OP.i32_const, 8, OP.i32_mul, OP.i32_add,
    OP.local_tee, 2,
    OP.i32_load, 2, 0,
    OP.local_get, 0, OP.i32_eq,
    OP.if, VOID,
      // mem_mb = [addr + 4]
      OP.local_get, 2, OP.i32_const, 4, OP.i32_add, OP.i32_load, 2, 0, OP.local_set, 3,
      // [addr] = 0, [addr + 4] = 0
      OP.local_get, 2, OP.i32_const, 0, OP.i32_store, 2, 0,
      OP.local_get, 2, OP.i32_const, 4, OP.i32_add, OP.i32_const, 0, OP.i32_store, 2, 0,
      // [0x04] = [0x04] - mem_mb
      OP.i32_const, 4,
      OP.i32_const, 4, OP.i32_load, 2, 0,
      OP.local_get, 3, OP.i32_sub,
      OP.i32_store, 2, 0,
      OP.i32_const, 1, OP.return,
    OP.end,
    OP.local_get, 1, OP.i32_const, 1, OP.i32_add, OP.local_tee, 1,
    OP.i32_const, ...sleb(64), OP.i32_lt_s,
    OP.br_if, 0,
  OP.end,
  OP.i32_const, 0,
]);

// 3: k_get_used_mb() -> i32
const fnGetUsed = encodeFunc([], [OP.i32_const, 4, OP.i32_load, 2, 0]);

// 4: k_get_budget_mb() -> i32
const fnGetBudget = encodeFunc([], [OP.i32_const, 0, OP.i32_load, 2, 0]);

// 5: k_tick() -> i32 (increments [0x08] and returns it)
const fnTick = encodeFunc([[1, I32]], [
  OP.i32_const, 8, OP.i32_load, 2, 0, OP.i32_const, 1, OP.i32_add, OP.local_set, 0,
  OP.i32_const, 8, OP.local_get, 0, OP.i32_store, 2, 0,
  OP.local_get, 0,
]);

const codeSection = section(10, [
  ...uleb(6),
  ...fnInit,
  ...fnAllocPid,
  ...fnFreePid,
  ...fnGetUsed,
  ...fnGetBudget,
  ...fnTick,
]);

const wasmBytes = Uint8Array.from([
  0x00, 0x61, 0x73, 0x6d, // \0asm
  0x01, 0x00, 0x00, 0x00, // version 1
  ...typeSection,
  ...funcSection,
  ...memSection,
  ...exportSection,
  ...codeSection,
]);

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, wasmBytes);

// Self-verify the emitted Wasm module in Node
const mod = await WebAssembly.compile(wasmBytes);
const inst = await WebAssembly.instantiate(mod);
const { k_init, k_alloc_pid, k_free_pid, k_get_used_mb, k_get_budget_mb, k_tick } = inst.exports;

k_init(1200);
const pid1 = k_alloc_pid(256);
const pid2 = k_alloc_pid(128);
const usedBefore = k_get_used_mb();
k_free_pid(pid1);
const usedAfter = k_get_used_mb();
const tick = k_tick();

if (k_get_budget_mb() !== 1200 || pid1 !== 1 || pid2 !== 2 || usedBefore !== 384 || usedAfter !== 128 || tick !== 1) {
  throw new Error("Wasm microkernel self-test failed!");
}

console.log(`[build-kernel] Emitted & verified ${OUT_PATH} (${wasmBytes.length} bytes)`);
