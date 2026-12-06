// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
//
// Two-phase (Kociemba) solver written from first principles: a cubie model
// derived from the contest's cube definition (54 facelets in U,R,F,D,L,B
// order; corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB; edges UR,UF,UL,UB,DR,DF,
// DL,DB,FR,FL,BL,BR), coordinates for orientation/slice/permutation, move
// and pruning tables generated at run time from the six basic face turns,
// then an IDA* phase 1 into the subgroup G1 (oriented cubies, slice edges
// in the slice) followed by an optimal phase 2 inside G1. Phase 1 is
// enumerated at increasing depth and every G1 state is finished optimally,
// keeping the shortest total found. Search effort is budgeted by node
// count, never by the clock, so two runs write identical bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// Facelet index of each corner/edge sticker, from the net layout:
// U1..U9, R1..R9, F1..F9, D1..D9, L1..L9, B1..B9 in string order.
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six clockwise face turns (U,R,F,D,L,B) as cubie permutations:
// newCp[to] = oldCp[cp[to]], newCo[to] = (oldCo[cp[to]] + co[to]) % 3, etc.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function solvedCubie() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function applyBasic(c, face) {
  const m = BASIC[face];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = c.cp[from]; co[to] = (c.co[from] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = c.ep[from]; eo[to] = (c.eo[from] + m.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}

// Move number m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
function applyMove(c, m) {
  const face = (m / 3) | 0;
  for (let k = 0; k <= m % 3; k++) applyBasic(c, face);
  return c;
}

function cloneCubie(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const key = s[CORNER_FACELET[i][ori]] + s[CORNER_FACELET[i][(ori + 1) % 3]] + s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.indexOf(key);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.indexOf(a + b), o = 0;
    if (j < 0) { j = EDGE_COLOR.indexOf(b + a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---- Coordinates -------------------------------------------------------

const Cnk = [];
for (let n = 0; n <= 12; n++) {
  Cnk.push(new Array(13).fill(0));
  Cnk[n][0] = 1;
  for (let k = 1; k <= n; k++) Cnk[n][k] = Cnk[n - 1][k - 1] + Cnk[n - 1][k];
}

function twistCoord(co) {
  let x = 0;
  for (let i = 6; i >= 0; i--) x = x * 3 + co[i];
  return x;
}
function flipCoord(eo) {
  let x = 0;
  for (let i = 10; i >= 0; i--) x = x * 2 + eo[i];
  return x;
}
// Rank of the 4 slice-edge positions (ep >= 8) among 12, combinatorial system.
function sliceCoord(ep) {
  let rank = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { k++; rank += Cnk[i][k]; }
  return rank;
}
function permCoord(p) {
  // Lehmer code of permutation p of 0..n-1.
  const n = p.length;
  let x = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    x = x * (n - i) + smaller;
  }
  return x;
}
function coordPerm(x, n) {
  const p = new Array(n);
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    let fact = 1;
    for (let k = 2; k <= n - 1 - i; k++) fact *= k;
    let idx = Math.floor(x / fact);
    x -= idx * fact;
    for (let v = 0; v < n; v++) if (!used[v]) { if (idx === 0) { p[i] = v; used[v] = true; break; } idx--; }
  }
  return p;
}
function cornCoord(cp) { return permCoord(cp); }
function udEdgeCoord(ep) { return permCoord(ep.slice(0, 8)); }
function slicePermCoord(ep) { return permCoord(ep.slice(8, 12).map((v) => v - 8)); }

const SOLVED_SLICE = sliceCoord(solvedCubie().ep);

// ---- Move tables (generated at run time from the basic turns) ----------

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CORN = 40320, N_EDGE = 40320, N_SPERM = 24;
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U,U2,U',D,D2,D',R2,F2,L2,B2

function buildMoveTables() {
  const twistMove = new Int32Array(N_TWIST * 18);
  const flipMove = new Int32Array(N_FLIP * 18);
  const sliceMove = new Int32Array(N_SLICE * 18);
  const cornMove = new Int32Array(N_CORN * 10);
  const edgeMove = new Int32Array(N_EDGE * 10);
  const spermMove = new Int32Array(N_SPERM * 10);

  for (let x = 0; x < N_TWIST; x++) {
    const c = solvedCubie();
    let v = x, sum = 0;
    for (let i = 0; i < 7; i++) { c.co[i] = v % 3; sum += c.co[i]; v = (v / 3) | 0; }
    c.co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) twistMove[x * 18 + m] = twistCoord(applyMove(cloneCubie(c), m).co);
  }
  for (let x = 0; x < N_FLIP; x++) {
    const c = solvedCubie();
    let sum = 0;
    for (let i = 0; i < 11; i++) { c.eo[i] = (x >> i) & 1; sum += c.eo[i]; }
    c.eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) flipMove[x * 18 + m] = flipCoord(applyMove(cloneCubie(c), m).eo);
  }
  for (let x = 0; x < N_SLICE; x++) {
    const c = solvedCubie();
    // Decode the combination: positions of slice edges.
    const pos = [];
    let r = x;
    for (let k = 4; k >= 1; k--) {
      let i = k - 1;
      while (Cnk[i + 1][k] <= r) i++;
      pos.unshift(i);
      r -= Cnk[i][k];
    }
    let s = 8, u = 0;
    for (let i = 0; i < 12; i++) c.ep[i] = pos.includes(i) ? s++ : u++;
    for (let m = 0; m < 18; m++) sliceMove[x * 18 + m] = sliceCoord(applyMove(cloneCubie(c), m).ep);
  }
  const cornMove18 = new Int32Array(N_CORN * 18);
  for (let x = 0; x < N_CORN; x++) {
    const c = solvedCubie();
    c.cp = coordPerm(x, 8);
    for (let i = 0; i < 10; i++) cornMove[x * 10 + i] = cornCoord(applyMove(cloneCubie(c), PHASE2_MOVES[i]).cp);
    for (let m = 0; m < 18; m++) cornMove18[x * 18 + m] = cornCoord(applyMove(cloneCubie(c), m).cp);
  }
  for (let x = 0; x < N_EDGE; x++) {
    const c = solvedCubie();
    const p = coordPerm(x, 8);
    for (let i = 0; i < 8; i++) c.ep[i] = p[i];
    for (let i = 0; i < 10; i++) edgeMove[x * 10 + i] = udEdgeCoord(applyMove(cloneCubie(c), PHASE2_MOVES[i]).ep);
  }
  for (let x = 0; x < N_SPERM; x++) {
    const c = solvedCubie();
    const p = coordPerm(x, 4);
    for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8;
    for (let i = 0; i < 10; i++) spermMove[x * 10 + i] = slicePermCoord(applyMove(cloneCubie(c), PHASE2_MOVES[i]).ep);
  }
  return { twistMove, flipMove, sliceMove, cornMove, cornMove18, edgeMove, spermMove };
}

// ---- Pruning tables (breadth-first distances from the solved state) ----

function buildPruning(T) {
  // Breadth-first distances over a pair of coordinates (idx = a*NB + b)
  // under nMoves moves, with typed-array frontiers.
  function bfs2(table, start, NB, moveA, moveB, nMoves) {
    let cur = new Int32Array(1 << 20), nxt = new Int32Array(1 << 20);
    let curN = 1;
    cur[0] = start;
    table[start] = 0;
    for (let d = 1; curN > 0; d++) {
      let nxtN = 0;
      for (let i = 0; i < curN; i++) {
        const idx = cur[i];
        const a = (idx / NB) | 0, b = idx % NB;
        const aBase = a * nMoves, bBase = b * nMoves;
        for (let m = 0; m < nMoves; m++) {
          const nIdx = moveA[aBase + m] * NB + moveB[bBase + m];
          if (table[nIdx] === -1) {
            table[nIdx] = d;
            if (nxtN === nxt.length) { const nb = new Int32Array(nxt.length * 2); nb.set(nxt); nxt = nb; }
            nxt[nxtN++] = nIdx;
          }
        }
      }
      const tmp = cur; cur = nxt; nxt = tmp;
      curN = nxtN;
    }
  }
  function bfs1(table, move, nMoves) {
    let cur = new Int32Array(1 << 16), nxt = new Int32Array(1 << 16);
    let curN = 1;
    cur[0] = 0;
    table[0] = 0;
    for (let d = 1; curN > 0; d++) {
      let nxtN = 0;
      for (let i = 0; i < curN; i++) {
        const base = cur[i] * nMoves;
        for (let m = 0; m < nMoves; m++) {
          const n = move[base + m];
          if (table[n] === -1) {
            table[n] = d;
            if (nxtN === nxt.length) { const nb = new Int32Array(nxt.length * 2); nb.set(nxt); nxt = nb; }
            nxt[nxtN++] = n;
          }
        }
      }
      const tmp = cur; cur = nxt; nxt = tmp;
      curN = nxtN;
    }
  }
  const prunST = new Int8Array(N_SLICE * N_TWIST).fill(-1);
  const prunSF = new Int8Array(N_SLICE * N_FLIP).fill(-1);
  const prunTF = new Int8Array(N_TWIST * N_FLIP).fill(-1);
  const prunCS = new Int8Array(N_CORN * N_SPERM).fill(-1);
  const prunES = new Int8Array(N_EDGE * N_SPERM).fill(-1);
  // Corner-permutation pattern database: fewest moves (any of 18) that solve
  // the corner permutation, ignoring orientation and edges. Admissible for
  // the total solution length.
  const cornPD = new Int8Array(N_CORN).fill(-1);
  // Corner-permutation x slice pattern database: fewest moves that solve
  // the corner permutation and place the slice edges, ignoring orientation
  // and the UD-edge permutation. Admissible for the total length.
  const cornSlicePD = new Int8Array(N_CORN * N_SLICE).fill(-1);

  // Phase 1: (slice, twist) and (slice, flip) under all 18 moves.
  bfs2(prunST, SOLVED_SLICE * N_TWIST, N_TWIST, T.sliceMove, T.twistMove, 18);
  bfs2(prunSF, SOLVED_SLICE * N_FLIP, N_FLIP, T.sliceMove, T.flipMove, 18);
  bfs2(prunTF, 0, N_FLIP, T.twistMove, T.flipMove, 18);
  // Phase 2: (corner perm, slice perm) and (UD edge perm, slice perm).
  bfs2(prunCS, 0, N_SPERM, T.cornMove, T.spermMove, 10);
  bfs2(prunES, 0, N_SPERM, T.edgeMove, T.spermMove, 10);
  bfs1(cornPD, T.cornMove18, 18);
  bfs2(cornSlicePD, SOLVED_SLICE, N_SLICE, T.cornMove18, T.sliceMove, 18);
  return { prunST, prunSF, prunTF, prunCS, prunES, cornPD, cornSlicePD };
}

// ---- Two-phase search ----------------------------------------------------

const NODE_BUDGET = 8000000; // per cube across all directions; counted nodes, never the clock

function makeSolver(T, P) {
  const h1 = (slice, twist, flip) => Math.max(P.prunST[slice * N_TWIST + twist], P.prunSF[slice * N_FLIP + flip], P.prunTF[twist * N_FLIP + flip]);
  const h2 = (corn, edge, sp) => Math.max(P.prunCS[corn * N_SPERM + sp], P.prunES[edge * N_SPERM + sp]);
  const axis = (face) => face % 3;
  const skipMove = (face, prevFace) => prevFace >= 0 && (face === prevFace || (axis(face) === axis(prevFace) && face < prevFace));

  // Optimal phase 2 for one G1 state, memoised across the whole run, with a
  // transposition table of fruitless (state, remaining-depth) pairs and a
  // per-call node cap so one hard state cannot eat the cube's budget.
  const memo2 = new Map();
  const tt2 = new Map();
  const PHASE2_CAP = 300000;
  function solvePhase2(corn, edge, sp, limit, st, cap = PHASE2_CAP) {
    const key = (corn * N_EDGE + edge) * N_SPERM + sp;
    const hit = memo2.get(key);
    if (hit) {
      if (hit.moves) return hit.moves.length <= limit ? hit.moves : null;
      if (hit.lb > limit) return null;
    }
    const lb = h2(corn, edge, sp);
    if (lb > limit) { memo2.set(key, { lb }); return null; }
    const path = [];
    let found = null, capped = false, spent = 0;
    function dfs(c, e, s, depth, maxDepth, prevFace) {
      if (found || capped) return true;
      st.nodes++;
      if (++spent > cap) { capped = true; return true; }
      if (c === 0 && e === 0 && s === 0) { found = path.slice(); return true; }
      const rem = maxDepth - depth;
      if (h2(c, e, s) > rem) return false;
      const k = (c * N_EDGE + e) * N_SPERM + s;
      if ((tt2.get(k) ?? -1) >= rem) return false;
      for (let i = 0; i < 10; i++) {
        const m = PHASE2_MOVES[i], face = (m / 3) | 0;
        if (skipMove(face, prevFace)) continue;
        path.push(m);
        if (dfs(T.cornMove[c * 10 + i], T.edgeMove[e * 10 + i], T.spermMove[s * 10 + i], depth + 1, maxDepth, face)) return true;
        path.pop();
      }
      if (!capped) tt2.set(k, rem);
      return false;
    }
    for (let d = lb; d <= limit && !capped; d++) {
      if (dfs(corn, edge, sp, 0, d, -1)) break;
    }
    if (found) { memo2.set(key, { moves: found }); return found; }
    if (!capped) memo2.set(key, { lb: limit + 1 });
    return null;
  }

  // One direction (one axis, one orientation of the cube): enumerate
  // phase-1 solutions level by level at increasing length; at each level
  // finish the G1 states in order of their phase-2 lower bound so short
  // totals land early and prune later levels. `bound` is the best total
  // known from other directions; only strictly shorter totals are kept.
  // The first level always secures a valid solution when bound is infinite
  // (its phase-2 calls run uncapped); later levels run under `budget`.
  function solveDirection(cubie, budget, bound) {
    const st = { nodes: 0, aborted: false };
    const twist0 = twistCoord(cubie.co), flip0 = flipCoord(cubie.eo), slice0 = sliceCoord(cubie.ep);
    let best = bound, bestMoves = null;
    const path = [];
    // Per-depth scratch for child ordering by phase-1 heuristic.
    const scrH = [], scrT = [], scrF = [], scrS = [], scrO = [];
    const scrCnt = [], scrSorted = [], scrC = [];
    for (let d = 0; d < 24; d++) { scrH.push(new Int8Array(18)); scrT.push(new Int32Array(18)); scrF.push(new Int32Array(18)); scrS.push(new Int32Array(18)); scrO.push(new Int8Array(18)); scrCnt.push(new Int8Array(16)); scrSorted.push(new Int8Array(18)); scrC.push(new Int32Array(18)); }

    // Edge permutation of each move, for tracking ep down the search tree.
    const epPerm18 = [];
    for (let m = 0; m < 18; m++) {
      const c = applyMove(solvedCubie(), m);
      epPerm18.push(c.ep.slice());
    }
    const scrEp = [];
    for (let d = 0; d < 24; d++) scrEp.push(new Int8Array(12));
    scrEp[0].set(cubie.ep);

    const twistMove = T.twistMove, flipMove = T.flipMove, sliceMove = T.sliceMove, cornMove18 = T.cornMove18;
    const prunST = P.prunST, prunSF = P.prunSF, prunTF = P.prunTF, cornPD = P.cornPD, cornSlicePD = P.cornSlicePD;

    // Transposition table for phase-1 enumeration: open addressing over
    // typed arrays. Key: (twist, flip, slice, corn, prevFace, remaining)
    // plus the edge permutation hash; value: shallowest depth fully
    // explored. A state revisited at a greater-or-equal depth with the
    // same remaining depth cannot yield a leaf the earlier visit missed
    // (best only shrinks), so its subtree is pruned.
    const TT_SIZE = 1 << 22, TT_MASK = TT_SIZE - 1;
    const ttKey1 = new Float64Array(TT_SIZE);
    const ttKey2 = new Float64Array(TT_SIZE);
    const ttKey3 = new Int32Array(TT_SIZE);
    const ttVal = new Int32Array(TT_SIZE);
    const ttUsed = new Uint8Array(TT_SIZE);
    let ttCount = 0;
    function ttSlot(k1, k2, k3) {
      let h = Math.imul(k1 | 0, 2654435761) ^ Math.imul((k1 / 4294967296) | 0, 40503) ^ Math.imul(k2 | 0, 2246822519) ^ Math.imul((k2 / 4294967296) | 0, 3266489917) ^ Math.imul(k3, 668265263);
      h &= TT_MASK;
      for (let probe = 0; probe < 128; probe++) {
        if (!ttUsed[h] || (ttKey1[h] === k1 && ttKey2[h] === k2 && ttKey3[h] === k3)) return h;
        h = (h + 1) & TT_MASK;
      }
      return -1;
    }

    function runLevel(d1, levelCap, p2cap) {
      const leaves = [];
      const seenLeaf = new Set();
      const levelStart = st.nodes;
      let levelAborted = false;
      (function dfs1(twist, flip, slice, corn, depth, prevFace) {
        if (levelAborted || st.aborted) return;
        st.nodes++;
        if (st.nodes > budget) { st.aborted = true; return; }
        if (st.nodes - levelStart > levelCap) { levelAborted = true; return; }
        if (depth === d1) {
          if (twist === 0 && flip === 0 && slice === SOLVED_SLICE) {
            const ep = scrEp[depth];
            let edge = 0;
            for (let i = 0; i < 8; i++) { let s = 0; for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) s++; edge = edge * (8 - i) + s; }
            let sp = 0;
            for (let i = 8; i < 12; i++) { let s = 0; for (let j = i + 1; j < 12; j++) if (ep[j] < ep[i]) s++; sp = sp * (12 - i) + s; }
            const lb2 = h2(corn, edge, sp);
            if (d1 + lb2 < best) {
              const key = (corn * N_EDGE + edge) * N_SPERM + sp;
              if (!seenLeaf.has(key)) {
                seenLeaf.add(key);
                leaves.push({ path: path.slice(), corn, edge, sp, lb2 });
              }
            }
          }
          return;
        }
        let h = prunST[slice * N_TWIST + twist];
        const hSF = prunSF[slice * N_FLIP + flip];
        if (hSF > h) h = hSF;
        const hTF = prunTF[twist * N_FLIP + flip];
        if (hTF > h) h = hTF;
        if (depth + h > d1) return;
        let hT = cornPD[corn];
        const hCS = cornSlicePD[corn * N_SLICE + slice];
        if (hCS > hT) hT = hCS;
        if (h > hT) hT = h;
        if (depth + hT >= best) return;
        const ep = scrEp[depth];
        const prevAxis = prevFace % 3;
        const tBase = twist * 18, fBase = flip * 18, sBase = slice * 18, cBase = corn * 18;
        const epNext = scrEp[depth + 1];
        for (let m = 0; m < 18; m++) {
          const face = (m / 3) | 0;
          if (face === prevFace || (prevFace >= 0 && face % 3 === prevAxis && face < prevFace)) continue;
          const perm = epPerm18[m];
          for (let to = 0; to < 12; to++) epNext[to] = ep[perm[to]];
          path.push(m);
          dfs1(twistMove[tBase + m], flipMove[fBase + m], sliceMove[sBase + m], cornMove18[cBase + m], depth + 1, face);
          path.pop();
          if (levelAborted || st.aborted) return;
        }
      })(twist0, flip0, slice0, cornCoord(cubie.cp), 0, -1);
      leaves.sort((a, b) => a.lb2 - b.lb2);
      for (const leaf of leaves) {
        if (st.nodes > budget) { st.aborted = true; break; }
        if (d1 + leaf.lb2 >= best) break;
        const p2 = solvePhase2(leaf.corn, leaf.edge, leaf.sp, best === Infinity ? 20 : best - d1 - 1, st, p2cap);
        if (p2 && d1 + p2.length < best) { best = d1 + p2.length; bestMoves = leaf.path.concat(p2); }
      }
      return leaves.length;
    }

    const lb1 = h1(slice0, twist0, flip0);

    // Secure a first valid solution by diving to the first G1 leaf at the
    // minimal phase-1 depth (IDA* that stops at the first leaf), so the
    // level enumeration below runs with a finite bound and its prune.
    if (bound === Infinity) {
      for (let d1 = lb1; !bestMoves; d1++) {
        (function dfsF(twist, flip, slice, corn, depth, prevFace) {
          if (bestMoves) return;
          st.nodes++;
          if (depth === d1) {
            if (twist === 0 && flip === 0 && slice === SOLVED_SLICE) {
              const ep = scrEp[depth];
              let edge = 0;
              for (let i = 0; i < 8; i++) { let s = 0; for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) s++; edge = edge * (8 - i) + s; }
              let sp = 0;
              for (let i = 8; i < 12; i++) { let s = 0; for (let j = i + 1; j < 12; j++) if (ep[j] < ep[i]) s++; sp = sp * (12 - i) + s; }
              const p2 = solvePhase2(corn, edge, sp, 20, st, Infinity);
              if (p2) { best = d1 + p2.length; bestMoves = path.concat(p2); }
            }
            return;
          }
          let h = prunST[slice * N_TWIST + twist];
          const hSF = prunSF[slice * N_FLIP + flip];
          if (hSF > h) h = hSF;
          const hTF = prunTF[twist * N_FLIP + flip];
          if (hTF > h) h = hTF;
          if (depth + h > d1) return;
          const prevAxis = prevFace % 3;
          const tBase = twist * 18, fBase = flip * 18, sBase = slice * 18, cBase = corn * 18;
          const ep = scrEp[depth], epNext = scrEp[depth + 1];
          for (let m = 0; m < 18; m++) {
            const face = (m / 3) | 0;
            if (face === prevFace || (prevFace >= 0 && face % 3 === prevAxis && face < prevFace)) continue;
            const perm = epPerm18[m];
            for (let to = 0; to < 12; to++) epNext[to] = ep[perm[to]];
            path.push(m);
            dfsF(twistMove[tBase + m], flipMove[fBase + m], sliceMove[sBase + m], cornMove18[cBase + m], depth + 1, face);
            path.pop();
            if (bestMoves) return;
          }
        })(twist0, flip0, slice0, cornCoord(cubie.cp), 0, -1);
      }
    }

    // Phase-1 levels of increasing length. Each level enumerates its G1
    // states and finishes them in phase-2-bound order; a per-level node
    // cap keeps one huge level from starving the deeper ones.
    for (let d1 = lb1; d1 < best && !st.aborted; d1++) {
      runLevel(d1, Math.max(1200000, ((budget - st.nodes) / 2) | 0), PHASE2_CAP);
    }
    return { moves: bestMoves, nodes: st.nodes };
  }

  function invertCubie(c) {
    const inv = solvedCubie();
    for (let i = 0; i < 8; i++) inv.cp[c.cp[i]] = i;
    for (let to = 0; to < 8; to++) inv.co[to] = (3 - c.co[inv.cp[to]]) % 3;
    for (let i = 0; i < 12; i++) inv.ep[c.ep[i]] = i;
    for (let to = 0; to < 12; to++) inv.eo[to] = c.eo[inv.ep[to]];
    return inv;
  }
  const invertMoves = (moves) => moves.slice().reverse().map((m) => ((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3)));

  // Whole-cube rotations, built from the net geometry: each facelet has a
  // 3D position and normal; a rotation permutes positions and normals, and
  // the rotation cubie records where each corner/edge cubie lands and how
  // its primary (U/D, or F/B for slice edges) sticker ends up pointing.
  // Conjugating the cube by a rotation moves the two-phase subgroup to
  // another axis (UD, FB or RL); moves map back by the same conjugation.
  function faceletGeom(idx) {
    const face = (idx / 9) | 0, n = idx % 9, row = (n / 3) | 0, col = n % 3;
    // faces U,R,F,D,L,B; positions from the net layout in the header.
    const pos = [
      [col - 1, 1, row - 1], [1, 1 - row, 1 - col], [col - 1, 1 - row, 1],
      [col - 1, -1, 1 - row], [-1, 1 - row, col - 1], [1 - col, 1 - row, -1],
    ][face];
    const normal = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]][face];
    return { pos, normal };
  }
  function rotationCubie(rot) {
    const r = solvedCubie();
    const samePos = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
    const sameVec = samePos;
    for (let j = 0; j < 8; j++) {
      const pj = faceletGeom(CORNER_FACELET[j][0]).pos;
      for (let i = 0; i < 8; i++) {
        if (samePos(rot(faceletGeom(CORNER_FACELET[i][0]).pos), pj)) {
          r.cp[j] = i;
          const nPrime = rot(faceletGeom(CORNER_FACELET[i][0]).normal);
          for (let k = 0; k < 3; k++) if (sameVec(faceletGeom(CORNER_FACELET[j][k]).normal, nPrime)) r.co[j] = k;
        }
      }
    }
    for (let j = 0; j < 12; j++) {
      const pj = faceletGeom(EDGE_FACELET[j][0]).pos;
      for (let i = 0; i < 12; i++) {
        if (samePos(rot(faceletGeom(EDGE_FACELET[i][0]).pos), pj)) {
          r.ep[j] = i;
          const nPrime = rot(faceletGeom(EDGE_FACELET[i][0]).normal);
          r.eo[j] = sameVec(faceletGeom(EDGE_FACELET[j][0]).normal, nPrime) ? 0 : 1;
        }
      }
    }
    return r;
  }
  function multiply(a, b) {
    const c = solvedCubie();
    for (let to = 0; to < 8; to++) { c.cp[to] = a.cp[b.cp[to]]; c.co[to] = (a.co[b.cp[to]] + b.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { c.ep[to] = a.ep[b.ep[to]]; c.eo[to] = (a.eo[b.ep[to]] + b.eo[to]) % 2; }
    return c;
  }
  const cubieEq = (a, b) => a.cp.every((v, i) => v === b.cp[i] && a.co[i] === b.co[i]) && a.ep.every((v, i) => v === b.ep[i] && a.eo[i] === b.eo[i]);
  function conjugation(rot) {
    const r = rotationCubie(rot);
    const rInv = invertCubie(r);
    const moveCubies = [];
    for (let m = 0; m < 18; m++) moveCubies.push(applyMove(solvedCubie(), m));
    const map = new Array(18);
    for (let m = 0; m < 18; m++) {
      const conj = multiply(multiply(r, moveCubies[m]), rInv);
      map[m] = moveCubies.findIndex((mc) => cubieEq(mc, conj));
    }
    return { r, rInv, map };
  }
  const AXES = [
    { r: solvedCubie(), rInv: solvedCubie(), map: Array.from({ length: 18 }, (_, i) => i) },
    conjugation(([x, y, z]) => [x, -z, y]), // UD axis -> FB axis
    conjugation(([x, y, z]) => [-y, x, z]), // UD axis -> RL axis
  ];

  function solveCube(cubie) {
    // Direction weights (axis, then forward/inverse): the UD axis and the
    // forward orientation historically yield the most, so they get more.
    const weights = [3, 2, 2, 1, 2, 1];
    const wSum = weights.reduce((a, b) => a + b, 0);
    let dirIdx = 0;
    let bestMoves = null, bestLen = Infinity, nodes = 0;
    const lbGlobal = Math.max(h1(sliceCoord(cubie.ep), twistCoord(cubie.co), flipCoord(cubie.eo)), P.cornSlicePD[cornCoord(cubie.cp) * N_SLICE + sliceCoord(cubie.ep)]);
    for (const ax of AXES) {
      if (bestLen <= lbGlobal) break;
      const conj = multiply(multiply(ax.rInv, cubie), ax.r);
      for (const inv of [false, true]) {
        if (bestLen <= lbGlobal) break;
        const target = inv ? invertCubie(conj) : conj;
        const res = solveDirection(target, Math.max(400000, (NODE_BUDGET * weights[dirIdx++] / wSum) | 0), bestLen);
        nodes += res.nodes;
        if (res.moves) {
          const mapped = (inv ? invertMoves(res.moves) : res.moves).map((m) => ax.map[m]);
          if (mapped.length < bestLen) { bestLen = mapped.length; bestMoves = mapped; }
        }
      }
    }
    return { moves: bestMoves, nodes };
  }

  return { solveCube };
}

// ---- Entry point ----------------------------------------------------------

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const T = buildMoveTables();
  const P = buildPruning(T);
  const solver = makeSolver(T, P);
  for (const id of readdirSync(I).sort()) {
    let text = '\n';
    try {
      const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const cubie = fromFacelets(s);
      if (cubie) {
        const { moves } = solver.solveCube(cubie);
        if (moves) {
          const check = cloneCubie(cubie);
          for (const m of moves) applyMove(check, m);
          if (isSolved(check)) text = moves.map(moveName).join(' ') + '\n';
        }
      }
    } catch (e) {
      text = '\n';
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), text);
  }
}

main();
