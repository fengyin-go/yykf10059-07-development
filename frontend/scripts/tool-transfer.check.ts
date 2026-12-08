import assert from 'node:assert/strict'
import { runT7Scenario } from '../src/domain/tool-transfer-scenario'
import { createSeedState, executeCommand } from '../src/domain/tool-transfer-engine'

const staleVersionResult = executeCommand(createSeedState(), {
  kind: 'CONTINUE_HANDOVER',
  commandId: 'stale-version-check',
  expectedStateVersion: 0,
  occurredAt: '2026-12-08T12:00:00+08:00',
})
assert.equal(staleVersionResult.ok, false, '旧窗口携带过期 state version 时必须拒绝')
if (!staleVersionResult.ok) {
  assert.equal(staleVersionResult.code, 'STALE_STATE')
}

const report = runT7Scenario()

console.log('T7 工具转借剧本步骤：')
for (const step of report.steps) {
  const mark = step.actualOk === step.expectedOk ? 'PASS' : 'FAIL'
  console.log(`  [${mark}] ${step.id} ${step.title}${step.code ? ` (${step.code})` : ''}`)
  if (mark === 'FAIL') console.log(`         ${step.message}`)
}

console.log('\n关键不变量断言：')
for (const item of report.assertions) {
  console.log(`  [${item.ok ? 'PASS' : 'FAIL'}] ${item.name}`)
  if (!item.ok) console.log(`         ${item.detail}`)
}

console.log(`\n不变量违规：${report.invariantViolations.length}`)
for (const violation of report.invariantViolations) console.log(`  - ${violation}`)
console.log(`备选等待分支：${report.alternativeWait.blocked ? 'PASS' : 'FAIL'} ${report.alternativeWait.message}`)
console.log(`解除证据：${report.alternativeWait.releaseEvidence}`)

assert.equal(report.invariantViolations.length, 0, `存在不变量违规：${report.invariantViolations.join('；')}`)
assert.equal(report.alternativeWait.blocked, true, '无库管见证时应阻断交班并指出解除证据')
for (const item of report.assertions) {
  assert.ok(item.ok, `断言失败：${item.name}；${item.detail}`)
}
for (const step of report.steps) {
  assert.equal(step.actualOk, step.expectedOk, `步骤预期不符：${step.id} ${step.message}`)
}
assert.equal(report.passed, true, 'T7 规定剧本未全部通过')

const finalCustody = report.finalState.tools.T7.custody
assert.equal(finalCustody.holderId, 'bing', '剧本结束后 T7 必须由丙保管')
assert.equal(report.finalState.tools.T7.cycleStatus, 'RELENTED')
assert.equal(
  report.finalState.stockMovements.filter((m) => m.type === 'REPLENISH' && m.relatedId === 'RET-T7-B-001').length,
  1,
)

console.log('\n✅ T7 工具转借、幂等归还、迟到签收与唯一保管人检查全部通过')
