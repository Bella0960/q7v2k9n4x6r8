// Counting contract for removing the duplicate work between the early
// dedicated gates (1-48) and gate 49's full discovery.
//
// Today 63 *.test.mjs files run in an early gate and again inside gate 49
// (75 executions; full inventory is 574 files, historical floor 3952 tests
// over the 552 baseline files, >=3974 with newer files at floor 1).
// This module is the machine-checked contract that makes removing the
// second run safe: every inventory file must be accounted exactly once
// across (earlier-gate ledger rows + gate49 shard rows), each file's test
// count must meet its historical floor, and the aggregate must meet the
// 3952 baseline. A missing file, a duplicated file, a shrunk count or a
// short aggregate is a hard failure, never a pass.
//
// Wiring note: the formal path may only use this once the trusted
// controller supplies the earlier-gate ledger for the same candidate/run
// (same binding discipline as the shard receipts). Until then gate 49
// keeps running the full inventory unchanged; this contract plus its
// negative tests are the接入准备, not a silent coverage change.
import assert from 'node:assert/strict';
import {fileId} from './qa-gate49-proof.mjs';

export const BASELINE_TESTS = 3952;

export function dedupSplit(inventory, earlierFiles) {
  assert.ok(Array.isArray(inventory) && inventory.length > 0);
  assert.equal(new Set(inventory).size, inventory.length, 'inventory has duplicates');
  const inv = new Set(inventory);
  const earlier = [...new Set(earlierFiles)].filter(f => inv.has(f)).sort();
  const earlierSet = new Set(earlier);
  const gate49 = inventory.filter(f => !earlierSet.has(f)).sort();
  assert.equal(earlier.length + gate49.length, inventory.length);
  return {earlier, gate49};
}

// rows: [{file, tests}] final counts from each side. Both sides together
// must cover the inventory exactly once at or above historical floors.
export function validateDedupCoverage({inventory, minimumCounts, earlierRows, gate49Rows, baselineTests = BASELINE_TESTS}) {
  const seen = new Map();
  for (const [side, rows] of [['earlier', earlierRows], ['gate49', gate49Rows]]) {
    assert.ok(Array.isArray(rows), side + ' rows missing');
    for (const row of rows) {
      assert.ok(row && typeof row.file === 'string' && Number.isSafeInteger(row.tests) && row.tests > 0,
        side + ' row malformed');
      assert.ok(!seen.has(row.file), 'file counted twice: ' + row.file);
      seen.set(row.file, row.tests);
    }
  }
  assert.deepEqual([...seen.keys()].sort(), [...inventory].sort(),
    'coverage must equal inventory exactly: no missing, no extra files');
  let total = 0;
  for (const file of inventory) {
    const floor = minimumCounts[fileId(file)] ?? 1;
    assert.ok(seen.get(file) >= floor, 'historical floor not met: ' + file);
    total += seen.get(file);
  }
  assert.ok(total >= baselineTests, 'aggregate below baseline: ' + total + ' < ' + baselineTests);
  return {files: inventory.length, earlierFiles: earlierRows.length, gate49Files: gate49Rows.length, totalTests: total};
}
