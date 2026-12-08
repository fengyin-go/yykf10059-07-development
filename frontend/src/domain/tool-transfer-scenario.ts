import {
  createSeedState,
  executeCommand,
  getCabinetLockBrief,
  queryOriginalLoan,
  validateInvariants,
  CYCLE_STATUS_LABEL,
  FIXED_SEED_TIME,
  ORIGINAL_LOAN_T7_ID,
  OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
  TRANSFER_CREDENTIAL_T7_ID,
  TRANSFER_T7_ID,
  T7_CODE,
  SHARED_CABINET_ID,
  type ExecutionResult,
  type ToolTransferState,
} from './tool-transfer-engine'

export interface ScenarioStep {
  id: string
  title: string
  expectedOk: boolean
  actualOk: boolean
  code?: string
  message: string
}

export interface ScenarioAssertion {
  name: string
  ok: boolean
  detail: string
}

export interface ScenarioReport {
  passed: boolean
  steps: ScenarioStep[]
  assertions: ScenarioAssertion[]
  invariantViolations: string[]
  finalState: ToolTransferState
  alternativeWait: {
    blocked: boolean
    releaseEvidence: string
    message: string
  }
}

const T = {
  t0: '2026-12-08T08:40:00+08:00',
  t1: '2026-12-08T09:05:00+08:00',
  t2: '2026-12-08T09:10:00+08:00',
  t3: '2026-12-08T09:12:00+08:00',
  t4: '2026-12-08T09:18:00+08:00',
  t5: '2026-12-08T09:22:00+08:00',
  t6: '2026-12-08T09:25:00+08:00',
  t7: '2026-12-08T09:27:00+08:00',
  t8: '2026-12-08T09:30:00+08:00',
  t9: '2026-12-08T09:32:00+08:00',
  t10: '2026-12-08T09:33:00+08:00',
  t11: '2026-12-08T09:35:00+08:00',
  t12: '2026-12-08T09:38:00+08:00',
  t13Sign: '2026-12-08T09:20:00+08:00',
  t13Arrive: '2026-12-08T10:02:00+08:00',
  t14: '2026-12-08T10:05:00+08:00',
  t15: '2026-12-08T10:08:00+08:00',
  t16: '2026-12-08T10:12:00+08:00',
}

function runStep(
  state: { current: ToolTransferState },
  steps: ScenarioStep[],
  id: string,
  title: string,
  command: Parameters<typeof executeCommand>[1],
  expectedOk = true,
): ExecutionResult {
  const result = executeCommand(state.current, command)
  state.current = result.state
  steps.push({
    id,
    title,
    expectedOk,
    actualOk: result.ok,
    code: result.ok ? undefined : result.code,
    message: result.ok ? `已执行：${title}` : result.message,
  })
  return result
}

function assertion(name: string, condition: boolean, detail: unknown): ScenarioAssertion {
  return {
    name,
    ok: condition,
    detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
  }
}

/**
 * 一键重放题目中的完整时间线：
 * 离线取得 → 入柜/见证 → 丙开单 → 旧窗口冲突 → 开柜交割 → 迟到重复签收 → 再开锁解释。
 */
export function runT7Scenario(): ScenarioReport {
  const holder = { current: createSeedState(FIXED_SEED_TIME) }
  const steps: ScenarioStep[] = []
  const assertions: ScenarioAssertion[] = []

  const initialQuery = queryOriginalLoan(holder.current, ORIGINAL_LOAN_T7_ID)
  assertions.push(
    assertion(
      '初始原单可查且仍欠乙签收',
      initialQuery.found &&
        initialQuery.currentCustody?.holderName === '甲' &&
        initialQuery.missingSignatures.some((item) => item.key === 'b_signature'),
      {
        custody: initialQuery.currentCustody?.holderName,
        missing: initialQuery.missingSignatures.map((item) => item.key),
        cycle: initialQuery.cycleLabel,
      },
    ),
  )

  const createTransferResult = runStep(
    holder,
    steps,
    'create-transfer',
    '新增 T7 工具转借办理，生成乙签收凭据和甲旧窗口发运凭据',
    {
      kind: 'CREATE_TRANSFER',
      commandId: 'scenario-create-transfer',
      transferId: TRANSFER_T7_ID,
      credentialId: TRANSFER_CREDENTIAL_T7_ID,
      dispatchCredentialId: OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
      toolCode: T7_CODE,
      originalLoanId: ORIGINAL_LOAN_T7_ID,
      fromActorId: 'jia',
      toActorId: 'yi',
      occurredAt: T.t0,
    },
  )
  assertions.push(
    assertion(
      '新增转借办理生成原单关联凭据并回写交班清单',
      createTransferResult.ok &&
        !!holder.current.transfers[TRANSFER_T7_ID] &&
        holder.current.credentials[TRANSFER_CREDENTIAL_T7_ID]?.holderId === 'yi' &&
        holder.current.credentials[OLD_WINDOW_DISPATCH_CREDENTIAL_ID]?.status === 'ISSUED' &&
        holder.current.handovers['HAND-T7-20261208-SHIFT'].items.find((item) => item.key === 'transfer_credential_created')?.state === 'DONE',
      createTransferResult.ok ? createTransferResult.data : createTransferResult.message,
    ),
  )

  const earlyBeforePhysical = runStep(
    holder,
    steps,
    'early-c-before-physical',
    '乙接收前给丙开可兑现新借单（应拒绝）',
    {
      kind: 'CREATE_RELEND_LOAN',
      commandId: 'scenario-early-c-1',
      toolCode: T7_CODE,
      borrowerActorId: 'bing',
      loanId: 'LOAN-T7-C-EARLY-1',
      occurredAt: T.t1,
    },
    false,
  )
  assertions.push(
    assertion(
      '转交在途不得给第三人开可兑现新借单',
      !earlyBeforePhysical.ok && earlyBeforePhysical.code === 'RELEND_NOT_ELIGIBLE',
      earlyBeforePhysical.ok ? '意外开单' : earlyBeforePhysical.message,
    ),
  )

  runStep(
    holder,
    steps,
    'b-physical',
    '乙在旧手机离线取得 T7 实物',
    {
      kind: 'RECORD_PHYSICAL_RECEIPT',
      commandId: 'scenario-b-physical',
      transferId: TRANSFER_T7_ID,
      actorId: 'yi',
      deviceId: '乙-旧手机1',
      evidenceId: 'EV-SCEN-B-PHYS',
      evidenceCode: 'OFFLINE-T7-YI-1',
      occurredAt: T.t2,
    },
  )

  const earlyAfterPhysical = runStep(
    holder,
    steps,
    'early-c-after-physical',
    '乙已拿物但未入柜时给丙开单（应拒绝）',
    {
      kind: 'CREATE_RELEND_LOAN',
      commandId: 'scenario-early-c-2',
      toolCode: T7_CODE,
      borrowerActorId: 'bing',
      loanId: 'LOAN-T7-C-EARLY-2',
      occurredAt: T.t3,
    },
    false,
  )
  assertions.push(
    assertion(
      '未入柜的乙不能作为已归还人，丙仍不能开单',
      Boolean(
        !earlyAfterPhysical.ok &&
          earlyAfterPhysical.details?.reasons &&
          JSON.stringify(earlyAfterPhysical.details.reasons).includes('WAIT_CABINET_DEPOSIT'),
      ),
      earlyAfterPhysical.ok ? JSON.stringify(earlyAfterPhysical.data) : earlyAfterPhysical.message,
    ),
  )

  const returnCommand = {
    kind: 'SUBMIT_TOOL_RETURN' as const,
    commandId: 'scenario-return-1',
    returnId: 'RET-T7-B-001',
    toolCode: T7_CODE,
    originalLoanId: ORIGINAL_LOAN_T7_ID,
    transferId: TRANSFER_T7_ID,
    returnedByActorId: 'yi',
    cabinetId: SHARED_CABINET_ID,
    depositEvidenceId: 'EV-SCEN-DEP-1',
    depositCode: 'DEP-T7-RET-001',
    depositNote: '乙回库时把 T7 实际放进共管柜',
    occurredAt: T.t4,
  }
  const returnFirst = runStep(holder, steps, 'return-first', '乙提交入柜归还', returnCommand)
  const returnRetry = runStep(holder, steps, 'return-retry', '归还响应中断后用同一 commandId 重试原借单', returnCommand)
  const returnDuplicate = runStep(
    holder,
    steps,
    'return-duplicate',
    '重复提交同一归还（新请求号、同一 returnId）',
    { ...returnCommand, commandId: 'scenario-return-2' },
  )

  const replenishmentCount = holder.current.stockMovements.filter(
    (movement) => movement.type === 'REPLENISH' && movement.relatedId === 'RET-T7-B-001',
  ).length
  assertions.push(
    assertion(
      '归还重试与重复提交只保留一次库存回补',
      returnFirst.ok && returnRetry.ok && (returnRetry as { cached?: boolean }).cached === true &&
        returnDuplicate.ok && replenishmentCount === 1 && holder.current.tools[T7_CODE].replenishmentCount === 1 &&
        holder.current.tools[T7_CODE].inStockQuantity === 1,
      {
        replenishmentCount,
        inStock: holder.current.tools[T7_CODE].inStockQuantity,
        retryCached: (returnRetry as { cached?: boolean }).cached,
        duplicateData: returnDuplicate.ok ? returnDuplicate.data : returnDuplicate.message,
      },
    ),
  )

  const waitBeforeWitness = queryOriginalLoan(holder.current, ORIGINAL_LOAN_T7_ID)
  assertions.push(
    assertion(
      '库管见证前系统指出解除等待的见证',
      waitBeforeWitness.releaseHints.some((reason) => reason.code === 'WAIT_KEEPER_WITNESS'),
      waitBeforeWitness.releaseHints,
    ),
  )

  const earlyBeforeWitness = runStep(
    holder,
    steps,
    'c-before-witness',
    '缺库管见证时丙提前申请（应拒绝）',
    {
      kind: 'CREATE_RELEND_LOAN',
      commandId: 'scenario-c-before-witness',
      loanId: 'LOAN-T7-C-BEFORE-WIT',
      occurredAt: T.t5,
    },
    false,
  )
  assertions.push(
    assertion(
      '缺入柜见证不得开出丙的可兑现借单',
      !earlyBeforeWitness.ok && earlyBeforeWitness.code === 'RELEND_NOT_ELIGIBLE',
      earlyBeforeWitness.ok ? '意外开单' : earlyBeforeWitness.message,
    ),
  )

  runStep(
    holder,
    steps,
    'keeper-witness',
    '库管登记 T7 入柜见证',
    {
      kind: 'WITNESS_CABINET_DEPOSIT',
      commandId: 'scenario-keeper-witness',
      returnId: 'RET-T7-B-001',
      toolCode: T7_CODE,
      keeperId: 'keeper',
      witnessId: 'WIT-T7-KEEPER-001',
      witnessEvidenceId: 'EV-SCEN-WIT-1',
      deviceId: '库管-柜锁终端',
      note: '库管现场见证 T7 已入柜',
      occurredAt: T.t6,
    },
  )

  const continueBeforeSign = runStep(
    holder,
    steps,
    'handover-continue',
    '值班人凭库管见证继续交班（乙签字、库管点验仍欠）',
    {
      kind: 'CONTINUE_HANDOVER',
      commandId: 'scenario-handover-continue',
      handoverId: 'HAND-T7-20261208-SHIFT',
      actorId: 'duty',
      note: '现有现场证据足够继续',
      occurredAt: T.t7,
    },
  )
  const handoverAfterContinue = holder.current.handovers['HAND-T7-20261208-SHIFT']
  assertions.push(
    assertion(
      '借用人签字与库管点验未齐也能凭现场证据交班',
      continueBeforeSign.ok &&
        handoverAfterContinue.status === 'CONTINUED_WITH_EVIDENCE' &&
        handoverAfterContinue.items.find((item) => item.key === 'b_signature')?.state === 'PENDING' &&
        handoverAfterContinue.items.find((item) => item.key === 'keeper_point_check')?.state === 'PENDING',
      {
        status: handoverAfterContinue.status,
        bSignature: handoverAfterContinue.items.find((i) => i.key === 'b_signature')?.state,
        check: handoverAfterContinue.items.find((i) => i.key === 'keeper_point_check')?.state,
      },
    ),
  )

  runStep(
    holder,
    steps,
    'c-create',
    '丙在旧手机联网前申请 T7，开出可兑现新借凭据',
    {
      kind: 'CREATE_RELEND_LOAN',
      commandId: 'scenario-c-create',
      toolCode: T7_CODE,
      loanId: 'LOAN-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      borrowerActorId: 'bing',
      issuedByActorId: 'duty',
      occurredAt: T.t8,
    },
  )

  const cCredentialBeforeDelivery = holder.current.credentials['CRED-T7-C-001']
  const activeRedeemableBefore = Object.values(holder.current.credentials).filter(
    (credential) => credential.kind === 'RELEND_PICKUP' && credential.status === 'ISSUED' && credential.redeemable,
  ).length
  assertions.push(
    assertion(
      '丙凭据开出后柜中仍只有一张可兑现新借单',
      cCredentialBeforeDelivery?.status === 'ISSUED' && activeRedeemableBefore === 1 &&
        holder.current.tools[T7_CODE].custody.kind === 'cabinet',
      { credentialStatus: cCredentialBeforeDelivery?.status, activeRedeemableBefore, custody: holder.current.tools[T7_CODE].custody.holderName },
    ),
  )

  const staleUse = runStep(
    holder,
    steps,
    'old-window-use',
    '甲旧窗口切回并尝试用旧发运凭据再次发走 T7（应拒绝）',
    {
      kind: 'USE_WINDOW_CREDENTIAL',
      commandId: 'scenario-old-window-use',
      credentialId: OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
      expectedCredentialVersion: 1,
      action: 'DISPATCH_T7_TO_YI',
      occurredAt: T.t9,
    },
    false,
  )
  const custodyBeforeSurrender = holder.current.tools[T7_CODE].custody.holderName
  runStep(
    holder,
    steps,
    'old-window-return',
    '旧窗口交回原凭据',
    {
      kind: 'SURRENDER_CREDENTIAL',
      commandId: 'scenario-old-window-return',
      credentialId: OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
      actorId: 'jia',
      reason: '柜内资格已变更，交回原凭据',
      occurredAt: T.t10,
    },
  )
  const oldCredentialAfterReturn = holder.current.credentials[OLD_WINDOW_DISPATCH_CREDENTIAL_ID]
  assertions.push(
    assertion(
      '旧窗口不能再次发走工具，交回原凭据后保管链不变',
      !staleUse.ok &&
        staleUse.code === 'STALE_CREDENTIAL' &&
        oldCredentialAfterReturn.status === 'RETURNED' &&
        holder.current.tools[T7_CODE].custody.holderName === custodyBeforeSurrender &&
        custodyBeforeSurrender === `${SHARED_CABINET_ID === 'CAB-SHARED-01' ? '一号共管柜（库管已见证）' : SHARED_CABINET_ID}`,
      {
        staleMessage: staleUse.ok ? '' : staleUse.message,
        oldStatus: oldCredentialAfterReturn.status,
        custody: holder.current.tools[T7_CODE].custody,
      },
    ),
  )

  const lockBeforeDelivery = runStep(
    holder,
    steps,
    'lock-open-before-delivery',
    '库管开同一把柜锁并查询丙凭据能否兑现',
    {
      kind: 'OPEN_CABINET_LOCK',
      commandId: 'scenario-lock-open-1',
      cabinetId: SHARED_CABINET_ID,
      toolCode: T7_CODE,
      keeperId: 'keeper',
      lockSessionId: 'LOCK-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      occurredAt: T.t11,
    },
  )
  const briefBefore = lockBeforeDelivery.ok
    ? (lockBeforeDelivery.data as ReturnType<typeof getCabinetLockBrief>)
    : undefined
  assertions.push(
    assertion(
      '开柜前系统交代库管有发放资格且丙凭据可兑现',
      !!briefBefore?.credential?.redeemableNow &&
        briefBefore.eligibleReleaseActors.some((actor) => actor.id === 'keeper'),
      lockBeforeDelivery.ok ? (briefBefore?.explanation ?? '') : lockBeforeDelivery.message,
    ),
  )

  const redeem = runStep(
    holder,
    steps,
    'c-redeem',
    '库管兑现丙凭据，T7 实际交割给丙',
    {
      kind: 'REDEEM_RELEND_LOAN',
      commandId: 'scenario-c-redeem-1',
      loanId: 'LOAN-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      keeperId: 'keeper',
      lockSessionId: 'LOCK-T7-C-001',
      redemptionId: 'RD-T7-C-001',
      deliveryLocation: '一号共管柜柜口',
      occurredAt: T.t12,
    },
  )

  const duplicateRedeem = runStep(
    holder,
    steps,
    'c-redeem-duplicate',
    '同一丙凭据重复兑现（应拒绝）',
    {
      kind: 'REDEEM_RELEND_LOAN',
      commandId: 'scenario-c-redeem-2',
      loanId: 'LOAN-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      keeperId: 'keeper',
      redemptionId: 'RD-T7-C-002',
      occurredAt: T.t12,
    },
    false,
  )

  assertions.push(
    assertion(
      'T7 在可兑现借出中只有丙一位当前保管人',
      redeem.ok &&
        holder.current.tools[T7_CODE].cycleStatus === 'RELENTED' &&
        holder.current.tools[T7_CODE].custody.holderId === 'bing' &&
        holder.current.tools[T7_CODE].custody.kind === 'person' &&
        !duplicateRedeem.ok && duplicateRedeem.code === 'STALE_CREDENTIAL',
      {
        redeem: redeem.ok ? JSON.stringify(redeem.data ?? {}) : redeem.message,
        custody: holder.current.tools[T7_CODE].custody,
        duplicateCode: duplicateRedeem.ok ? 'unexpected' : duplicateRedeem.code,
      },
    ),
  )

  runStep(
    holder,
    steps,
    'jia-late-receipt',
    '甲手机的转借回执迟到补录',
    {
      kind: 'INGEST_TRANSFEROR_RECEIPT',
      commandId: 'scenario-jia-receipt-late',
      transferId: TRANSFER_T7_ID,
      actorId: 'jia',
      receiptId: 'RCPT-JIA-T7-001',
      deviceId: '甲-值班手机',
      occurredAt: '2026-12-08T08:42:00+08:00',
      arrivedAt: T.t13Arrive,
    },
  )

  const yiSignPhone1 = runStep(
    holder,
    steps,
    'yi-sign-phone1-late',
    '乙旧手机1在丙交割后补回同一签收',
    {
      kind: 'SIGN_TRANSFER',
      commandId: 'scenario-yi-sign-phone1',
      transferId: TRANSFER_T7_ID,
      actorId: 'yi',
      signatureId: 'SIG-YI-T7-001',
      evidenceId: 'EV-SCEN-YI-SIG-1',
      deviceId: '乙-旧手机1',
      occurredAt: T.t13Sign,
      arrivedAt: T.t13Arrive,
    },
  )

  const custodyAfterLateSign = holder.current.tools[T7_CODE].custody.holderId
  const cCredentialAfterLate = holder.current.credentials['CRED-T7-C-001']
  const yiSignPhone2 = runStep(
    holder,
    steps,
    'yi-sign-phone2-duplicate',
    '乙旧手机2再次联网，重复提交同一签收',
    {
      kind: 'SIGN_TRANSFER',
      commandId: 'scenario-yi-sign-phone2',
      transferId: TRANSFER_T7_ID,
      actorId: 'yi',
      signatureId: 'SIG-YI-T7-001',
      evidenceId: 'EV-SCEN-YI-SIG-2',
      deviceId: '乙-旧手机2',
      occurredAt: T.t13Sign,
      arrivedAt: T.t14,
    },
  )

  const signatureEvidenceCount = Object.values(holder.current.evidence).filter(
    (evidence) => evidence.type === 'TRANSFER_SIGNATURE' && evidence.code === 'SIG-YI-T7-001',
  ).length
  const handoverFinal = holder.current.handovers['HAND-T7-20261208-SHIFT']
  assertions.push(
    assertion(
      '乙迟到补签不会把已实际交割的丙变成无凭据占用，重复签收只入账一次',
      Boolean(
        yiSignPhone1.ok &&
          (yiSignPhone1.data as { late?: boolean } | undefined)?.late === true &&
          custodyAfterLateSign === 'bing' &&
          cCredentialAfterLate.status === 'REDEEMED' &&
          cCredentialAfterLate.redeemable === false &&
          yiSignPhone2.ok &&
          (yiSignPhone2.data as { duplicate?: boolean } | undefined)?.duplicate === true &&
          signatureEvidenceCount === 1 &&
          handoverFinal.items.find((item) => item.key === 'b_signature')?.state === 'DONE',
      ),
      {
        custodyAfterLateSign,
        cCredentialStatus: cCredentialAfterLate.status,
        signatureEvidenceCount,
        phone2: yiSignPhone2.ok ? JSON.stringify(yiSignPhone2.data ?? {}) : yiSignPhone2.message,
        handoverBSignature: handoverFinal.items.find((i) => i.key === 'b_signature')?.state,
      },
    ),
  )

  runStep(
    holder,
    steps,
    'keeper-check-after',
    '库管单独完成点验',
    {
      kind: 'KEEPER_POINT_CHECK',
      commandId: 'scenario-keeper-check',
      returnId: 'RET-T7-B-001',
      toolCode: T7_CODE,
      keeperId: 'keeper',
      checkId: 'CHK-T7-001',
      evidenceId: 'EV-SCEN-CHECK-1',
      result: 'MATCH',
      occurredAt: T.t15,
    },
  )

  const queryAsJia = queryOriginalLoan(holder.current, ORIGINAL_LOAN_T7_ID)
  const queryAsYi = queryOriginalLoan(holder.current, TRANSFER_T7_ID)
  assertions.push(
    assertion(
      '交出人甲与接收人乙都能用原单查到 T7 当前由丙保管',
      queryAsJia.found && queryAsYi.found &&
        queryAsJia.currentCustody?.holderId === 'bing' &&
        queryAsYi.currentCustody?.holderId === 'bing' &&
        queryAsJia.cycleLabel === CYCLE_STATUS_LABEL.RELENTED,
      {
        jia: queryAsJia.message,
        yi: queryAsYi.message,
      },
    ),
  )

  const lockAgain = runStep(
    holder,
    steps,
    'lock-open-again',
    '库管再次开同一把柜锁查询',
    {
      kind: 'OPEN_CABINET_LOCK',
      commandId: 'scenario-lock-open-2',
      cabinetId: SHARED_CABINET_ID,
      toolCode: T7_CODE,
      keeperId: 'keeper',
      lockSessionId: 'LOCK-T7-AGAIN',
      credentialId: 'CRED-T7-C-001',
      occurredAt: T.t16,
    },
  )
  const briefAgain = lockAgain.ok ? (lockAgain.data as ReturnType<typeof getCabinetLockBrief>) : undefined
  assertions.push(
    assertion(
      '再次开锁能说明库管资格与丙旧凭据已不能兑现',
      !!briefAgain &&
        briefAgain.eligibleReleaseActors.length === 1 &&
        briefAgain.credential?.redeemableNow === false &&
        /已兑现|不能再次兑现/.test(briefAgain.credential.redeemBlockReason ?? ''),
      lockAgain.ok ? (briefAgain?.explanation ?? '') : lockAgain.message,
    ),
  )

  const invariantViolations = validateInvariants(holder.current)
  assertions.push(
    assertion('核心唯一性与幂等库存不变量全部通过', invariantViolations.length === 0, invariantViolations),
  )

  // 备选等待分支：只有入柜自述、没有库管见证时，查询应指出哪份见证解除等待。
  const waitState = { current: createSeedState(FIXED_SEED_TIME) }
  const altCreate = executeCommand(waitState.current, {
    kind: 'CREATE_TRANSFER',
    commandId: 'alt-create-transfer',
    transferId: TRANSFER_T7_ID,
    credentialId: TRANSFER_CREDENTIAL_T7_ID,
    occurredAt: T.t0,
  })
  waitState.current = altCreate.state
  const altPhysical = executeCommand(waitState.current, {
    kind: 'RECORD_PHYSICAL_RECEIPT',
    commandId: 'alt-physical',
    occurredAt: T.t2,
  })
  waitState.current = altPhysical.state
  const altReturn = executeCommand(waitState.current, {
    kind: 'SUBMIT_TOOL_RETURN',
    commandId: 'alt-return',
    returnId: 'RET-T7-ALT',
    occurredAt: T.t4,
  })
  waitState.current = altReturn.state
  const altHandoverBlocked = executeCommand(waitState.current, {
    kind: 'CONTINUE_HANDOVER',
    commandId: 'alt-handover-blocked',
    occurredAt: T.t5,
  })
  const altQuery = queryOriginalLoan(waitState.current, ORIGINAL_LOAN_T7_ID)
  const waitReason = altQuery.releaseHints.find((reason) => reason.code === 'WAIT_KEEPER_WITNESS')
  const alternativeWait = {
    blocked: !altHandoverBlocked.ok && altHandoverBlocked.code === 'HANDOVER_WAIT_EVIDENCE' && !!waitReason,
    releaseEvidence: 'KEEPER_CABINET_WITNESS / EV-WIT-RET-T7-ALT（库管入柜见证）',
    message: waitReason?.message ?? '未识别等待原因',
  }
  assertions.push(assertion('无见证时交班被阻断并指明库管见证可解除', alternativeWait.blocked, alternativeWait))

  const passed = assertions.every((item) => item.ok) && steps.every((step) => step.expectedOk === step.actualOk)
  return {
    passed,
    steps,
    assertions,
    invariantViolations,
    finalState: holder.current,
    alternativeWait,
  }
}
