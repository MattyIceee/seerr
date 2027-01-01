import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaRequestStatus, MediaStatus } from '@server/constants/media';
import { describeUnits, takenUnits, toRequestUnits } from './requestUnits';

const request = (
  units: {
    fromUnit?: string | null;
    toUnit?: string | null;
    extraUnits?: string[];
    isLoose?: boolean;
  },
  status = MediaRequestStatus.APPROVED
) => ({
  id: 1,
  status,
  createdAt: new Date(),
  requestedBy: { id: 1, displayName: 'x' },
  serialRequest: {
    unitKind: null,
    fromUnit: units.fromUnit ?? null,
    toUnit: units.toUnit ?? null,
    extraUnits: units.extraUnits ?? [],
    isLoose: units.isLoose ?? false,
  },
});

describe('serial request units', () => {
  it('describes ranges, open ends and extras', () => {
    assert.equal(
      describeUnits(request({ fromUnit: '1', toUnit: '10' }).serialRequest),
      '1–10'
    );
    assert.equal(
      describeUnits(
        request({ fromUnit: '5', extraUnits: ['Annual 1'] }).serialRequest
      ),
      '5+, Annual 1'
    );
  });

  it('knows which units live requests already cover', () => {
    const taken = takenUnits([
      request({ fromUnit: '1', toUnit: '3' }),
      request({ extraUnits: ['7'] }),
      request({ fromUnit: '20' }, MediaRequestStatus.DECLINED),
    ]);
    assert.equal(taken.all, false);
    assert.deepEqual(
      ['1', '3', '4', '07', '20'].map((unit) => taken.has(unit)),
      [true, true, false, true, false]
    );
    assert.equal(takenUnits([request({})]).all, true);
    assert.equal(takenUnits([request({ fromUnit: '5' })]).has('900'), true);
  });

  it('sends consecutive choices as a range and others as a list', () => {
    const ordered = ['1', '2', '3', '4'];
    assert.deepEqual(toRequestUnits(['3', '2'], ordered), {
      fromUnit: '2',
      toUnit: '3',
      extraUnits: [],
    });
    assert.deepEqual(toRequestUnits(['1', '4'], ordered), {
      fromUnit: null,
      toUnit: null,
      extraUnits: ['1', '4'],
    });
  });
});

describe('unit status', () => {
  it('reports the most advanced request covering a unit', () => {
    const taken = takenUnits([
      request({ fromUnit: '1', toUnit: '5' }, MediaRequestStatus.PENDING),
      request({ extraUnits: ['3'] }, MediaRequestStatus.COMPLETED),
      request({ isLoose: true }, MediaRequestStatus.APPROVED),
    ]);
    assert.equal(taken.statusOf('2'), MediaRequestStatus.PENDING);
    assert.equal(taken.statusOf('003'), MediaRequestStatus.COMPLETED);
    assert.equal(taken.statusOf('6'), undefined);
    assert.equal(taken.looseStatus(), MediaRequestStatus.APPROVED);
    assert.equal(taken.loose, true);
    assert.equal(taken.all, false);
  });

  it('a whole-series request covers every unit and the loose chapters', () => {
    const taken = takenUnits([request({}, MediaRequestStatus.APPROVED)]);
    assert.equal(taken.all, true);
    assert.equal(taken.statusOf('999'), MediaRequestStatus.APPROVED);
    assert.equal(taken.looseStatus(), MediaRequestStatus.APPROVED);
  });

  it('declined requests do not count', () => {
    const taken = takenUnits([
      request({ fromUnit: '1', toUnit: '5' }, MediaRequestStatus.DECLINED),
    ]);
    assert.equal(taken.has('2'), false);
  });

  it('counts units Kavita holds as available', () => {
    const taken = takenUnits(
      [request({ fromUnit: '1', toUnit: '2' }, MediaRequestStatus.PENDING)],
      [
        { kind: 'volume', number: '2', status: MediaStatus.AVAILABLE },
        { kind: 'volume', number: '7', status: MediaStatus.AVAILABLE },
        { kind: 'chapter', number: '80-91', status: MediaStatus.AVAILABLE },
        { kind: 'volume', number: '9', status: MediaStatus.UNKNOWN },
      ]
    );
    assert.equal(taken.statusOf('1'), MediaRequestStatus.PENDING);
    assert.equal(taken.statusOf('2'), MediaRequestStatus.COMPLETED);
    assert.equal(taken.statusOf('007'), MediaRequestStatus.COMPLETED);
    assert.equal(taken.has('9'), false);
    assert.equal(taken.looseAvailable, true);
    assert.equal(taken.looseStatus(), MediaRequestStatus.COMPLETED);
    assert.equal(taken.all, false);
  });
});
