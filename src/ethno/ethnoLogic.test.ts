import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ETHNO_LAYER_SPECS,
  formatPopulation,
  decodeCellSignature,
  getPrimaryGroupId,
  resolveGroupsAtSignature,
  doesSignatureMatchFilter,
  searchEthnoGroups,
  blendEthnoColorLinear,
  buildGroupColorLut,
} from './ethnoLogic.js';

const mockDataset = {
  families: [
    { name: 'Indo-European', code: 'indo1319', color: '#db8a43', groups: 2, voxels: 500 },
    { name: 'Quechuan', code: 'quec1387', color: '#e09c38', groups: 1, voxels: 120 },
  ],
  groups: [
    ['Spanish', 'stan1288', 0, 'spa', 1, 'Spain', '#db8a43', 400, -4, -10, 'Indo-European › Romance', 47_400_000, 'IMB2026'],
    ['Basque', 'basq1248', 0, 'eus', 1, 'Spain', '#b07bd6', 100, -2, -12, 'Language Isolate', 955_000, 'IMB2026'],
    ['Cusco Quechua', 'cusc1236', 1, 'quz', 2, 'Peru', '#e09c38', 120, -72, 16, 'Quechuan › Quechua II', 1_520_000, 'IMB2026'],
  ],
  combos: [
    [3, 1], // Cusco Quechua overlapping with Spanish
    [2, 1], // Basque overlapping with Spanish
  ],
};

test('ETHNO_LAYER_SPECS exposes the 2026 4-layer stack including Native Land Digital', () => {
  const ids = ETHNO_LAYER_SPECS.map(s => s.id);
  assert.deepEqual(ids, ['imb2026', 'geoepr', 'native_land', 'contact']);
});

test('formatPopulation formats compact and exact 2026 population figures cleanly', () => {
  assert.equal(formatPopulation(0), '');
  assert.equal(formatPopulation(-5), '');
  assert.equal(formatPopulation(910_904_000, true), '911M');
  assert.equal(formatPopulation(42_224_000, true), '42.2M');
  assert.equal(formatPopulation(403_000, true), '403K');
  assert.equal(formatPopulation(8_450, true), '8,450');
  assert.equal(formatPopulation(1_420_000_000, true), '1.42B');
  assert.equal(formatPopulation(42_224_000, false), '42,224,000');
});

test('decodeCellSignature unpacks 20-bit sigId and 4-bit overlap count', () => {
  const res = decodeCellSignature(0x02, 0x03, 0x31);
  assert.equal(res.sigId, 66051);
  assert.equal(res.overlapCount, 3);

  const empty = decodeCellSignature(0, 0, 0);
  assert.equal(empty.sigId, 0);
  assert.equal(empty.overlapCount, 0);
});

test('resolveGroupsAtSignature returns single and multi-group overlaps with 2026 population', () => {
  const single = resolveGroupsAtSignature(1, mockDataset);
  assert.equal(single.length, 1);
  assert.equal(single[0].name, 'Spanish');
  assert.equal(single[0].iso3, 'spa');
  assert.equal(single[0].aesLabel, 'Not endangered');
  assert.equal(single[0].population, 47_400_000);
  assert.equal(single[0].popSource, 'IMB2026');

  const multi = resolveGroupsAtSignature(4, mockDataset);
  assert.equal(multi.length, 2);
  assert.equal(multi[0].name, 'Cusco Quechua');
  assert.equal(multi[0].aesLabel, 'Threatened');
  assert.equal(multi[0].population, 1_520_000);
  assert.equal(multi[1].name, 'Spanish');
  assert.equal(getPrimaryGroupId(4, mockDataset), 3);
});

test('doesSignatureMatchFilter matches across overlapping groups', () => {
  assert.equal(doesSignatureMatchFilter(4, mockDataset, { familyIdx: 1, groupId: 0 }), true);
  assert.equal(doesSignatureMatchFilter(4, mockDataset, { familyIdx: 0, groupId: 0 }), true);
  assert.equal(doesSignatureMatchFilter(4, mockDataset, { familyIdx: -1, groupId: 1 }), true);
  assert.equal(doesSignatureMatchFilter(4, mockDataset, { familyIdx: -1, groupId: 2 }), false);
});

test('searchEthnoGroups matches by name, family, glottocode, and ISO 639-3', () => {
  const byIso = searchEthnoGroups(mockDataset, 'quz');
  assert.equal(byIso.length, 1);
  assert.equal(byIso[0].name, 'Cusco Quechua');

  const byFamily = searchEthnoGroups(mockDataset, 'indo-european');
  assert.equal(byFamily.length, 2);
  assert.equal(byFamily[0].name, 'Spanish'); // higher population ranked first

  const byGlotto = searchEthnoGroups(mockDataset, 'basq1248');
  assert.equal(byGlotto[0].name, 'Basque');
});

test('blendEthnoColorLinear composites cleanly across multiply, color, and normal modes', () => {
  const lut = buildGroupColorLut(mockDataset);
  assert.equal(lut.length, 4 * 3);
  const out = [0, 0, 0];

  blendEthnoColorLinear(0.2, 0.4, 0.3, 0.8, 0.2, 0.1, 0, 'multiply', out);
  assert.ok(Math.abs(out[0] - 0.2) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.4) < 1e-6);

  blendEthnoColorLinear(0.2, 0.4, 0.3, 0.8, 0.2, 0.1, 1, 'normal', out);
  assert.ok(Math.abs(out[0] - 0.8) < 1e-6);
  assert.ok(Math.abs(out[1] - 0.2) < 1e-6);

  const darkOut = [0, 0, 0];
  const brightOut = [0, 0, 0];
  blendEthnoColorLinear(0.05, 0.05, 0.05, 0.7, 0.4, 0.2, 1, 'multiply', darkOut);
  blendEthnoColorLinear(0.60, 0.60, 0.60, 0.7, 0.4, 0.2, 1, 'multiply', brightOut);
  assert.ok(brightOut[0] > darkOut[0], 'brighter terrain should produce brighter multiply output');

  blendEthnoColorLinear(0.3, 0.3, 0.3, 0.7, 0.4, 0.2, 0.8, 'color', out);
  assert.ok(out.every(v => Number.isFinite(v) && v >= 0));
});
