<template>
  <section class="tt-page" data-testid="tool-transfer-page">
    <header class="tt-header">
      <div>
        <div class="tt-eyebrow">工具转借办理 · 共管柜 T7</div>
        <h2>工具转借与班次签收</h2>
        <p>
          原单贯穿「甲领出 → 甲乙转交在途 → 乙入柜见证 → 丙再借兑现」。签收结果回写交班清单，
          重试、迟到回执和旧窗口冲突均由同一套幂等状态规则处理。
        </p>
      </div>
      <div class="tt-header-actions">
        <button
          class="btn primary"
          data-testid="run-scenario"
          type="button"
          :disabled="busy || scenarioRunning"
          @click="runPrescribedScenario"
        >
          {{ scenarioRunning ? '剧本重放中…' : '一键重放 T7 规定剧本' }}
        </button>
        <button class="btn" data-testid="reset-scenario" type="button" :disabled="busy" @click="resetDemo">
          重置演练数据
        </button>
      </div>
    </header>

    <div v-if="notice" class="tt-notice" :class="notice.tone" role="status" data-testid="notice">
      {{ notice.text }}
    </div>

    <div v-if="!transferExists" class="tt-create-hero" data-testid="create-transfer-hero">
      <div>
        <strong>T7 原借单已在手机上，但还没有班次间签收凭据</strong>
        <p>新增工具转借办理后，会生成甲 → 乙的转借凭据、旧窗口发运凭据，并把办理结果回写交班清单。</p>
      </div>
      <button class="btn primary" data-testid="create-transfer-top" type="button" :disabled="busy" @click="createTransfer">
        新增工具转借办理
      </button>
    </div>

    <article v-if="report" class="tt-report" data-testid="scenario-report">
      <div class="tt-report-head">
        <h3>规定剧本验证：{{ report.passed ? '全部通过' : '存在失败' }}</h3>
        <span class="tt-badge" :class="report.passed ? 'ok' : 'bad'">
          {{ report.assertions.filter((item) => item.ok).length }}/{{ report.assertions.length }} 断言
        </span>
      </div>
      <div class="tt-assert-grid">
        <div
          v-for="item in report.assertions"
          :key="item.name"
          class="tt-assert"
          :class="{ ok: item.ok, bad: !item.ok }"
          data-testid="scenario-assertion"
        >
          <span class="tt-assert-mark">{{ item.ok ? '✓' : '✕' }}</span>
          <div>
            <strong>{{ item.name }}</strong>
            <small>{{ item.detail }}</small>
          </div>
        </div>
      </div>
      <p class="tt-alt-wait" data-testid="alternative-wait">
        备选等待分支：{{ report.alternativeWait.blocked ? 'PASS' : 'FAIL' }} ·
        {{ report.alternativeWait.message }}<br />
        可解除等待的见证：{{ report.alternativeWait.releaseEvidence }}
      </p>
      <details class="tt-step-details">
        <summary>查看 {{ report.steps.length }} 个剧本步骤</summary>
        <ol>
          <li v-for="step in report.steps" :key="step.id" :class="{ fail: step.actualOk !== step.expectedOk }">
            <span>{{ step.actualOk === step.expectedOk ? 'PASS' : 'FAIL' }}</span>
            <strong>{{ step.title }}</strong>
            <small v-if="step.code">{{ step.code }}</small>
          </li>
        </ol>
      </details>
    </article>

    <div class="tt-grid tt-top-grid">
      <article class="tt-card">
        <h3>工具借单状态流转</h3>
        <ol class="tt-stepper" data-testid="cycle-stepper">
          <li
            v-for="(step, index) in CYCLE_FLOW"
            :key="step.status"
            :class="{ done: index < cycleIndex, active: index === cycleIndex }"
          >
            <span class="tt-step-dot">{{ index < cycleIndex ? '✓' : index + 1 }}</span>
            <label>{{ step.label }}</label>
          </li>
        </ol>
        <p class="tt-status-line" data-testid="cycle-status">
          实际状态：<strong>{{ cycleLabel }}</strong> · 台账版本 v{{ state.version }}
        </p>
        <p class="tt-hint">状态由命令推进；刷新页面后从 localStorage 恢复，不依赖当前窗口内存。</p>
      </article>

      <article class="tt-card tt-custody-card">
        <h3>实物当前由谁保管</h3>
        <div class="tt-custody" data-testid="current-custodian">
          <div class="tt-avatar" :class="{ cabinet: tool.custody.kind === 'cabinet' }">
            {{ tool.custody.kind === 'cabinet' ? '柜' : tool.custody.holderName.slice(0, 1) }}
          </div>
          <div class="tt-custody-text">
            <strong>{{ tool.custody.holderName }}</strong>
            <p>{{ tool.custody.location }}</p>
            <small>来源证据：{{ tool.custody.sourceEventId ?? '—' }} · 时间 {{ formatTime(tool.custody.since) }}</small>
          </div>
        </div>
        <dl class="tt-meta">
          <dt>工具</dt>
          <dd>{{ tool.code }} · {{ tool.name }}</dd>
          <dt>柜具</dt>
          <dd>{{ tool.cabinetName }}（{{ tool.cabinetId }}）</dd>
          <dt>库存</dt>
          <dd data-testid="stock-count">
            账面 {{ tool.totalQuantity }} · 在柜 {{ tool.inStockQuantity }} · 凭据预留 {{ tool.reservedQuantity }} ·
            归还回补 {{ tool.replenishmentCount }} 次
          </dd>
          <dt>库管点验</dt>
          <dd data-testid="inspection-status">{{ inspectionLabel }}</dd>
        </dl>
      </article>

      <article class="tt-card">
        <h3>交出人与接收人共用原单查询</h3>
        <form class="tt-query" @submit.prevent="doQuery">
          <input v-model="queryKey" data-testid="query-input" placeholder="原借单号 / 转借单号 / T7" aria-label="原单查询关键字" />
          <button class="btn primary" data-testid="query-original" type="submit" :disabled="busy">查询</button>
        </form>
        <div class="tt-quick-query">
          <button class="link" type="button" @click="useQueryKey(ORIGINAL_LOAN_T7_ID)">甲的原借单</button>
          <button class="link" type="button" @click="useQueryKey(TRANSFER_T7_ID)">乙的转借凭据</button>
          <button class="link" type="button" @click="useQueryKey('T7')">按 T7 查</button>
        </div>
        <p class="tt-query-message" data-testid="query-message">{{ queryView.message }}</p>
        <div v-if="queryView.found" class="tt-query-result">
          <p>
            当前保管：<strong data-testid="query-current-custodian">{{ queryView.currentCustody?.holderName }}</strong>
            （{{ queryView.cycleLabel }}）
          </p>
          <p v-if="queryView.missingSignatures.length" class="tt-missing" data-testid="missing-signatures">
            仍欠签名：{{ queryView.missingSignatures.map((item) => item.label).join('、') }}
          </p>
          <p v-else class="tt-ok-text">当前签名/回执项已补齐；迟到事件仍可幂等补录。</p>
          <div v-if="queryView.returnReceipt" class="tt-return-receipt" data-testid="return-receipt">
            归还回执：{{ queryView.returnReceipt.receiptCode }} · 状态 {{ queryView.returnReceipt.status }} ·
            库存回补记录 {{ queryView.returnReceipt.stockMovementId }}
          </div>
          <div v-if="queryView.releaseHints.length" class="tt-wait-hints" data-testid="release-hints">
            <strong>等待原因与可解除证据</strong>
            <p v-for="reason in queryView.releaseHints" :key="reason.code">
              {{ reason.message }}
              <span v-if="reason.evidenceId">（关联凭据/证据：{{ reason.evidenceId }}）</span>
              <span v-if="reason.waitFor">（动作：{{ reason.waitFor }}）</span>
            </p>
          </div>
          <details>
            <summary>保管链、借单与凭据</summary>
            <ul class="tt-chain-list">
              <li v-for="loan in queryView.loans" :key="loan.id">
                借单 {{ loan.id }} · {{ loan.kind === 'ORIGINAL' ? '原单' : '再借' }} · {{ loan.borrowerName }} · {{ loan.status }}
              </li>
              <li v-for="credential in queryView.credentials" :key="credential.id">
                凭据 {{ credential.id }} · {{ credential.kind }} · 持有人 {{ credential.holderName }} · {{ credential.status }}
              </li>
              <li v-for="evidence in queryView.evidence.slice(-8)" :key="evidence.id">
                证据 {{ evidence.id }} · {{ evidence.type }} · {{ evidence.actorName }}
              </li>
            </ul>
          </details>
        </div>
      </article>
    </div>

    <div class="tt-grid tt-middle-grid">
      <article class="tt-card tt-handover-card" data-testid="handover-detail">
        <div class="tt-card-head">
          <h3>值班人重开交接详情</h3>
          <span class="tt-badge" :class="handoverStatusClass" data-testid="handover-status">{{ handoverStatusLabel }}</span>
        </div>
        <p class="tt-sub">
          {{ handover?.title }}；交出 {{ handover?.fromName }} → 接班 {{ handover?.toName }}；地点：{{ handover?.location }}
        </p>
        <ul class="tt-checklist" data-testid="handover-checklist">
          <li
            v-for="item in handover?.items ?? []"
            :key="item.key"
            :data-state="item.state"
            :data-testid="`handover-item-${item.key}`"
          >
            <span class="tt-check-mark">{{ item.state === 'DONE' ? '✓' : item.state === 'BLOCKED' ? '!' : '○' }}</span>
            <div class="tt-check-content">
              <strong>{{ item.label }}</strong>
              <small>{{ item.detail ?? '等待对应现场证据或签名' }}</small>
              <small v-if="item.evidenceIds.length" class="tt-evidence">证据：{{ item.evidenceIds.join('、') }}</small>
            </div>
          </li>
        </ul>
        <div class="tt-actions">
          <button class="btn primary" data-testid="continue-handover" type="button" :disabled="busy" @click="continueHandover">
            凭现有见证继续交班
          </button>
          <button class="btn" data-testid="keeper-check" type="button" :disabled="busy" @click="keeperCheck">
            库管单独点验
          </button>
        </div>
        <div class="tt-eligibility" :class="{ ready: eligibility.eligible }" data-testid="relend-eligibility">
          <strong>{{ eligibility.eligible ? '柜内资格已具备：可开出并兑现丙的新借凭据' : '柜内资格仍有等待项' }}</strong>
          <p v-for="reason in eligibility.reasons" :key="reason.code">
            {{ reason.message }}
            <span v-if="reason.waitFor">；建议动作：{{ reason.waitFor }}</span>
            <span v-if="reason.evidenceId">；关联证据：{{ reason.evidenceId }}</span>
          </p>
          <p v-if="eligibility.releaseEvidence">
            可解除等待的现场见证：{{ eligibility.releaseEvidence.id }}（{{ eligibility.releaseEvidence.type }}）
          </p>
        </div>
        <p class="tt-hint">借用人签字与库管点验分开进行；只要库管入柜见证存在，就不必等三人同时在线。</p>
        <details class="tt-writebacks" open>
          <summary>签收结果回写交班清单</summary>
          <ol>
            <li v-for="writeback in handover?.writebacks ?? []" :key="writeback.id">
              <time>{{ formatTime(writeback.at) }}</time>
              <span>{{ writeback.text }}</span>
            </li>
          </ol>
        </details>
      </article>

      <article class="tt-card tt-console-card">
        <h3>现场办理控制台</h3>

        <div class="tt-action-group">
          <h4>1. 新增转借与离线接收</h4>
          <div class="tt-button-row">
            <button
              v-if="!transferExists"
              class="btn primary"
              data-testid="create-transfer"
              type="button"
              :disabled="busy"
              @click="createTransfer"
            >
              新增工具转借办理
            </button>
            <span v-else class="tt-created-tag" data-testid="transfer-created">
              转借单 {{ TRANSFER_T7_ID }} / 凭据 {{ TRANSFER_CREDENTIAL_T7_ID }} 已创建
            </span>
            <button class="btn" data-testid="physical-receive" type="button" :disabled="busy" @click="physicalReceive">
              登记乙离线取得实物
            </button>
            <button class="btn" data-testid="sign-transfer-phone1" type="button" :disabled="busy" @click="signYi(1)">
              乙旧手机1补签收
            </button>
            <button class="btn" data-testid="sign-transfer-phone2" type="button" :disabled="busy" @click="signYi(2)">
              乙旧手机2重复签收
            </button>
            <button class="btn" data-testid="late-jia-receipt" type="button" :disabled="busy" @click="ingestJiaReceipt">
              补录甲迟到回执
            </button>
          </div>
        </div>

        <div class="tt-action-group">
          <h4>2. 乙回库入柜与库管见证</h4>
          <div class="tt-button-row">
            <button class="btn primary" data-testid="submit-return" type="button" :disabled="busy" @click="submitReturn">
              乙提交入柜归还
            </button>
            <button
              class="btn"
              data-testid="retry-return"
              type="button"
              :disabled="busy || !returnCommand"
              @click="retryReturn"
            >
              重试原归还请求
            </button>
            <button class="btn" data-testid="duplicate-return" type="button" :disabled="busy" @click="duplicateReturn">
              重复提交归还
            </button>
            <button class="btn" data-testid="keeper-witness" type="button" :disabled="busy" @click="keeperWitness">
              库管登记入柜见证
            </button>
          </div>
          <p class="tt-hint">中断重试携带同一 commandId；重复归还携带同一 returnId，库存回补只保留一次。</p>
        </div>

        <div class="tt-action-group">
          <h4>3. 丙在旧手机联网前领取柜里 T7</h4>
          <div class="tt-button-row">
            <button class="btn" data-testid="early-relend" type="button" :disabled="busy" @click="earlyCreateRelend">
              见证前尝试给丙开单（应拦截）
            </button>
            <button class="btn primary" data-testid="create-relend" type="button" :disabled="busy" @click="createRelend">
              丙申请并开可兑现凭据
            </button>
            <button class="btn" data-testid="open-cabinet-lock" type="button" :disabled="busy" @click="openCabinetLock">
              库管开同一把柜锁
            </button>
            <button class="btn primary" data-testid="redeem-relend" type="button" :disabled="busy" @click="redeemRelend">
              兑现丙凭据并交付
            </button>
            <button class="btn" data-testid="sign-relend" type="button" :disabled="busy" @click="signRelend">
              丙补借用人签字
            </button>
          </div>
        </div>

        <div class="tt-action-group tt-danger-group">
          <h4>4. 旧窗口切回与资格变更</h4>
          <div class="tt-button-row">
            <button class="btn" data-testid="stale-old-window-use" type="button" :disabled="busy" @click="staleUse">
              旧窗口用旧凭据再发（应拒绝）
            </button>
            <button class="btn" data-testid="return-stale-credential" type="button" :disabled="busy" @click="surrenderOldCredential">
              交回原凭据
            </button>
          </div>
          <pre v-if="staleDetail" class="tt-debug" data-testid="stale-detail">{{ JSON.stringify(staleDetail, null, 2) }}</pre>
        </div>
      </article>
    </div>

    <div class="tt-grid tt-bottom-grid">
      <article class="tt-card">
        <h3>库管再次开同一把柜锁</h3>
        <div v-if="lockBrief" data-testid="lock-brief">
          <p class="tt-lock-explain">{{ lockBrief.explanation }}</p>
          <dl class="tt-meta">
            <dt>柜锁</dt>
            <dd>{{ lockBrief.cabinet.name }}（{{ lockBrief.cabinet.id }}）</dd>
            <dt>有资格发放</dt>
            <dd>{{ lockBrief.eligibleReleaseActors.map((actor) => `${actor.name}（${actor.role}）`).join('、') }}</dd>
            <dt>当前保管</dt>
            <dd data-testid="lock-current-custodian">{{ lockBrief.currentCustody?.holderName ?? '—' }}</dd>
            <dt>丙凭据</dt>
            <dd data-testid="lock-credential-state">
              <template v-if="lockBrief.credential">
                {{ lockBrief.credential.id }} · {{ lockBrief.credential.status }} ·
                {{ lockBrief.credential.redeemableNow ? '仍可兑现' : '不能兑现' }}
                <small v-if="lockBrief.credential.redeemBlockReason">；{{ lockBrief.credential.redeemBlockReason }}</small>
              </template>
              <template v-else>未找到凭据</template>
            </dd>
            <dt>锁会话</dt>
            <dd>{{ lockBrief.lockSessionId ?? '未指定' }}</dd>
          </dl>
        </div>
        <p v-else class="tt-empty" data-testid="lock-empty">
          点击「库管开同一把柜锁」后，这里会交代谁有资格发放、丙手里的凭据还能否兑现。
        </p>
      </article>

      <article class="tt-card">
        <h3>事件时间线</h3>
        <ul class="tt-event-list" data-testid="event-timeline">
          <li v-for="event in events" :key="event.id" :data-type="event.type">
            <time>{{ formatTime(event.at) }}</time>
            <span class="tt-event-type">{{ event.type }}</span>
            <span class="tt-event-summary">{{ event.summary }}</span>
          </li>
          <li v-if="!events.length" class="tt-empty">暂无事件</li>
        </ul>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  CYCLE_FLOW,
  CYCLE_STATUS_LABEL,
  ORIGINAL_LOAN_T7_ID,
  OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
  SHARED_CABINET_ID,
  T7_CODE,
  TRANSFER_CREDENTIAL_T7_ID,
  TRANSFER_T7_ID,
  evaluateRelendEligibility,
  getCabinetLockBrief,
  queryOriginalLoan,
  type CabinetLockBrief,
  type CustodyQueryView,
  type ExecutionResult,
  type ToolTransferCommand,
  type ToolTransferState,
} from '@/domain/tool-transfer-engine'
import { runT7Scenario, type ScenarioReport } from '@/domain/tool-transfer-scenario'
import {
  clearLastReturnCommand,
  dispatchToolTransfer,
  loadLastReturnCommand,
  loadToolTransferState,
  resetToolTransferState,
  saveLastReturnCommand,
  saveScenarioState,
  syncHandoverToWorkbench,
} from '@/domain/tool-transfer-store'

const route = useRoute()

const state = ref<ToolTransferState>(loadToolTransferState())
const busy = ref(false)
const scenarioRunning = ref(false)
const notice = ref<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null)
const queryKey = ref(String(route.query.q ?? ORIGINAL_LOAN_T7_ID))
const queryView = ref<CustodyQueryView>(queryOriginalLoan(state.value, queryKey.value))
const lockBrief = ref<CabinetLockBrief | null>(null)
const report = ref<ScenarioReport | null>(null)
const returnCommand = ref<ToolTransferCommand | null>(loadLastReturnCommand())
const activeLockSessionId = ref<string | null>(null)
const staleDetail = ref<Record<string, unknown> | null>(null)

const tool = computed(() => state.value.tools[T7_CODE])
const handover = computed(() => Object.values(state.value.handovers)[0])
const eligibility = computed(() => evaluateRelendEligibility(state.value, T7_CODE))
const transferExists = computed(() => Boolean(state.value.transfers[TRANSFER_T7_ID]))
const cycleIndex = computed(() => CYCLE_FLOW.findIndex((step) => step.status === tool.value.cycleStatus))
const cycleLabel = computed(() => CYCLE_STATUS_LABEL[tool.value.cycleStatus])
const inspectionLabel = computed(
  () =>
    ({
      PENDING: '待库管点验',
      MATCH: '点验一致',
      MISMATCH: '点验差异，冻结资格',
    })[tool.value.inspectionStatus],
)
const handoverStatusLabel = computed(() => {
  switch (handover.value?.status) {
    case 'COMPLETE':
      return '已闭环'
    case 'CONTINUED_WITH_EVIDENCE':
      return '已凭证据继续交班'
    default:
      return '待现场证据/签名'
  }
})
const handoverStatusClass = computed(() => ({
  ok: handover.value?.status === 'COMPLETE',
  warn: handover.value?.status === 'CONTINUED_WITH_EVIDENCE',
  pending: handover.value?.status === 'OPEN',
}))
const events = computed(() => [...state.value.events].slice(-45).reverse())

function cid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function formatTime(value?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function refreshQuery(): void {
  queryView.value = queryOriginalLoan(state.value, queryKey.value)
}

function doQuery(): void {
  refreshQuery()
  if (!queryView.value.found) {
    notice.value = { tone: 'error', text: queryView.value.message }
  }
}

function useQueryKey(key: string): void {
  queryKey.value = key
  refreshQuery()
}

async function execute(command: ToolTransferCommand, successText?: string): Promise<ExecutionResult | null> {
  if (busy.value) return null
  busy.value = true
  notice.value = null
  try {
    const result = await dispatchToolTransfer(command)
    state.value = result.state
    refreshQuery()
    if (result.ok) {
      staleDetail.value = null
      notice.value = { tone: 'ok', text: successText ?? '操作已通过规则校验并落盘' }
    } else {
      staleDetail.value = result.details ?? null
      notice.value = { tone: 'error', text: `[${result.code}] ${result.message}` }
    }
    return result
  } catch (error) {
    notice.value = {
      tone: 'error',
      text: error instanceof Error ? error.message : '操作失败，请重试',
    }
    return null
  } finally {
    busy.value = false
  }
}

async function resetDemo(): Promise<void> {
  const seed = resetToolTransferState()
  state.value = seed
  queryKey.value = ORIGINAL_LOAN_T7_ID
  refreshQuery()
  lockBrief.value = null
  report.value = null
  returnCommand.value = null
  clearLastReturnCommand()
  activeLockSessionId.value = null
  staleDetail.value = null
  notice.value = { tone: 'info', text: '已恢复 T7 初始演练数据：甲已领出，转借凭据待乙签收。' }
  await syncHandoverToWorkbench(seed)
}

async function runPrescribedScenario(): Promise<void> {
  if (busy.value || scenarioRunning.value) return
  scenarioRunning.value = true
  busy.value = true
  notice.value = null
  try {
    const scenarioReport = runT7Scenario()
    report.value = scenarioReport
    state.value = scenarioReport.finalState
    await saveScenarioState(scenarioReport.finalState)
    queryKey.value = ORIGINAL_LOAN_T7_ID
    refreshQuery()
    activeLockSessionId.value = 'LOCK-T7-AGAIN'
    lockBrief.value = getCabinetLockBrief(
      scenarioReport.finalState,
      SHARED_CABINET_ID,
      T7_CODE,
      'CRED-T7-C-001',
      'LOCK-T7-AGAIN',
    )
    staleDetail.value = null
    notice.value = scenarioReport.passed
      ? { tone: 'ok', text: 'T7 规定剧本全部断言通过；最终保管人为丙，迟到签收未改变交割结果。' }
      : { tone: 'error', text: '剧本存在失败断言，请查看下方验证卡片。' }
  } catch (error) {
    notice.value = { tone: 'error', text: error instanceof Error ? error.message : '剧本执行失败' }
  } finally {
    scenarioRunning.value = false
    busy.value = false
  }
}

function createTransfer(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'CREATE_TRANSFER',
      commandId: cid('ui-create-transfer'),
      transferId: TRANSFER_T7_ID,
      credentialId: TRANSFER_CREDENTIAL_T7_ID,
      dispatchCredentialId: OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
      toolCode: T7_CODE,
      originalLoanId: ORIGINAL_LOAN_T7_ID,
      fromActorId: 'jia',
      toActorId: 'yi',
    },
    '已新增工具转借办理：乙的签收凭据和甲旧窗口发运凭据已生成，签收结果回写交班清单。',
  )
}

function physicalReceive(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'RECORD_PHYSICAL_RECEIPT',
      commandId: cid('ui-physical'),
      transferId: TRANSFER_T7_ID,
      actorId: 'yi',
      deviceId: '乙-旧手机1',
      evidenceId: 'EV-UI-B-PHYS',
      evidenceCode: 'OFFLINE-T7-YI-UI',
    },
    '已登记乙离线取得 T7；此时实物保管人更新为乙，但数字签收仍可迟到补回。',
  )
}

function signYi(phone: 1 | 2): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'SIGN_TRANSFER',
      commandId: cid(`ui-yi-sign-${phone}`),
      transferId: TRANSFER_T7_ID,
      actorId: 'yi',
      signatureId: 'SIG-YI-T7-001',
      evidenceId: phone === 1 ? 'EV-UI-YI-SIG-1' : 'EV-UI-YI-SIG-2',
      deviceId: phone === 1 ? '乙-旧手机1' : '乙-旧手机2',
    },
    phone === 1
      ? '乙的转借签收已回写交班清单；若发生在丙交割后，将标记为迟到历史签收。'
      : '第二部旧手机提交同一签名：按 signatureId 幂等去重，不重复回写。',
  )
}

function ingestJiaReceipt(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'INGEST_TRANSFEROR_RECEIPT',
      commandId: cid('ui-jia-receipt'),
      transferId: TRANSFER_T7_ID,
      actorId: 'jia',
      receiptId: 'RCPT-JIA-T7-001',
      evidenceId: 'EV-UI-JIA-RECEIPT',
      deviceId: '甲-值班手机',
    },
    '甲手机迟到的转借回执已按 receiptId 幂等补录。',
  )
}

function submitReturn(): Promise<ExecutionResult | null> {
  const command: ToolTransferCommand = {
    kind: 'SUBMIT_TOOL_RETURN',
    commandId: cid('ui-return'),
    returnId: 'RET-T7-B-001',
    toolCode: T7_CODE,
    originalLoanId: ORIGINAL_LOAN_T7_ID,
    transferId: TRANSFER_T7_ID,
    returnedByActorId: 'yi',
    cabinetId: SHARED_CABINET_ID,
    depositEvidenceId: 'EV-UI-DEP-1',
    depositCode: 'DEP-T7-RET-UI',
    depositNote: '乙回库时把 T7 实际放进一号共管柜',
  }
  returnCommand.value = command
  saveLastReturnCommand(command)
  return execute(command, '归还入柜已受理并回补一次库存；可使用同一请求重试查询原单回执。')
}

function retryReturn(): Promise<ExecutionResult | null> {
  if (!returnCommand.value) return Promise.resolve(null)
  return execute(returnCommand.value, '同一 commandId 重试：返回首次归还签收，不重复增加库存。')
}

function duplicateReturn(): Promise<ExecutionResult | null> {
  const base = returnCommand.value ?? {
    kind: 'SUBMIT_TOOL_RETURN' as const,
    returnId: 'RET-T7-B-001',
    toolCode: T7_CODE,
    originalLoanId: ORIGINAL_LOAN_T7_ID,
    transferId: TRANSFER_T7_ID,
    returnedByActorId: 'yi',
    cabinetId: SHARED_CABINET_ID,
    depositEvidenceId: 'EV-UI-DEP-1',
  }
  const command: ToolTransferCommand = { ...base, commandId: cid('ui-return-duplicate') }
  return execute(command, '新请求重复提交同一 returnId：引擎识别为同一归还，库存回补仍只保留一次。')
}

function keeperWitness(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'WITNESS_CABINET_DEPOSIT',
      commandId: cid('ui-witness'),
      returnId: 'RET-T7-B-001',
      toolCode: T7_CODE,
      keeperId: 'keeper',
      witnessId: 'WIT-T7-KEEPER-001',
      witnessEvidenceId: 'EV-UI-WIT-1',
      deviceId: '库管-柜锁终端',
      note: '库管现场见证 T7 已实际放入共管柜',
    },
    '库管入柜见证已回写交班清单，T7 进入可再借资格；这是解除丙等待的关键证据。',
  )
}

function keeperCheck(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'KEEPER_POINT_CHECK',
      commandId: cid('ui-check'),
      returnId: 'RET-T7-B-001',
      toolCode: T7_CODE,
      keeperId: 'keeper',
      checkId: 'CHK-T7-001',
      evidenceId: 'EV-UI-CHECK-1',
      result: 'MATCH',
      note: '库管点验：T7、格口与凭据一致',
    },
    '库管点验已单独记录；它不替代借用人签字，也不阻塞已有见证下的交班。',
  )
}

function continueHandover(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'CONTINUE_HANDOVER',
      commandId: cid('ui-continue'),
      handoverId: 'HAND-T7-20261208-SHIFT',
      actorId: 'duty',
      note: '凭库管入柜现场证据继续交班',
    },
    '交班清单已凭现有库管见证继续；仍欠的乙签名和库管点验继续显示。',
  )
}

function earlyCreateRelend(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'CREATE_RELEND_LOAN',
      commandId: cid('ui-early-c'),
      toolCode: T7_CODE,
      loanId: `LOAN-T7-C-EARLY-${Date.now().toString(36)}`,
      borrowerActorId: 'bing',
      issuedByActorId: 'duty',
    },
    '该请求应被状态规则拦截。',
  )
}

function createRelend(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'CREATE_RELEND_LOAN',
      commandId: cid('ui-c-create'),
      toolCode: T7_CODE,
      loanId: 'LOAN-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      borrowerActorId: 'bing',
      issuedByActorId: 'duty',
    },
    '丙的可兑现新借凭据已开出；T7 仍在柜中，兑现前不会形成第二位保管人。',
  )
}

async function openCabinetLock(): Promise<ExecutionResult | null> {
  const sessionId = cid('LOCK-T7')
  activeLockSessionId.value = sessionId
  const result = await execute(
    {
      kind: 'OPEN_CABINET_LOCK',
      commandId: cid('ui-lock-open'),
      cabinetId: SHARED_CABINET_ID,
      toolCode: T7_CODE,
      keeperId: 'keeper',
      lockSessionId: sessionId,
      credentialId: 'CRED-T7-C-001',
    },
    '柜锁会话已建立；系统已核验库管发放资格与丙凭据状态。',
  )
  if (result?.ok) {
    lockBrief.value = getCabinetLockBrief(
      state.value,
      SHARED_CABINET_ID,
      T7_CODE,
      'CRED-T7-C-001',
      sessionId,
    )
  }
  return result
}

async function redeemRelend(): Promise<ExecutionResult | null> {
  const result = await execute(
    {
      kind: 'REDEEM_RELEND_LOAN',
      commandId: cid('ui-c-redeem'),
      loanId: 'LOAN-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      keeperId: 'keeper',
      lockSessionId: activeLockSessionId.value ?? undefined,
      redemptionId: 'RD-T7-C-001',
      deliveryLocation: '一号共管柜柜口',
    },
    '库管已开柜并将 T7 实际交付丙；T7 现在只有丙一位当前保管人。',
  )
  if (result?.ok) {
    lockBrief.value = getCabinetLockBrief(
      state.value,
      SHARED_CABINET_ID,
      T7_CODE,
      'CRED-T7-C-001',
      activeLockSessionId.value ?? undefined,
    )
  }
  return result
}

function signRelend(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'SIGN_RELEND_LOAN',
      commandId: cid('ui-c-sign'),
      loanId: 'LOAN-T7-C-001',
      credentialId: 'CRED-T7-C-001',
      actorId: 'bing',
      signatureId: 'SIG-BING-T7-001',
      deviceId: '丙-手机',
    },
    '丙的借用人签字已单独记录，与库管点验互不替代。',
  )
}

function staleUse(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'USE_WINDOW_CREDENTIAL',
      commandId: cid('ui-stale-use'),
      credentialId: OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
      expectedCredentialVersion: 1,
      action: 'DISPATCH_T7_TO_YI',
    },
    '旧凭据请求已被拒绝；请交回原凭据。',
  )
}

function surrenderOldCredential(): Promise<ExecutionResult | null> {
  return execute(
    {
      kind: 'SURRENDER_CREDENTIAL',
      commandId: cid('ui-return-credential'),
      credentialId: OLD_WINDOW_DISPATCH_CREDENTIAL_ID,
      actorId: 'jia',
      reason: '柜内资格已发生变更，旧窗口交回原凭据，不能再次发走工具',
    },
    '原凭据已交回并标记 RETURNED；T7 保管链未被旧窗口改变。',
  )
}

function reloadFromStorage(): void {
  if (busy.value || scenarioRunning.value) return
  state.value = loadToolTransferState()
  refreshQuery()
  if (lockBrief.value) {
    lockBrief.value = getCabinetLockBrief(
      state.value,
      SHARED_CABINET_ID,
      T7_CODE,
      'CRED-T7-C-001',
      activeLockSessionId.value ?? undefined,
    )
  }
}

function handleStorageChange(event: StorageEvent): void {
  if (!event.key || event.key === 'patrol-notes:tool-transfer:v1') reloadFromStorage()
}

function handleVisibilityChange(): void {
  if (document.visibilityState === 'visible') reloadFromStorage()
}

onMounted(() => {
  refreshQuery()
  void syncHandoverToWorkbench(state.value)
  window.addEventListener('storage', handleStorageChange)
  window.addEventListener('focus', reloadFromStorage)
  document.addEventListener('visibilitychange', handleVisibilityChange)
})

onUnmounted(() => {
  window.removeEventListener('storage', handleStorageChange)
  window.removeEventListener('focus', reloadFromStorage)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})
</script>

<style scoped>
.tt-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.tt-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.tt-eyebrow {
  color: #175849;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.tt-header h2 {
  margin: 4px 0 6px;
}
.tt-header p {
  margin: 0;
  max-width: 860px;
  color: #50665e;
  font-size: 13px;
  line-height: 1.7;
}
.tt-header-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.tt-notice {
  border: 1px solid;
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 13px;
  line-height: 1.6;
}
.tt-notice.ok {
  background: #ecfdf3;
  border-color: #86efac;
  color: #166534;
}
.tt-notice.error {
  background: #fef2f2;
  border-color: #fca5a5;
  color: #991b1b;
}
.tt-notice.info {
  background: #eff6ff;
  border-color: #93c5fd;
  color: #1e40af;
}
.tt-create-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid #9fcfb8;
  background: linear-gradient(135deg, #ecfdf3, #f0f7f2);
}
.tt-create-hero strong {
  color: #163e32;
  font-size: 16px;
}
.tt-create-hero p {
  margin: 5px 0 0;
  color: #50665e;
  font-size: 13px;
  line-height: 1.6;
}
.tt-create-hero .btn {
  white-space: nowrap;
  min-height: 44px;
}
@media (max-width: 640px) {
  .tt-create-hero {
    flex-direction: column;
    align-items: stretch;
  }
  .tt-create-hero .btn {
    width: 100%;
  }
}
.tt-grid {
  display: grid;
  gap: 14px;
}
.tt-top-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.tt-middle-grid {
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
}
.tt-bottom-grid {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
}
.tt-card {
  background: #fff;
  border: 1px solid #cfdbd5;
  border-radius: 14px;
  padding: 16px;
  min-width: 0;
  box-shadow: 0 8px 24px rgba(23, 60, 50, 0.05);
}
.tt-card h3 {
  margin: 0 0 12px;
  font-size: 17px;
  color: #192e27;
}
.tt-card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.tt-card-head h3 {
  margin-bottom: 0;
}
.tt-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  background: #eef2f7;
  color: #475569;
}
.tt-badge.ok {
  background: #dcfce7;
  color: #166534;
}
.tt-badge.bad {
  background: #fee2e2;
  color: #991b1b;
}
.tt-badge.warn {
  background: #fef3c7;
  color: #92400e;
}
.tt-badge.pending {
  background: #e0f2fe;
  color: #075985;
}
.tt-stepper {
  list-style: none;
  margin: 8px 0 14px;
  padding: 0;
  display: flex;
  justify-content: space-between;
  gap: 4px;
}
.tt-stepper li {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
  color: #7a8a83;
  font-size: 12px;
}
.tt-stepper li:not(:last-child)::after {
  content: '';
  position: absolute;
  top: 17px;
  left: calc(50% + 18px);
  right: calc(-50% + 18px);
  height: 2px;
  background: #d8e2dc;
  z-index: 0;
}
.tt-stepper li.done:not(:last-child)::after {
  background: #2f855a;
}
.tt-step-dot {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: #eef2f0;
  border: 1px solid #cfdbd5;
  font-weight: 800;
  position: relative;
  z-index: 1;
}
.tt-stepper li.done .tt-step-dot {
  background: #175849;
  border-color: #175849;
  color: #fff;
}
.tt-stepper li.active .tt-step-dot {
  background: #fff;
  border: 3px solid #b45309;
  color: #92400e;
  box-shadow: 0 0 0 4px #fef3c7;
}
.tt-stepper li.active label {
  color: #92400e;
  font-weight: 800;
}
.tt-status-line {
  margin: 8px 0;
  font-size: 14px;
}
.tt-hint,
.tt-sub,
.tt-empty {
  color: #50665e;
  font-size: 12px;
  line-height: 1.65;
}
.tt-custody {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px;
  border-radius: 12px;
  background: linear-gradient(135deg, #f0f7f2, #f8faf7);
  border: 1px solid #d8e6dd;
}
.tt-avatar {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  background: #175849;
  color: #fff;
  font-size: 20px;
  font-weight: 800;
  flex-shrink: 0;
}
.tt-avatar.cabinet {
  background: #92400e;
}
.tt-custody-text strong {
  font-size: 18px;
}
.tt-custody-text p {
  margin: 4px 0;
  font-size: 13px;
  line-height: 1.55;
}
.tt-custody-text small {
  color: #64748b;
}
.tt-meta {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  gap: 6px 10px;
  margin: 12px 0 0;
  font-size: 12px;
}
.tt-meta dt {
  color: #64748b;
}
.tt-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
  line-height: 1.55;
}
.tt-query {
  display: flex;
  gap: 8px;
}
.tt-query input {
  flex: 1;
  min-width: 0;
  border: 1px solid #9eafa4;
  border-radius: 8px;
  padding: 9px 10px;
  font: inherit;
  font-size: 13px;
}
.tt-quick-query {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 8px 0;
}
.tt-quick-query .link {
  min-height: auto;
  padding: 0;
  font-size: 12px;
}
.tt-query-message {
  margin: 8px 0;
  font-size: 13px;
  line-height: 1.6;
}
.tt-query-result {
  border-top: 1px dashed #cfdbd5;
  padding-top: 8px;
  font-size: 13px;
}
.tt-missing {
  color: #b42318;
  font-weight: 700;
}
.tt-ok-text {
  color: #166534;
}
.tt-return-receipt {
  margin: 8px 0;
  padding: 8px 10px;
  border-radius: 9px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
  font-size: 12px;
  line-height: 1.55;
}
.tt-wait-hints,
.tt-eligibility {
  margin: 10px 0;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid #fde68a;
  background: #fffbeb;
  font-size: 12px;
  line-height: 1.6;
  color: #78350f;
}
.tt-wait-hints strong,
.tt-eligibility strong {
  display: block;
  margin-bottom: 4px;
  font-size: 13px;
}
.tt-wait-hints p,
.tt-eligibility p {
  margin: 3px 0;
}
.tt-eligibility.ready {
  border-color: #86efac;
  background: #f0fdf4;
  color: #166534;
}
.tt-chain-list {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.tt-checklist {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 430px;
  overflow: auto;
}
.tt-checklist li {
  display: flex;
  gap: 10px;
  padding: 10px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fbfdfb;
}
.tt-checklist li[data-state='DONE'] {
  border-color: #bbf7d0;
  background: #f0fdf4;
}
.tt-checklist li[data-state='PENDING'] {
  border-color: #fde68a;
  background: #fffbeb;
}
.tt-check-mark {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-weight: 900;
  background: #e2e8f0;
  color: #475569;
  flex-shrink: 0;
}
li[data-state='DONE'] .tt-check-mark {
  background: #16a34a;
  color: #fff;
}
li[data-state='PENDING'] .tt-check-mark {
  background: #f59e0b;
  color: #fff;
}
.tt-check-content {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tt-check-content strong {
  font-size: 13px;
}
.tt-check-content small {
  color: #64748b;
  font-size: 12px;
  line-height: 1.5;
}
.tt-evidence {
  color: #175849 !important;
}
.tt-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 12px 0 6px;
}
.tt-writebacks {
  margin-top: 10px;
  border-top: 1px solid #e2e8f0;
  padding-top: 8px;
  font-size: 12px;
}
.tt-writebacks summary,
.tt-step-details summary {
  cursor: pointer;
  font-weight: 700;
  color: #175849;
  padding: 4px 0;
}
.tt-writebacks ol,
.tt-step-details ol {
  margin: 8px 0 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tt-writebacks li {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 8px;
  line-height: 1.55;
}
.tt-writebacks time,
.tt-event-list time {
  color: #64748b;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}
.tt-action-group {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 12px;
  background: #fcfdfc;
}
.tt-action-group h4 {
  margin: 0 0 10px;
  font-size: 13px;
  color: #344e40;
}
.tt-created-tag {
  display: inline-flex;
  align-items: center;
  padding: 8px 12px;
  border-radius: 999px;
  background: #dcfce7;
  border: 1px solid #86efac;
  color: #166534;
  font-size: 12px;
  font-weight: 700;
}
.tt-button-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.tt-button-row .btn {
  min-height: 40px;
  padding: 8px 12px;
  font-size: 13px;
}
.tt-danger-group {
  border-color: #fecaca;
  background: #fff7f7;
}
.tt-debug {
  margin: 10px 0 0;
  max-height: 220px;
  overflow: auto;
  background: #1e293b;
  color: #e2e8f0;
  border-radius: 10px;
  padding: 10px;
  font-size: 11px;
  line-height: 1.5;
}
.tt-report {
  background: #fff;
  border: 1px solid #bbf7d0;
  border-radius: 14px;
  padding: 16px;
}
.tt-report-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.tt-report-head h3 {
  margin: 0;
}
.tt-assert-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 8px;
  margin: 12px 0;
}
.tt-assert {
  display: flex;
  gap: 9px;
  border-radius: 10px;
  padding: 9px 10px;
  border: 1px solid;
}
.tt-assert.ok {
  background: #f0fdf4;
  border-color: #bbf7d0;
}
.tt-assert.bad {
  background: #fef2f2;
  border-color: #fecaca;
}
.tt-assert-mark {
  font-weight: 900;
}
.tt-assert.ok .tt-assert-mark {
  color: #16a34a;
}
.tt-assert.bad .tt-assert-mark {
  color: #dc2626;
}
.tt-assert strong {
  display: block;
  font-size: 12px;
  line-height: 1.4;
}
.tt-assert small {
  display: block;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.tt-alt-wait {
  font-size: 12px;
  color: #92400e;
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 10px;
  padding: 9px 11px;
  line-height: 1.6;
}
.tt-step-details li {
  font-size: 12px;
  display: flex;
  gap: 8px;
  align-items: baseline;
}
.tt-step-details li.fail {
  color: #b42318;
}
.tt-step-details li span {
  font-family: ui-monospace, monospace;
  font-weight: 800;
}
.tt-lock-explain {
  margin: 0 0 10px;
  padding: 10px;
  border-radius: 10px;
  background: #f0f7f2;
  border: 1px solid #d8e6dd;
  font-size: 13px;
  line-height: 1.7;
}
.tt-event-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 420px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.tt-event-list li {
  display: grid;
  grid-template-columns: 78px 150px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  padding: 8px;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
  background: #fbfdfb;
  font-size: 12px;
  line-height: 1.5;
}
.tt-event-type {
  color: #175849;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  overflow-wrap: anywhere;
}
.tt-event-summary {
  overflow-wrap: anywhere;
}
@media (max-width: 1100px) {
  .tt-top-grid,
  .tt-middle-grid,
  .tt-bottom-grid {
    grid-template-columns: 1fr;
  }
  .tt-checklist {
    max-height: none;
  }
}
@media (max-width: 640px) {
  .tt-card {
    padding: 13px;
    border-radius: 12px;
  }
  .tt-header-actions .btn {
    flex: 1;
  }
  .tt-query {
    flex-direction: column;
  }
  .tt-query .btn {
    width: 100%;
  }
  .tt-stepper {
    gap: 2px;
  }
  .tt-stepper li {
    font-size: 10px;
  }
  .tt-step-dot {
    width: 28px;
    height: 28px;
    font-size: 12px;
  }
  .tt-stepper li:not(:last-child)::after {
    top: 14px;
    left: calc(50% + 15px);
    right: calc(-50% + 15px);
  }
  .tt-event-list li {
    grid-template-columns: 1fr;
    gap: 2px;
  }
  .tt-writebacks li {
    grid-template-columns: 1fr;
    gap: 2px;
  }
}
</style>
