const assert = require('node:assert/strict');
const test = require('node:test');
const plan = require('../AIGCSelectionRefiner/js/layer-plan.js');

test('layer jobs follow the written top-to-bottom order', () => {
  const jobs = plan.buildLayerJobs(plan.parseLayerList('前景角色\n布帘\n中景主体\n远景背景'), '', true);
  assert.deepEqual(jobs.map(job => job.name), ['前景角色', '布帘', '中景主体', '远景背景']);
  assert.equal(jobs[3].kind, 'background');
});

test('layer list keeps up to 20 layers', () => {
  const names = Array.from({ length: 25 }, (_, index) => 'L' + index);
  assert.equal(plan.parseLayerList(names.join('\n')).length, 20);
});