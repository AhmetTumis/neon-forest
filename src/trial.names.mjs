// what ?test=1 changes, one at a time: number, name, how surfaces are made, what is left out
// a number keeps its meaning for ever, so old logs stay readable
const L = { LITE: '' };
export const TRIALS = [
  [1, 'as it was (full surfaces)', {}, null],
  [2, 'lite surfaces', L, null],
  [3, 'shapes only, one flat colour', { LITE: '', FLAT: '' }, null],
  [4, 'lite, no trees', L, 'trees'],
  [15, 'lite, leaves in one plain colour', { LITE: '', PLAIN: 'leaf' }, null],
  [16, 'lite, bark in one plain colour', { LITE: '', PLAIN: 'wood' }, null],
  [17, 'lite, ground in one plain colour', { LITE: '', PLAIN: 'ground' }, null],
  [18, 'lite, leaf outlines drawn first', { LITE: '', PRE: '' }, null],
  [7, 'lite, no small plants or stones', L, 'small'],
  [6, 'lite, no grass', L, 'grass'],
  [8, 'lite, no sky, hills or beams', L, 'sky'],
  [11, 'lite, simpler shapes nearby', L, 'coarse'],
  [13, 'lite, once more', L, null],
];
export const OLD = {
  5: 'lite, no ground',
  9: 'lite, no sea or stream',
  10: 'lite, sky not repainted',
  12: 'lite, sharp edges of view',
  19: 'lite, hidden side of wood drawn too',
  20: 'lite, far things simpler',
  21: 'lite, far things simpler, once more',
};
