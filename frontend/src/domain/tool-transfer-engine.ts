/**
 * T7 工具转借、共管柜入柜与再借用的纯领域引擎。
 *
 * 设计目标：
 * - 所有状态迁移都经过命令校验，拒绝并发窗口、重复归还和双重可兑现借单。
 * - 命令 ID 用于响应中断后的原样重试；returnId / signatureId 用于跨请求幂等。
 * - 迟到签收只补全历史链，不回写已经实际交割后的当前保管人。
 * - 引擎不依赖浏览器，可由 Vue 页面和 Node 检查脚本共同使用。
 */

export const TOOL_TRANSFER_SCHEMA_VERSION = 1
export const T7_CODE = 'T7'
export const SHARED_CABINET_ID = 'CAB-SHARED-01'
export const SHARED_CABINET_NAME = '一号共管柜'
export const HANDOVER_T7_ID = 'HAND-T7-20261208-SHIFT'
export const HANDOVER_T7_CODE = 'HAND-T7-20261208'
export const ORIGINAL_LOAN_T7_ID = 'LOAN-T7-20261208-JIA'
export const TRANSFER_T7_ID = 'XFR-T7-JIA-YI-001'
export const TRANSFER_CREDENTIAL_T7_ID = 'CRED-XFR-T7-JIA-YI'
export const ORIGINAL_CREDENTIAL_T7_ID = 'CRED-LOAN-T7-JIA'
export const OLD_WINDOW_DISPATCH_CREDENTIAL_ID = 'CRED-T7-OLD-WINDOW-DISPATCH'

export const FIXED_SEED_TIME = '2026-12-08T09:00:00+08:00'
const SEED_LOAN_TIME = '2026-12-08T08:12:00+08:00'
const SEED_TRANSFER_TIME = '2026-12-08T08:40:00+08:00'

export type ActorRole = 'transferor' | 'receiver' | 'borrower' | 'keeper' | 'duty'

export interface Actor {
  id: string
  name: string
  role: ActorRole
  devices: string[]
}

export type CycleStatus =
  | 'PICKED_UP'
  | 'TRANSFER_IN_TRANSIT'
  | 'CABINET_DEPOSITED'
  | 'READY_TO_RELEND'
  | 'RELENTED'

export const CYCLE_STATUS_LABEL: Record<CycleStatus, string> = {
  PICKED_UP: '领出',
  TRANSFER_IN_TRANSIT: '转交在途',
  CABINET_DEPOSITED: '入柜',
  READY_TO_RELEND: '可再借',
  RELENTED: '已再借',
}

export const CYCLE_FLOW: Array<{ status: CycleStatus; label: string }> = [
  { status: 'PICKED_UP', label: '领出' },
  { status: 'TRANSFER_IN_TRANSIT', label: '转交在途' },
  { status: 'CABINET_DEPOSITED', label: '入柜' },
  { status: 'READY_TO_RELEND', label: '可再借' },
  { status: 'RELENTED', label: '已再借' },
]

export type CredentialKind =
  | 'ORIGINAL_BORROW'
  | 'TRANSFER_RECEIPT'
  | 'RELEND_PICKUP'
  | 'WINDOW_DISPATCH'

export type CredentialStatus =
  | 'ISSUED'
  | 'SIGNED'
  | 'REDEEMED'
  | 'RETURNED'
  | 'SUPERSEDED'
  | 'CANCELLED'

export type TransferStatus =
  | 'ISSUED'
  | 'PHYSICALLY_RECEIVED'
  | 'DEPOSITED'
  | 'SIGNED'
  | 'SIGNED_LATE'

export type HandoverStatus = 'OPEN' | 'CONTINUED_WITH_EVIDENCE' | 'COMPLETE'

export interface CustodyState {
  holderId: string
  holderName: string
  kind: 'person' | 'cabinet'
  location: string
  since: string
  sourceEventId?: string
  note?: string
}

export interface CabinetRecord {
  id: string
  name: string
  status: 'ACTIVE' | 'MAINTENANCE' | 'LOCKED'
  keeperId: string
  keeperName: string
  qualificationVersion: number
}

export interface ToolRecord {
  code: string
  name: string
  cabinetId: string
  cabinetName: string
  cycleStatus: CycleStatus
  custody: CustodyState
  totalQuantity: number
  inStockQuantity: number
  reservedQuantity: number
  stockVersion: number
  replenishmentCount: number
  inspectionStatus: 'PENDING' | 'MATCH' | 'MISMATCH'
  qualificationVersion: number
  activeLoanId?: string
  reservedLoanId?: string
  reservedCredentialId?: string
}

export interface LoanRecord {
  id: string
  toolCode: string
  chainId: string
  kind: 'ORIGINAL' | 'RELEND'
  borrowerId: string
  borrowerName: string
  status: string
  stage: CycleStatus
  createdAt: string
  issuedAt?: string
  pickedUpAt?: string
  deliveredAt?: string
  returnedAt?: string
  chainReturnedAt?: string
  signedAt?: string
  credentialId?: string
  transferId?: string
  parentLoanId?: string
  idempotencyKey?: string
}

export interface TransferOrder {
  id: string
  toolCode: string
  originalLoanId: string
  chainId: string
  fromActorId: string
  fromName: string
  toActorId: string
  toName: string
  status: TransferStatus
  createdAt: string
  issuedAt: string
  credentialId: string
  dispatchCredentialId?: string
  physicalReceivedAt?: string
  physicalEvidenceId?: string
  depositedAt?: string
  depositReturnId?: string
  receiverSignedAt?: string
  receiverSignatureId?: string
  receiverDeviceId?: string
  lateArrivalAt?: string
  transferorReceiptAt?: string
  transferorReceiptId?: string
  transferorDeviceId?: string
  version: number
}

export interface Credential {
  id: string
  kind: CredentialKind
  toolCode: string
  loanId?: string
  transferId?: string
  holderId: string
  holderName: string
  issuerId: string
  issuerName: string
  status: CredentialStatus
  version: number
  createdAt: string
  updatedAt: string
  redeemable: boolean
  redeemedAt?: string
  returnedAt?: string
  signedAt?: string
  signatureId?: string
  metadata?: Record<string, string>
}

export type EvidenceType =
  | 'LOAN_ISSUED'
  | 'TRANSFER_CREATED'
  | 'TRANSFER_PHYSICAL_HANDOVER'
  | 'TRANSFER_SIGNATURE'
  | 'TRANSFEROR_RECEIPT'
  | 'CABINET_DEPOSIT'
  | 'KEEPER_CABINET_WITNESS'
  | 'KEEPER_POINT_CHECK'
  | 'RELEND_CREDENTIAL_ISSUED'
  | 'CABINET_LOCK_OPENED'
  | 'LOAN_DELIVERY'
  | 'LOAN_SIGNATURE'
  | 'CREDENTIAL_RETURNED'
  | 'HANDOVER_CONTINUED'

export interface EvidenceRecord {
  id: string
  type: EvidenceType
  toolCode: string
  actorId: string
  actorName: string
  occurredAt: string
  recordedAt: string
  deviceId?: string
  witnessActorId?: string
  witnessName?: string
  code?: string
  note?: string
  relatedId?: string
  payload?: Record<string, unknown>
}

export interface ReturnRecord {
  id: string
  toolCode: string
  originalLoanId: string
  transferId?: string
  returnedByActorId: string
  returnedByName: string
  cabinetId: string
  status: 'DEPOSITED' | 'WITNESSED' | 'CHECKED'
  submittedAt: string
  recordedAt: string
  depositEvidenceId: string
  witnessEvidenceId?: string
  witnessActorId?: string
  inspectionEvidenceId?: string
  stockMovementId: string
  commandIds: string[]
  receiptCode: string
}

export interface StockMovement {
  id: string
  toolCode: string
  type: 'INITIAL_ALLOCATE' | 'REPLENISH' | 'ALLOCATE' | 'RESERVE' | 'RELEASE'
  delta: number
  at: string
  relatedId: string
  commandId: string
  note?: string
}

export interface LockSession {
  id: string
  cabinetId: string
  toolCode: string
  keeperId: string
  keeperName: string
  openedAt: string
  status: 'OPEN' | 'CONSUMED' | 'CLOSED'
  credentialId?: string
  eventId: string
  closedAt?: string
}

export interface HandoverItem {
  key: string
  label: string
  state: 'PENDING' | 'DONE' | 'BLOCKED'
  required: boolean
  evidenceIds: string[]
  actorId?: string
  updatedAt?: string
  detail?: string
}

export interface HandoverWriteback {
  id: string
  at: string
  text: string
  kind: string
  evidenceId?: string
  commandId?: string
}

export interface HandoverChecklist {
  id: string
  code: string
  title: string
  shiftDate: string
  location: string
  fromActorId: string
  fromName: string
  toActorId: string
  toName: string
  toolCode: string
  status: HandoverStatus
  version: number
  continuedAt?: string
  items: HandoverItem[]
  writebacks: HandoverWriteback[]
}

export interface DomainEvent {
  id: string
  seq: number
  type: string
  at: string
  recordedAt: string
  summary: string
  actorId?: string
  toolCode?: string
  commandId?: string
  data?: Record<string, unknown>
}

export interface ProcessedCommand {
  commandId: string
  at: string
  ok: true
  data?: unknown
}

export interface ToolTransferState {
  schemaVersion: number
  seq: number
  version: number
  createdAt: string
  updatedAt: string
  actors: Record<string, Actor>
  cabinets: Record<string, CabinetRecord>
  tools: Record<string, ToolRecord>
  loans: Record<string, LoanRecord>
  transfers: Record<string, TransferOrder>
  credentials: Record<string, Credential>
  evidence: Record<string, EvidenceRecord>
  returns: Record<string, ReturnRecord>
  handovers: Record<string, HandoverChecklist>
  events: DomainEvent[]
  stockMovements: StockMovement[]
  lockSessions: LockSession[]
  processedCommands: Record<string, ProcessedCommand>
}

export type ErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'STALE_STATE'
  | 'STALE_CREDENTIAL'
  | 'CONFLICT'
  | 'PERMISSION_DENIED'
  | 'RELEND_NOT_ELIGIBLE'
  | 'HANDOVER_WAIT_EVIDENCE'

export class ToolTransferCommandError extends Error {
  code: ErrorCode
  details?: Record<string, unknown>

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'ToolTransferCommandError'
    this.code = code
    this.details = details
  }
}

export type ExecutionResult =
  | { ok: true; state: ToolTransferState; data?: unknown; cached?: boolean }
  | { ok: false; code: ErrorCode; message: string; state: ToolTransferState; details?: Record<string, unknown> }

interface CommandBase {
  commandId: string
  occurredAt?: string
  expectedStateVersion?: number
}

export interface CreateTransferCommand extends CommandBase {
  kind: 'CREATE_TRANSFER'
  transferId?: string
  credentialId?: string
  dispatchCredentialId?: string
  toolCode?: string
  originalLoanId?: string
  fromActorId?: string
  toActorId?: string
  handoverId?: string
}

export interface RecordPhysicalReceiptCommand extends CommandBase {
  kind: 'RECORD_PHYSICAL_RECEIPT'
  transferId?: string
  actorId?: string
  deviceId?: string
  evidenceId?: string
  evidenceCode?: string
}

export interface SignTransferCommand extends CommandBase {
  kind: 'SIGN_TRANSFER'
  transferId?: string
  actorId?: string
  signatureId: string
  evidenceId?: string
  deviceId?: string
  arrivedAt?: string
}

export interface IngestTransferorReceiptCommand extends CommandBase {
  kind: 'INGEST_TRANSFEROR_RECEIPT'
  transferId?: string
  actorId?: string
  receiptId: string
  evidenceId?: string
  deviceId?: string
  arrivedAt?: string
}

export interface ReturnDepositWitness {
  keeperId: string
  witnessEvidenceId: string
  witnessId?: string
  occurredAt?: string
  deviceId?: string
  note?: string
}

export interface SubmitToolReturnCommand extends CommandBase {
  kind: 'SUBMIT_TOOL_RETURN'
  returnId: string
  toolCode?: string
  originalLoanId?: string
  transferId?: string
  returnedByActorId?: string
  cabinetId?: string
  depositEvidenceId?: string
  depositCode?: string
  depositNote?: string
  keeperWitness?: ReturnDepositWitness
}

export interface WitnessCabinetDepositCommand extends CommandBase {
  kind: 'WITNESS_CABINET_DEPOSIT'
  returnId?: string
  toolCode?: string
  keeperId?: string
  witnessId?: string
  witnessEvidenceId?: string
  deviceId?: string
  note?: string
}

export interface KeeperPointCheckCommand extends CommandBase {
  kind: 'KEEPER_POINT_CHECK'
  returnId?: string
  toolCode?: string
  keeperId?: string
  checkId: string
  evidenceId?: string
  result: 'MATCH' | 'MISMATCH'
  note?: string
}

export interface ContinueHandoverCommand extends CommandBase {
  kind: 'CONTINUE_HANDOVER'
  handoverId?: string
  actorId?: string
  note?: string
}

export interface CreateRelendLoanCommand extends CommandBase {
  kind: 'CREATE_RELEND_LOAN'
  toolCode?: string
  loanId?: string
  credentialId?: string
  borrowerActorId?: string
  issuedByActorId?: string
  idempotencyKey?: string
}

export interface OpenCabinetLockCommand extends CommandBase {
  kind: 'OPEN_CABINET_LOCK'
  cabinetId?: string
  toolCode?: string
  keeperId?: string
  lockSessionId?: string
  credentialId?: string
}

export interface RedeemRelendLoanCommand extends CommandBase {
  kind: 'REDEEM_RELEND_LOAN'
  loanId?: string
  credentialId?: string
  keeperId?: string
  lockSessionId?: string
  redemptionId?: string
  deliveryLocation?: string
}

export interface SignRelendLoanCommand extends CommandBase {
  kind: 'SIGN_RELEND_LOAN'
  loanId?: string
  credentialId?: string
  actorId?: string
  signatureId: string
  deviceId?: string
}

export interface UseWindowCredentialCommand extends CommandBase {
  kind: 'USE_WINDOW_CREDENTIAL'
  credentialId: string
  expectedCredentialVersion?: number
  action?: string
}

export interface SurrenderCredentialCommand extends CommandBase {
  kind: 'SURRENDER_CREDENTIAL'
  credentialId: string
  actorId?: string
  reason?: string
}

export type ToolTransferCommand =
  | CreateTransferCommand
  | RecordPhysicalReceiptCommand
  | SignTransferCommand
  | IngestTransferorReceiptCommand
  | SubmitToolReturnCommand
  | WitnessCabinetDepositCommand
  | KeeperPointCheckCommand
  | ContinueHandoverCommand
  | CreateRelendLoanCommand
  | OpenCabinetLockCommand
  | RedeemRelendLoanCommand
  | SignRelendLoanCommand
  | UseWindowCredentialCommand
  | SurrenderCredentialCommand

function nowIso(): string {
  return new Date().toISOString()
}

function cloneState(state: ToolTransferState): ToolTransferState {
  return JSON.parse(JSON.stringify(state)) as ToolTransferState
}

function actor(state: ToolTransferState, id: string): Actor {
  const value = state.actors[id]
  if (!value) throw new ToolTransferCommandError('NOT_FOUND', `没有登记人员：${id}`)
  return value
}

function toolOf(state: ToolTransferState, code = T7_CODE): ToolRecord {
  const tool = state.tools[code]
  if (!tool) throw new ToolTransferCommandError('NOT_FOUND', `没有登记工具：${code}`)
  return tool
}

function cabinetOf(state: ToolTransferState, id: string): CabinetRecord {
  const cabinet = state.cabinets[id]
  if (!cabinet) throw new ToolTransferCommandError('NOT_FOUND', `没有登记柜具：${id}`)
  return cabinet
}

function transferOf(state: ToolTransferState, id?: string): TransferOrder {
  const transferId = id ?? TRANSFER_T7_ID
  const transfer = state.transfers[transferId]
  if (!transfer) throw new ToolTransferCommandError('NOT_FOUND', `没有找到转借单：${transferId}`)
  return transfer
}

function handoverOf(state: ToolTransferState, id = HANDOVER_T7_ID): HandoverChecklist {
  const handover = state.handovers[id]
  if (!handover) throw new ToolTransferCommandError('NOT_FOUND', `没有找到交接详情：${id}`)
  return handover
}

function addEvent(
  state: ToolTransferState,
  type: string,
  summary: string,
  options: {
    at?: string
    actorId?: string
    toolCode?: string
    commandId?: string
    data?: Record<string, unknown>
  } = {},
): DomainEvent {
  state.seq += 1
  const event: DomainEvent = {
    id: `EVT-${state.seq}`,
    seq: state.seq,
    type,
    at: options.at ?? nowIso(),
    recordedAt: nowIso(),
    summary,
    actorId: options.actorId,
    toolCode: options.toolCode,
    commandId: options.commandId,
    data: options.data,
  }
  state.events.push(event)
  return event
}

function addWriteback(
  handover: HandoverChecklist,
  text: string,
  kind: string,
  at: string,
  evidenceId?: string,
  commandId?: string,
): HandoverWriteback {
  const writeback: HandoverWriteback = {
    id: `${handover.id}-WB-${handover.writebacks.length + 1}`,
    at,
    text,
    kind,
    evidenceId,
    commandId,
  }
  handover.writebacks.push(writeback)
  handover.version += 1
  return writeback
}

function setHandoverItem(
  handover: HandoverChecklist,
  key: string,
  patch: Partial<HandoverItem> & { state?: HandoverItem['state'] },
  at: string,
): HandoverItem | undefined {
  const item = handover.items.find((candidate) => candidate.key === key)
  if (!item) return undefined
  Object.assign(item, patch, { updatedAt: at })
  return item
}

function latestReturnForTool(state: ToolTransferState, toolCode: string): ReturnRecord | undefined {
  return Object.values(state.returns)
    .filter((record) => record.toolCode === toolCode)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]
}

function findActiveRelend(state: ToolTransferState, toolCode: string): { loan?: LoanRecord; credential?: Credential } {
  const loan = Object.values(state.loans).find(
    (candidate) =>
      candidate.toolCode === toolCode &&
      candidate.kind === 'RELEND' &&
      (candidate.status === 'CREDENTIAL_ISSUED' || candidate.status === 'DELIVERED'),
  )
  const credential = loan?.credentialId ? state.credentials[loan.credentialId] : undefined
  return { loan, credential }
}

export interface EligibilityReason {
  code: string
  message: string
  waitFor?: string
  evidenceId?: string
}

export interface RelendEligibility {
  eligible: boolean
  reasons: EligibilityReason[]
  activeLoan?: LoanRecord
  activeCredential?: Credential
  releaseEvidence?: EvidenceRecord
}

/** 计算柜内资格；页面和命令共用，避免 UI 与写操作规则不一致。 */
export function evaluateRelendEligibility(
  state: ToolTransferState,
  toolCode: string = T7_CODE,
): RelendEligibility {
  const tool = state.tools[toolCode]
  if (!tool) {
    return {
      eligible: false,
      reasons: [{ code: 'NOT_FOUND', message: `没有登记工具：${toolCode}` }],
    }
  }

  const cabinet = state.cabinets[tool.cabinetId]
  const { loan: activeLoan, credential: activeCredential } = findActiveRelend(state, toolCode)
  const reasons: EligibilityReason[] = []

  if (cabinet && cabinet.status !== 'ACTIVE') {
    reasons.push({
      code: 'CABINET_NOT_ACTIVE',
      message: `共管柜 ${cabinet.name} 当前状态为 ${cabinet.status}，不能发放柜内工具`,
      waitFor: 'KEEPER_RESTORE_CABINET',
    })
  }

  if (activeLoan) {
    reasons.push({
      code: 'RELEND_LOAN_ACTIVE',
      message: `T7 已有一张可兑现新借单 ${activeLoan.id}（${activeLoan.borrowerName}，${activeLoan.status}），不能同时给第三人再开`,
      evidenceId: activeCredential?.id,
    })
  }

  const transfer = Object.values(state.transfers)
    .filter((candidate) => candidate.toolCode === toolCode)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]

  if (tool.cycleStatus === 'PICKED_UP') {
    reasons.push({
      code: 'TOOL_STILL_PICKED_UP',
      message: `T7 仍在 ${tool.custody.holderName} 的领出状态，未进入可发放柜内资格`,
      waitFor: 'CREATE_TRANSFER_OR_RETURN',
    })
  } else if (tool.cycleStatus === 'TRANSFER_IN_TRANSIT') {
    if (transfer && !transfer.physicalReceivedAt) {
      reasons.push({
        code: 'WAIT_RECEIVER_PHYSICAL',
        message: '转交仍在途：乙尚未登记离线取得实物。未接收的乙不能被记为已归还，丙也不能取得可兑现新借单',
        waitFor: 'RECORD_PHYSICAL_RECEIPT',
        evidenceId: transfer.credentialId,
      })
    } else {
      reasons.push({
        code: 'WAIT_CABINET_DEPOSIT',
        message: '乙已离线取得 T7，但实物尚未登记放入共管柜；需先形成入柜记录',
        waitFor: 'SUBMIT_TOOL_RETURN',
        evidenceId: transfer?.physicalEvidenceId,
      })
    }
  } else if (tool.cycleStatus === 'CABINET_DEPOSITED') {
    const returnRecord = latestReturnForTool(state, toolCode)
    if (!returnRecord?.witnessEvidenceId) {
      const witness = Object.values(state.evidence).find(
        (evidence) => evidence.type === 'KEEPER_CABINET_WITNESS' && evidence.relatedId === returnRecord?.id,
      )
      reasons.push({
        code: 'WAIT_KEEPER_WITNESS',
        message: 'T7 已实际入柜，但仍缺库管入柜见证；交班人可凭这份见证解除新借等待',
        waitFor: 'WITNESS_CABINET_DEPOSIT',
        evidenceId: returnRecord?.depositEvidenceId ?? witness?.id,
      })
    }
  } else if (tool.cycleStatus === 'RELENTED') {
    reasons.push({
      code: 'TOOL_CURRENTLY_BORROWED',
      message: `T7 已实际交割给 ${tool.custody.holderName}，当前唯一保管人不是共管柜`,
      evidenceId: activeCredential?.id,
    })
  }

  const witnessEvidence = Object.values(state.evidence)
    .filter((evidence) => evidence.type === 'KEEPER_CABINET_WITNESS' && evidence.toolCode === toolCode)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]

  return {
    eligible: reasons.length === 0 && tool.cycleStatus === 'READY_TO_RELEND',
    reasons,
    activeLoan,
    activeCredential,
    releaseEvidence: witnessEvidence,
  }
}

export interface CustodyQueryView {
  query: string
  found: boolean
  message: string
  originalLoan?: LoanRecord
  tool?: ToolRecord
  currentCustody?: CustodyState
  cycleLabel?: string
  flowIndex?: number
  transfers: TransferOrder[]
  loans: LoanRecord[]
  credentials: Credential[]
  evidence: EvidenceRecord[]
  handover?: HandoverChecklist
  returnReceipt?: ReturnRecord
  outstandingItems: HandoverItem[]
  missingSignatures: Array<{ key: string; label: string; actorId?: string; detail?: string }>
  releaseHints: EligibilityReason[]
}

/** 交出人与接收人都通过原借单号/工具号查询同一条保管链。 */
export function queryOriginalLoan(state: ToolTransferState, rawKey: string): CustodyQueryView {
  const query = rawKey.trim()
  const empty: CustodyQueryView = {
    query,
    found: false,
    message: `没有查到与「${query}」关联的原借单`,
    transfers: [],
    loans: [],
    credentials: [],
    evidence: [],
    outstandingItems: [],
    missingSignatures: [],
    releaseHints: [],
  }
  if (!query) return empty

  let originalLoan = Object.values(state.loans).find(
    (loan) => loan.id === query || loan.id.toLowerCase() === query.toLowerCase(),
  )

  if (!originalLoan) {
    const transfer = Object.values(state.transfers).find(
      (candidate) =>
        candidate.id === query ||
        candidate.credentialId === query ||
        candidate.id.toLowerCase() === query.toLowerCase() ||
        candidate.credentialId.toLowerCase() === query.toLowerCase(),
    )
    if (transfer) originalLoan = state.loans[transfer.originalLoanId]
  }

  if (!originalLoan) {
    originalLoan = Object.values(state.loans).find(
      (loan) => loan.kind === 'ORIGINAL' && (loan.toolCode === query || loan.toolCode.toLowerCase() === query.toLowerCase()),
    )
  }

  if (!originalLoan) return empty

  const tool = state.tools[originalLoan.toolCode]
  const transfers = Object.values(state.transfers).filter(
    (transfer) => transfer.originalLoanId === originalLoan!.id || transfer.toolCode === originalLoan!.toolCode,
  )
  const loans = Object.values(state.loans).filter(
    (loan) => loan.chainId === originalLoan!.chainId || loan.toolCode === originalLoan!.toolCode,
  )
  const credentialIds = new Set(loans.map((loan) => loan.credentialId).filter(Boolean) as string[])
  transfers.forEach((transfer) => {
    credentialIds.add(transfer.credentialId)
    if (transfer.dispatchCredentialId) credentialIds.add(transfer.dispatchCredentialId)
  })
  const credentials = Object.values(state.credentials).filter(
    (credential) => credentialIds.has(credential.id) || credential.toolCode === originalLoan!.toolCode,
  )
  const evidence = Object.values(state.evidence)
    .filter((item) => item.toolCode === originalLoan!.toolCode)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  const handover =
    Object.values(state.handovers).find((item) => item.toolCode === originalLoan!.toolCode) ??
    state.handovers[HANDOVER_T7_ID]
  const returnReceipt = Object.values(state.returns)
    .filter((record) => record.originalLoanId === originalLoan!.id)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]

  const outstandingItems = handover ? handover.items.filter((item) => item.state !== 'DONE') : []
  const missingSignatures = outstandingItems
    .filter((item) => item.key === 'b_signature' || item.key === 'jia_receipt')
    .map((item) => ({ key: item.key, label: item.label, actorId: item.actorId, detail: item.detail }))

  const flowIndex = tool ? CYCLE_FLOW.findIndex((step) => step.status === tool.cycleStatus) : -1
  const custody = tool?.custody
  const message = tool
    ? `原单 ${originalLoan.id} 可查：${tool.code} 当前由「${custody?.holderName}」保管（${custody?.kind === 'cabinet' ? '柜内' : '人员持有'}，${CYCLE_STATUS_LABEL[tool.cycleStatus]}）。`
    : `原单 ${originalLoan.id} 已找到，但工具状态缺失。`

  return {
    query,
    found: true,
    message,
    originalLoan,
    tool,
    currentCustody: custody,
    cycleLabel: tool ? CYCLE_STATUS_LABEL[tool.cycleStatus] : undefined,
    flowIndex: flowIndex >= 0 ? flowIndex : undefined,
    transfers,
    loans,
    credentials,
    evidence,
    handover,
    returnReceipt,
    outstandingItems,
    missingSignatures,
    releaseHints: evaluateRelendEligibility(state, originalLoan.toolCode).reasons,
  }
}

export interface CabinetLockBrief {
  lockSessionId?: string
  cabinet: CabinetRecord
  keeper: Actor
  tool?: ToolRecord
  currentCustody?: CustodyState
  eligibleReleaseActors: Actor[]
  credential?: Credential & { redeemableNow: boolean; redeemBlockReason?: string }
  explanation: string
}

/** 库管再次开同一把柜锁时，说明发放资格与丙凭据能否兑现。 */
export function getCabinetLockBrief(
  state: ToolTransferState,
  cabinetId: string = SHARED_CABINET_ID,
  toolCode?: string,
  credentialId?: string,
  lockSessionId?: string,
): CabinetLockBrief {
  const cabinet = cabinetOf(state, cabinetId)
  const keeper = actor(state, cabinet.keeperId)
  const tool = toolCode ? state.tools[toolCode] : Object.values(state.tools).find((item) => item.cabinetId === cabinetId)
  const targetCode = tool?.code ?? T7_CODE

  let credential = credentialId ? state.credentials[credentialId] : findActiveRelend(state, targetCode).credential
  if (credential && credential.toolCode !== targetCode) credential = undefined

  let redeemableNow = false
  let redeemBlockReason: string | undefined
  if (!credential) {
    redeemBlockReason = '没有找到该工具的丙新借凭据'
  } else if (credential.kind !== 'RELEND_PICKUP') {
    redeemBlockReason = `凭据类型为 ${credential.kind}，不是柜内再借兑现凭据`
  } else if (credential.status === 'REDEEMED') {
    redeemBlockReason = `丙的凭据 ${credential.id} 已兑现，T7 已交割给丙，不能再次兑现`
  } else if (credential.status !== 'ISSUED' || !credential.redeemable) {
    redeemBlockReason = `凭据状态为 ${credential.status}，已失效或被交回`
  } else {
    const loan = credential.loanId ? state.loans[credential.loanId] : undefined
    if (!loan || loan.status !== 'CREDENTIAL_ISSUED') {
      redeemBlockReason = '关联借单不是待兑现状态'
    } else if (tool?.cycleStatus !== 'READY_TO_RELEND' || tool.custody.kind !== 'cabinet') {
      redeemBlockReason = `T7 当前阶段为 ${tool ? CYCLE_STATUS_LABEL[tool.cycleStatus] : '未知'}，不在柜内可发放状态`
    } else {
      redeemableNow = true
    }
  }

  const eligibleReleaseActors = Object.values(state.actors).filter(
    (candidate) => candidate.role === 'keeper' && candidate.id === cabinet.keeperId,
  )

  const explanation = redeemableNow
    ? `库管 ${keeper.name} 持有 ${cabinet.name} 的发放资格；丙的凭据 ${credential?.id} 仍可在本锁会话中兑现，开柜后只能形成一位当前保管人。`
    : `库管 ${keeper.name} 仍有柜锁管理资格；但${redeemBlockReason ?? '丙的凭据当前不能兑现'}。`

  return {
    lockSessionId,
    cabinet,
    keeper,
    tool,
    currentCustody: tool?.custody,
    eligibleReleaseActors,
    credential: credential ? { ...credential, redeemableNow, redeemBlockReason } : undefined,
    explanation,
  }
}

/** 检查核心唯一性与库存回补幂等性，供自动化检查和页面剧本使用。 */
export function validateInvariants(state: ToolTransferState): string[] {
  const violations: string[] = []

  for (const tool of Object.values(state.tools)) {
    const delivered = Object.values(state.loans).filter(
      (loan) => loan.toolCode === tool.code && loan.kind === 'RELEND' && loan.status === 'DELIVERED',
    )
    if (delivered.length > 1) violations.push(`${tool.code} 存在 ${delivered.length} 张已实际交割的新借单`)

    const issued = Object.values(state.loans).filter(
      (loan) => loan.toolCode === tool.code && loan.kind === 'RELEND' && loan.status === 'CREDENTIAL_ISSUED',
    )
    if (issued.length > 1) violations.push(`${tool.code} 同时存在 ${issued.length} 张待兑现新借单`)

    const activeCredentials = Object.values(state.credentials).filter(
      (credential) =>
        credential.toolCode === tool.code &&
        credential.kind === 'RELEND_PICKUP' &&
        credential.status === 'ISSUED' &&
        credential.redeemable,
    )
    if (activeCredentials.length > 1) violations.push(`${tool.code} 存在 ${activeCredentials.length} 张可兑现凭据`)

    if (tool.cycleStatus === 'RELENTED' && tool.custody.kind !== 'person') {
      violations.push(`${tool.code} 状态为已再借，但当前保管人不是人员`)
    }

    const replenishments = state.stockMovements.filter(
      (movement) => movement.toolCode === tool.code && movement.type === 'REPLENISH',
    )
    const counts = new Map<string, number>()
    replenishments.forEach((movement) => counts.set(movement.relatedId, (counts.get(movement.relatedId) ?? 0) + 1))
    counts.forEach((count, relatedId) => {
      if (count > 1) violations.push(`归还 ${relatedId} 触发了 ${count} 次库存回补`)
    })

    for (const record of Object.values(state.returns).filter((item) => item.toolCode === tool.code)) {
      const movement = state.stockMovements.find((item) => item.id === record.stockMovementId)
      if (!movement || movement.delta !== 1 || movement.relatedId !== record.id) {
        violations.push(`归还单 ${record.id} 缺少唯一且正确的库存回补记录`)
      }
    }
  }

  return violations
}

/** 用题目中的 T7 人物与时间点播种可交互演练数据。 */
export function createSeedState(seedTime: string = FIXED_SEED_TIME): ToolTransferState {
  const state: ToolTransferState = {
    schemaVersion: TOOL_TRANSFER_SCHEMA_VERSION,
    seq: 0,
    version: 1,
    createdAt: seedTime,
    updatedAt: seedTime,
    actors: {
      jia: { id: 'jia', name: '甲', role: 'transferor', devices: ['甲-值班手机'] },
      yi: { id: 'yi', name: '乙', role: 'receiver', devices: ['乙-旧手机1', '乙-旧手机2'] },
      bing: { id: 'bing', name: '丙', role: 'borrower', devices: ['丙-手机'] },
      keeper: { id: 'keeper', name: '库管', role: 'keeper', devices: ['库管-柜锁终端'] },
      duty: { id: 'duty', name: '值班人', role: 'duty', devices: ['值班交接屏'] },
    },
    cabinets: {
      [SHARED_CABINET_ID]: {
        id: SHARED_CABINET_ID,
        name: SHARED_CABINET_NAME,
        status: 'ACTIVE',
        keeperId: 'keeper',
        keeperName: '库管',
        qualificationVersion: 1,
      },
    },
    tools: {},
    loans: {},
    transfers: {},
    credentials: {},
    evidence: {},
    returns: {},
    handovers: {},
    events: [],
    stockMovements: [],
    lockSessions: [],
    processedCommands: {},
  }

  state.tools[T7_CODE] = {
    code: T7_CODE,
    name: 'T7 共管工具（扭力扳手）',
    cabinetId: SHARED_CABINET_ID,
    cabinetName: SHARED_CABINET_NAME,
    cycleStatus: 'PICKED_UP',
    custody: {
      holderId: 'jia',
      holderName: '甲',
      kind: 'person',
      location: '甲当班工具位；原借单已领出，尚无可在班次间签收的转借凭据',
      since: SEED_LOAN_TIME,
      note: '接班人能看到原借单，但需要先新增工具转借办理',
    },
    totalQuantity: 1,
    inStockQuantity: 0,
    reservedQuantity: 0,
    stockVersion: 1,
    replenishmentCount: 0,
    inspectionStatus: 'PENDING',
    qualificationVersion: 1,
  }

  state.loans[ORIGINAL_LOAN_T7_ID] = {
    id: ORIGINAL_LOAN_T7_ID,
    toolCode: T7_CODE,
    chainId: 'CHAIN-T7-001',
    kind: 'ORIGINAL',
    borrowerId: 'jia',
    borrowerName: '甲',
    status: 'PICKED_UP',
    stage: 'PICKED_UP',
    createdAt: '2026-12-08T08:05:00+08:00',
    issuedAt: SEED_LOAN_TIME,
    pickedUpAt: SEED_LOAN_TIME,
    credentialId: ORIGINAL_CREDENTIAL_T7_ID,
  }

  state.credentials[ORIGINAL_CREDENTIAL_T7_ID] = {
    id: ORIGINAL_CREDENTIAL_T7_ID,
    kind: 'ORIGINAL_BORROW',
    toolCode: T7_CODE,
    loanId: ORIGINAL_LOAN_T7_ID,
    holderId: 'jia',
    holderName: '甲',
    issuerId: 'keeper',
    issuerName: '库管',
    status: 'REDEEMED',
    version: 1,
    createdAt: SEED_LOAN_TIME,
    updatedAt: SEED_LOAN_TIME,
    redeemable: false,
    redeemedAt: SEED_LOAN_TIME,
  }

  // 初始问题态只有原借单；转借单与签收凭据由 CREATE_TRANSFER 命令创建，
  // 这样页面上的“新增工具转借办理”是真实的状态推进，而不是仅展示预置数据。

  state.handovers[HANDOVER_T7_ID] = {
    id: HANDOVER_T7_ID,
    code: HANDOVER_T7_CODE,
    title: '12月8日班次交接详情 · T7 工具',
    shiftDate: '2026-12-08',
    location: '一号共管柜旁交接班点',
    fromActorId: 'jia',
    fromName: '甲',
    toActorId: 'yi',
    toName: '乙',
    toolCode: T7_CODE,
    status: 'OPEN',
    version: 1,
    items: [
      {
        key: 'original_loan_visible',
        label: `原借单 ${ORIGINAL_LOAN_T7_ID} 可查`,
        state: 'DONE',
        required: true,
        evidenceIds: [ORIGINAL_CREDENTIAL_T7_ID],
        actorId: 'jia',
        updatedAt: SEED_LOAN_TIME,
        detail: '交出人与接收人均可按原单查询保管链',
      },
      {
        key: 'transfer_credential_created',
        label: `新增转借凭据 ${TRANSFER_T7_ID}`,
        state: 'PENDING',
        required: true,
        evidenceIds: [],
        actorId: 'jia',
        detail: '接班人手机只能看到原借单；点击“新增工具转借办理”后生成凭据并回写本清单',
      },
      {
        key: 'jia_receipt',
        label: '甲手机转借回执到达',
        state: 'PENDING',
        required: false,
        evidenceIds: [],
        actorId: 'jia',
        detail: '回执可能迟到，需按回执 ID 幂等补录',
      },
      {
        key: 'b_physical_receipt',
        label: '乙离线取得实物 T7',
        state: 'PENDING',
        required: true,
        evidenceIds: [],
        actorId: 'yi',
        detail: '离线现场取得实物与数字签收分开记录',
      },
      {
        key: 'b_signature',
        label: '乙班次间转借签收',
        state: 'PENDING',
        required: true,
        evidenceIds: [],
        actorId: 'yi',
        detail: '两部旧手机联网前可能尚未补回',
      },
      {
        key: 'cabinet_deposit',
        label: 'T7 实际放入共管柜',
        state: 'PENDING',
        required: true,
        evidenceIds: [],
        actorId: 'yi',
      },
      {
        key: 'keeper_witness',
        label: '库管入柜见证',
        state: 'PENDING',
        required: true,
        evidenceIds: [],
        actorId: 'keeper',
        detail: '可解除丙新借等待的关键现场见证',
      },
      {
        key: 'keeper_point_check',
        label: '库管点验（与借用人签字分开）',
        state: 'PENDING',
        required: false,
        evidenceIds: [],
        actorId: 'keeper',
      },
      {
        key: 'handover_continue',
        label: '凭现有现场证据继续交班',
        state: 'PENDING',
        required: false,
        evidenceIds: [],
        actorId: 'duty',
      },
    ],
    writebacks: [
      {
        id: `${HANDOVER_T7_ID}-WB-1`,
        at: SEED_TRANSFER_TIME,
        text: `接班手机已看到原借单 ${ORIGINAL_LOAN_T7_ID}，但尚无可在班次间签收的转借凭据；等待新增工具转借办理。`,
        kind: 'HANDOVER_OPENED',
      },
    ],
  }

  state.stockMovements.push({
    id: 'SM-SEED-ORIGINAL-ALLOCATE',
    toolCode: T7_CODE,
    type: 'INITIAL_ALLOCATE',
    delta: -1,
    at: SEED_LOAN_TIME,
    relatedId: ORIGINAL_LOAN_T7_ID,
    commandId: 'seed-original-loan',
    note: '甲领出 T7，柜内账面数量由 1 变为 0',
  })

  addEvent(state, 'LOAN_ISSUED', `甲凭原借单 ${ORIGINAL_LOAN_T7_ID} 领出 T7`, {
    at: SEED_LOAN_TIME,
    actorId: 'jia',
    toolCode: T7_CODE,
    commandId: 'seed-original-loan',
    data: { loanId: ORIGINAL_LOAN_T7_ID },
  })
  addEvent(state, 'HANDOVER_OPENED', `交班清单 ${HANDOVER_T7_CODE} 已关联 T7 原借单，等待新增转借凭据`, {
    at: SEED_TRANSFER_TIME,
    actorId: 'duty',
    toolCode: T7_CODE,
    commandId: 'seed-handover',
    data: { handoverId: HANDOVER_T7_ID, originalLoanId: ORIGINAL_LOAN_T7_ID },
  })

  return state
}

interface KeeperWitnessInput {
  keeperId: string
  witnessEvidenceId: string
  witnessId?: string
  occurredAt?: string
  deviceId?: string
  note?: string
}

function applyKeeperWitness(
  state: ToolTransferState,
  returnRecord: ReturnRecord,
  witnessInput: KeeperWitnessInput,
  at: string,
  commandId: string,
): EvidenceRecord {
  const keeper = actor(state, witnessInput.keeperId)
  const evidenceId = witnessInput.witnessEvidenceId
  if (state.evidence[evidenceId] || returnRecord.witnessEvidenceId === evidenceId) {
    const existing = state.evidence[returnRecord.witnessEvidenceId ?? evidenceId]
    if (existing) return existing
  }

  const evidence: EvidenceRecord = {
    id: evidenceId,
    type: 'KEEPER_CABINET_WITNESS',
    toolCode: returnRecord.toolCode,
    actorId: keeper.id,
    actorName: keeper.name,
    occurredAt: witnessInput.occurredAt ?? at,
    recordedAt: at,
    deviceId: witnessInput.deviceId ?? keeper.devices[0],
    witnessActorId: keeper.id,
    witnessName: keeper.name,
    code: witnessInput.witnessId,
    note: witnessInput.note ?? '库管现场见证 T7 已实际放入共管柜',
    relatedId: returnRecord.id,
  }
  state.evidence[evidenceId] = evidence
  returnRecord.witnessEvidenceId = evidenceId
  returnRecord.witnessActorId = keeper.id
  returnRecord.status = 'WITNESSED'

  const tool = toolOf(state, returnRecord.toolCode)
  tool.cycleStatus = 'READY_TO_RELEND'
  tool.custody = {
    holderId: SHARED_CABINET_ID,
    holderName: `${SHARED_CABINET_NAME}（库管已见证）`,
    kind: 'cabinet',
    location: `${SHARED_CABINET_NAME} T7 格口；库管见证证据 ${evidenceId}`,
    since: evidence.occurredAt,
    sourceEventId: evidenceId,
    note: '入柜现场证据齐备，可开出并兑现新借凭据',
  }

  const handover = Object.values(state.handovers).find((item) => item.toolCode === returnRecord.toolCode)
  if (handover) {
    setHandoverItem(
      handover,
      'keeper_witness',
      { state: 'DONE', evidenceIds: [evidenceId], actorId: keeper.id, detail: evidence.note },
      at,
    )
    addWriteback(
      handover,
      `库管入柜见证已回写（${evidenceId}）：T7 解除新借等待；借用人签字与库管点验仍可分开补做。`,
      'KEEPER_WITNESS',
      at,
      evidenceId,
      commandId,
    )
  }

  addEvent(state, 'KEEPER_CABINET_WITNESS', `库管 ${keeper.name} 见证 T7 入柜，工具进入可再借资格`, {
    at,
    actorId: keeper.id,
    toolCode: returnRecord.toolCode,
    commandId,
    data: { returnId: returnRecord.id, evidenceId },
  })

  return evidence
}

function handleCreateTransfer(state: ToolTransferState, command: CreateTransferCommand): unknown {
  const toolCode = command.toolCode ?? T7_CODE
  const originalLoanId = command.originalLoanId ?? ORIGINAL_LOAN_T7_ID
  const tool = toolOf(state, toolCode)
  const originalLoan = state.loans[originalLoanId]
  if (!originalLoan || originalLoan.toolCode !== toolCode) {
    throw new ToolTransferCommandError('NOT_FOUND', `原借单 ${originalLoanId} 不属于工具 ${toolCode}`)
  }

  const existing = Object.values(state.transfers).find(
    (transfer) => transfer.originalLoanId === originalLoanId,
  )
  if (existing) {
    throw new ToolTransferCommandError('CONFLICT', `原借单已有转借凭据 ${existing.id}，请打开原单继续办理，不能重复发单`, {
      transferId: existing.id,
      credentialId: existing.credentialId,
    })
  }

  const from = actor(state, command.fromActorId ?? originalLoan.borrowerId)
  const to = actor(state, command.toActorId ?? 'yi')
  if (from.id === to.id) throw new ToolTransferCommandError('INVALID_STATE', '交出人与接收人不能是同一人')

  const at = command.occurredAt ?? nowIso()
  const transferId = command.transferId ?? `XFR-${toolCode}-${state.seq + 1}`
  const credentialId = command.credentialId ?? `CRED-${transferId}-RECEIPT`
  const dispatchCredentialId = command.dispatchCredentialId ?? `CRED-${transferId}-WINDOW`
  if (state.transfers[transferId] || state.credentials[credentialId] || state.credentials[dispatchCredentialId]) {
    throw new ToolTransferCommandError('CONFLICT', '转借单或凭据编号已存在')
  }

  const transfer: TransferOrder = {
    id: transferId,
    toolCode,
    originalLoanId,
    chainId: originalLoan.chainId,
    fromActorId: from.id,
    fromName: from.name,
    toActorId: to.id,
    toName: to.name,
    status: 'ISSUED',
    createdAt: at,
    issuedAt: at,
    credentialId,
    dispatchCredentialId,
    version: 1,
  }
  const credential: Credential = {
    id: credentialId,
    kind: 'TRANSFER_RECEIPT',
    toolCode,
    loanId: originalLoanId,
    transferId,
    holderId: to.id,
    holderName: to.name,
    issuerId: from.id,
    issuerName: from.name,
    status: 'ISSUED',
    version: 1,
    createdAt: at,
    updatedAt: at,
    redeemable: true,
    metadata: { purpose: '班次间工具转借签收', originalLoan: originalLoanId },
  }

  state.transfers[transferId] = transfer
  state.credentials[credentialId] = credential
  const dispatchCredential: Credential = {
    id: dispatchCredentialId,
    kind: 'WINDOW_DISPATCH',
    toolCode,
    loanId: originalLoanId,
    transferId,
    holderId: from.id,
    holderName: from.name,
    issuerId: from.id,
    issuerName: from.name,
    status: 'ISSUED',
    version: 1,
    createdAt: at,
    updatedAt: at,
    redeemable: true,
    metadata: { windowId: `${from.id}-old-window`, action: `DISPATCH_${toolCode}_TO_${to.id.toUpperCase()}` },
  }
  state.credentials[dispatchCredentialId] = dispatchCredential
  originalLoan.status = 'TRANSFERRING'
  originalLoan.stage = 'TRANSFER_IN_TRANSIT'
  originalLoan.transferId = transferId
  tool.cycleStatus = 'TRANSFER_IN_TRANSIT'
  tool.custody = {
    holderId: from.id,
    holderName: from.name,
    kind: 'person',
    location: `${from.name} 手边；转借凭据 ${credentialId} 已发出`,
    since: at,
    note: '等待接收人离线取得实物并签收',
  }

  const event = addEvent(state, 'TRANSFER_CREATED', `新增工具转借办理 ${transferId}：${from.name} → ${to.name}`, {
    at,
    actorId: from.id,
    toolCode,
    commandId: command.commandId,
    data: { transferId, credentialId, dispatchCredentialId, originalLoanId },
  })
  tool.custody.sourceEventId = event.id

  const handover = command.handoverId ? state.handovers[command.handoverId] : Object.values(state.handovers).find((h) => h.toolCode === toolCode)
  if (handover) {
    setHandoverItem(handover, 'transfer_credential_created', {
      state: 'DONE',
      evidenceIds: [credentialId, dispatchCredentialId],
      actorId: from.id,
      updatedAt: at,
      detail: `新转借凭据 ${credentialId} 已回写交班清单`,
    }, at)
    addWriteback(handover, `新增转借凭据 ${transferId}（${from.name}→${to.name}）已回写交班清单；旧窗口发运凭据 ${dispatchCredentialId} 同步生成。`, 'TRANSFER_CREATED', at, credentialId, command.commandId)
  }

  return { transferId, credentialId, dispatchCredentialId, currentCustodian: tool.custody.holderName }
}

function handlePhysicalReceipt(state: ToolTransferState, command: RecordPhysicalReceiptCommand): unknown {
  const transfer = transferOf(state, command.transferId)
  const receiver = actor(state, command.actorId ?? transfer.toActorId)
  if (receiver.id !== transfer.toActorId) {
    throw new ToolTransferCommandError('PERMISSION_DENIED', `只有接收人 ${transfer.toName} 可以登记离线取得实物`)
  }
  if (transfer.physicalReceivedAt) {
    return { duplicate: true, transferId: transfer.id, evidenceId: transfer.physicalEvidenceId, currentCustodian: receiver.name }
  }

  const at = command.occurredAt ?? nowIso()
  const evidenceId = command.evidenceId ?? `EV-PHYS-${transfer.id}`
  if (state.evidence[evidenceId]) throw new ToolTransferCommandError('CONFLICT', `实物接收证据 ${evidenceId} 已存在`)

  const evidence: EvidenceRecord = {
    id: evidenceId,
    type: 'TRANSFER_PHYSICAL_HANDOVER',
    toolCode: transfer.toolCode,
    actorId: receiver.id,
    actorName: receiver.name,
    occurredAt: at,
    recordedAt: at,
    deviceId: command.deviceId ?? receiver.devices[0],
    code: command.evidenceCode ?? `OFFLINE-PHYS-${transfer.id}`,
    note: '接收人离线已拿到实物；数字签收可稍后联网补回',
    relatedId: transfer.id,
  }
  state.evidence[evidenceId] = evidence
  transfer.physicalReceivedAt = at
  transfer.physicalEvidenceId = evidenceId
  transfer.status = 'PHYSICALLY_RECEIVED'
  transfer.version += 1

  const tool = toolOf(state, transfer.toolCode)
  tool.custody = {
    holderId: receiver.id,
    holderName: receiver.name,
    kind: 'person',
    location: `离线现场（${evidence.deviceId} 登记）`,
    since: at,
    sourceEventId: evidenceId,
    note: '实物保管已到乙；但在入柜见证前仍属于转交链',
  }

  const handover = Object.values(state.handovers).find((item) => item.toolCode === transfer.toolCode)
  if (handover) {
    setHandoverItem(handover, 'b_physical_receipt', {
      state: 'DONE',
      evidenceIds: [evidenceId],
      actorId: receiver.id,
      detail: `离线设备 ${evidence.deviceId} 已登记取得实物`,
    }, at)
    addWriteback(handover, `乙已离线取得 ${transfer.toolCode} 实物（证据 ${evidenceId}）；该事实不等同于已完成数字签收。`, 'PHYSICAL_RECEIPT', at, evidenceId, command.commandId)
  }

  addEvent(state, 'TRANSFER_PHYSICAL_HANDOVER', `乙离线取得 ${transfer.toolCode} 实物，当前实物保管人更新为乙`, {
    at,
    actorId: receiver.id,
    toolCode: transfer.toolCode,
    commandId: command.commandId,
    data: { evidenceId, deviceId: evidence.deviceId },
  })

  return { evidenceId, currentCustodian: receiver.name, physicalReceivedAt: at }
}

function handleSignTransfer(state: ToolTransferState, command: SignTransferCommand): unknown {
  const transfer = transferOf(state, command.transferId)
  const receiver = actor(state, command.actorId ?? transfer.toActorId)
  if (receiver.id !== transfer.toActorId) {
    throw new ToolTransferCommandError('PERMISSION_DENIED', `只有接收人 ${transfer.toName} 可以补回转借签收`)
  }

  const existingBySignature = Object.values(state.evidence).find(
    (evidence) => evidence.type === 'TRANSFER_SIGNATURE' && evidence.code === command.signatureId,
  )
  if (transfer.receiverSignatureId === command.signatureId || existingBySignature) {
    return {
      duplicate: true,
      signatureId: command.signatureId,
      evidenceId: existingBySignature?.id ?? transfer.receiverSignatureId,
      late: transfer.status === 'SIGNED_LATE',
      currentCustodian: toolOf(state, transfer.toolCode).custody.holderName,
    }
  }

  const signedAt = command.occurredAt ?? nowIso()
  const arrivedAt = command.arrivedAt ?? nowIso()
  const evidenceId = command.evidenceId ?? `EV-SIG-${command.signatureId}`
  if (state.evidence[evidenceId]) throw new ToolTransferCommandError('CONFLICT', `签收证据 ${evidenceId} 已存在`)

  const tool = toolOf(state, transfer.toolCode)
  const lateAfterDelivery = tool.cycleStatus === 'RELENTED'
  const evidence: EvidenceRecord = {
    id: evidenceId,
    type: 'TRANSFER_SIGNATURE',
    toolCode: transfer.toolCode,
    actorId: receiver.id,
    actorName: receiver.name,
    occurredAt: signedAt,
    recordedAt: arrivedAt,
    deviceId: command.deviceId ?? receiver.devices[0],
    code: command.signatureId,
    note: lateAfterDelivery
      ? '迟到签收：仅补全甲→乙历史转借链；丙已实际交割，不改变当前保管人'
      : '乙班次间转借签收',
    relatedId: transfer.id,
    payload: { lateAfterDelivery, arrivalOrder: lateAfterDelivery ? 'AFTER_RELEND_DELIVERY' : 'NORMAL' },
  }
  state.evidence[evidenceId] = evidence

  transfer.receiverSignedAt = signedAt
  transfer.receiverSignatureId = command.signatureId
  transfer.receiverDeviceId = command.deviceId ?? receiver.devices[0]
  transfer.lateArrivalAt = arrivedAt
  transfer.status = lateAfterDelivery ? 'SIGNED_LATE' : 'SIGNED'
  transfer.version += 1

  const credential = state.credentials[transfer.credentialId]
  if (credential) {
    credential.status = 'SIGNED'
    credential.signedAt = signedAt
    credential.signatureId = command.signatureId
    credential.updatedAt = arrivedAt
    credential.version += 1
  }

  const handover = Object.values(state.handovers).find((item) => item.toolCode === transfer.toolCode)
  if (handover) {
    setHandoverItem(handover, 'b_signature', {
      state: 'DONE',
      evidenceIds: [evidenceId],
      actorId: receiver.id,
      detail: lateAfterDelivery
        ? `迟到签收 ${command.signatureId} 已幂等补录；不影响丙的已交割凭据`
        : `签收 ${command.signatureId} 已回写交班清单`,
    }, arrivedAt)
    addWriteback(
      handover,
      lateAfterDelivery
        ? `乙迟到的转借签收已回写（${evidenceId}）。T7 已实际交给丙，系统保持丙为当前唯一保管人，不把丙变成无凭据占用。`
        : `乙的转借签收 ${command.signatureId} 已回写交班清单（${evidenceId}）。`,
      lateAfterDelivery ? 'LATE_TRANSFER_SIGNATURE' : 'TRANSFER_SIGNATURE',
      arrivedAt,
      evidenceId,
      command.commandId,
    )
  }

  addEvent(state, 'TRANSFER_SIGNATURE', lateAfterDelivery
    ? `乙迟到签收到达并补全历史链；T7 当前保管人仍为 ${tool.custody.holderName}`
    : `乙完成 T7 班次间转借签收`, {
    at: arrivedAt,
    actorId: receiver.id,
    toolCode: transfer.toolCode,
    commandId: command.commandId,
    data: { signatureId: command.signatureId, evidenceId, lateAfterDelivery, currentCustodian: tool.custody.holderName },
  })

  return {
    signatureId: command.signatureId,
    evidenceId,
    late: lateAfterDelivery,
    currentCustodian: tool.custody.holderName,
    protectedCredentialId: findActiveRelend(state, transfer.toolCode).credential?.id,
  }
}

function handleTransferorReceipt(state: ToolTransferState, command: IngestTransferorReceiptCommand): unknown {
  const transfer = transferOf(state, command.transferId)
  const jia = actor(state, command.actorId ?? transfer.fromActorId)
  if (jia.id !== transfer.fromActorId) {
    throw new ToolTransferCommandError('PERMISSION_DENIED', `只有交出人 ${transfer.fromName} 的手机可以补录该回执`)
  }

  const existing = Object.values(state.evidence).find(
    (evidence) => evidence.type === 'TRANSFEROR_RECEIPT' && evidence.code === command.receiptId,
  )
  if (transfer.transferorReceiptId === command.receiptId || existing) {
    return { duplicate: true, receiptId: command.receiptId, evidenceId: existing?.id }
  }

  const at = command.occurredAt ?? nowIso()
  const arrivedAt = command.arrivedAt ?? nowIso()
  const evidenceId = command.evidenceId ?? `EV-JIA-RECEIPT-${command.receiptId}`
  const evidence: EvidenceRecord = {
    id: evidenceId,
    type: 'TRANSFEROR_RECEIPT',
    toolCode: transfer.toolCode,
    actorId: jia.id,
    actorName: jia.name,
    occurredAt: at,
    recordedAt: arrivedAt,
    deviceId: command.deviceId ?? jia.devices[0],
    code: command.receiptId,
    note: '甲手机的转借回执迟到后补录',
    relatedId: transfer.id,
  }
  state.evidence[evidenceId] = evidence
  transfer.transferorReceiptAt = at
  transfer.transferorReceiptId = command.receiptId
  transfer.transferorDeviceId = evidence.deviceId
  transfer.version += 1

  const handover = Object.values(state.handovers).find((item) => item.toolCode === transfer.toolCode)
  if (handover) {
    setHandoverItem(handover, 'jia_receipt', {
      state: 'DONE',
      evidenceIds: [evidenceId],
      actorId: jia.id,
      detail: `回执 ${command.receiptId} 已迟到补录`,
    }, arrivedAt)
    addWriteback(handover, `甲手机转借回执 ${command.receiptId} 已补录回写（${evidenceId}）。`, 'TRANSFEROR_RECEIPT', arrivedAt, evidenceId, command.commandId)
  }

  addEvent(state, 'TRANSFEROR_RECEIPT', `甲手机转借回执 ${command.receiptId} 迟到到达并幂等入账`, {
    at: arrivedAt,
    actorId: jia.id,
    toolCode: transfer.toolCode,
    commandId: command.commandId,
    data: { receiptId: command.receiptId, evidenceId },
  })

  return { receiptId: command.receiptId, evidenceId }
}

function handleSubmitReturn(state: ToolTransferState, command: SubmitToolReturnCommand): unknown {
  const toolCode = command.toolCode ?? T7_CODE
  const originalLoanId = command.originalLoanId ?? ORIGINAL_LOAN_T7_ID
  const tool = toolOf(state, toolCode)
  const cabinet = cabinetOf(state, command.cabinetId ?? tool.cabinetId)
  const originalLoan = state.loans[originalLoanId]
  if (!originalLoan || originalLoan.toolCode !== toolCode) {
    throw new ToolTransferCommandError('NOT_FOUND', `原借单 ${originalLoanId} 与工具 ${toolCode} 不匹配`)
  }

  const existingReturn = state.returns[command.returnId]
  if (existingReturn) {
    return {
      duplicate: true,
      returnId: existingReturn.id,
      receiptCode: existingReturn.receiptCode,
      stockAfter: tool.inStockQuantity,
      replenishmentCount: tool.replenishmentCount,
      currentCustodian: tool.custody.holderName,
      evidenceIds: [existingReturn.depositEvidenceId, existingReturn.witnessEvidenceId].filter(Boolean),
    }
  }

  const returnedBy = actor(state, command.returnedByActorId ?? 'yi')
  const transfer = command.transferId ? state.transfers[command.transferId] : Object.values(state.transfers).find((t) => t.originalLoanId === originalLoanId)
  if (transfer && returnedBy.id !== transfer.toActorId) {
    throw new ToolTransferCommandError('PERMISSION_DENIED', `该归还应由接收人 ${transfer.toName} 提交`)
  }

  if (tool.custody.kind === 'cabinet') {
    throw new ToolTransferCommandError('CONFLICT', `T7 已在柜中（${tool.custody.holderName}），不能由 ${returnedBy.name} 再次提交归还`)
  }
  if (tool.custody.holderId !== returnedBy.id) {
    throw new ToolTransferCommandError('CONFLICT', `T7 当前由「${tool.custody.holderName}」保管，${returnedBy.name} 不能提交归还`, {
      currentCustodian: tool.custody,
    })
  }
  if (transfer && !transfer.physicalReceivedAt) {
    throw new ToolTransferCommandError('INVALID_STATE', '乙尚未登记离线取得实物；未接收的乙不能作为已经归还的人', {
      transferId: transfer.id,
      waitFor: 'RECORD_PHYSICAL_RECEIPT',
    })
  }

  const at = command.occurredAt ?? nowIso()
  const depositEvidenceId = command.depositEvidenceId ?? `EV-DEP-${command.returnId}`
  if (state.evidence[depositEvidenceId]) throw new ToolTransferCommandError('CONFLICT', `入柜证据 ${depositEvidenceId} 已存在`)

  const stockMovementId = `SM-REPLENISH-${command.returnId}`
  if (state.stockMovements.some((movement) => movement.id === stockMovementId)) {
    throw new ToolTransferCommandError('CONFLICT', `归还 ${command.returnId} 的库存回补已存在`)
  }

  const depositEvidence: EvidenceRecord = {
    id: depositEvidenceId,
    type: 'CABINET_DEPOSIT',
    toolCode,
    actorId: returnedBy.id,
    actorName: returnedBy.name,
    occurredAt: at,
    recordedAt: at,
    deviceId: returnedBy.devices[0],
    code: command.depositCode ?? `DEP-${command.returnId}`,
    note: command.depositNote ?? `${returnedBy.name} 回库时把 T7 实际放入 ${cabinet.name}`,
    relatedId: command.returnId,
    payload: { cabinetId: cabinet.id, returnId: command.returnId },
  }
  state.evidence[depositEvidenceId] = depositEvidence

  const returnRecord: ReturnRecord = {
    id: command.returnId,
    toolCode,
    originalLoanId,
    transferId: transfer?.id,
    returnedByActorId: returnedBy.id,
    returnedByName: returnedBy.name,
    cabinetId: cabinet.id,
    status: 'DEPOSITED',
    submittedAt: at,
    recordedAt: at,
    depositEvidenceId,
    stockMovementId,
    commandIds: [command.commandId],
    receiptCode: `RCPT-${command.returnId}`,
  }
  state.returns[command.returnId] = returnRecord

  state.stockMovements.push({
    id: stockMovementId,
    toolCode,
    type: 'REPLENISH',
    delta: 1,
    at,
    relatedId: command.returnId,
    commandId: command.commandId,
    note: '归还入柜只允许回补一次库存',
  })
  tool.inStockQuantity += 1
  tool.replenishmentCount += 1
  tool.stockVersion += 1
  tool.cycleStatus = 'CABINET_DEPOSITED'
  tool.custody = {
    holderId: cabinet.id,
    holderName: `${cabinet.name}（已入柜，待库管见证）`,
    kind: 'cabinet',
    location: `${cabinet.name} T7 格口；入柜证据 ${depositEvidenceId}`,
    since: at,
    sourceEventId: depositEvidenceId,
    note: '实物已入柜；库管见证与点验可异步完成',
  }

  originalLoan.stage = 'CABINET_DEPOSITED'
  originalLoan.chainReturnedAt = at
  if (transfer) {
    transfer.depositedAt = at
    transfer.depositReturnId = command.returnId
    if (transfer.status === 'PHYSICALLY_RECEIVED' || transfer.status === 'ISSUED') transfer.status = 'DEPOSITED'
    transfer.version += 1
  }

  const handover = Object.values(state.handovers).find((item) => item.toolCode === toolCode)
  if (handover) {
    setHandoverItem(handover, 'cabinet_deposit', {
      state: 'DONE',
      evidenceIds: [depositEvidenceId],
      actorId: returnedBy.id,
      detail: `${returnedBy.name} 已将 T7 实际放入 ${cabinet.name}`,
    }, at)
    addWriteback(handover, `归还响应已入账：${command.returnId} 将 T7 实际入柜（证据 ${depositEvidenceId}），库存回补一次。`, 'RETURN_DEPOSIT', at, depositEvidenceId, command.commandId)
  }

  addEvent(state, 'CABINET_DEPOSIT', `${returnedBy.name} 提交归还 ${command.returnId}，T7 实际进入 ${cabinet.name}`, {
    at,
    actorId: returnedBy.id,
    toolCode,
    commandId: command.commandId,
    data: { returnId: command.returnId, receiptCode: returnRecord.receiptCode, stockAfter: tool.inStockQuantity },
  })

  if (command.keeperWitness) {
    applyKeeperWitness(state, returnRecord, command.keeperWitness, command.keeperWitness.occurredAt ?? at, command.commandId)
  }

  return {
    returnId: returnRecord.id,
    receiptCode: returnRecord.receiptCode,
    status: returnRecord.status,
    stockAfter: tool.inStockQuantity,
    replenishmentCount: tool.replenishmentCount,
    currentCustodian: tool.custody.holderName,
    depositEvidenceId,
    witnessEvidenceId: returnRecord.witnessEvidenceId,
    receipt: {
      returnId: returnRecord.id,
      originalLoanId,
      receiptCode: returnRecord.receiptCode,
      recordedAt: at,
      stockAfter: tool.inStockQuantity,
      currentCustodian: tool.custody.holderName,
    },
  }
}

function handleWitnessDeposit(state: ToolTransferState, command: WitnessCabinetDepositCommand): unknown {
  const toolCode = command.toolCode ?? T7_CODE
  const returnRecord = command.returnId ? state.returns[command.returnId] : latestReturnForTool(state, toolCode)
  if (!returnRecord) throw new ToolTransferCommandError('NOT_FOUND', '没有可见证的入柜归还记录')

  const witnessId = command.witnessEvidenceId ?? `EV-WIT-${returnRecord.id}`
  if (returnRecord.witnessEvidenceId) {
    return {
      duplicate: true,
      evidenceId: returnRecord.witnessEvidenceId,
      releaseEvidenceId: returnRecord.witnessEvidenceId,
      currentCycle: toolOf(state, toolCode).cycleStatus,
    }
  }

  const witnessInput: KeeperWitnessInput = {
    keeperId: command.keeperId ?? 'keeper',
    witnessEvidenceId: witnessId,
    witnessId: command.witnessId,
    occurredAt: command.occurredAt,
    deviceId: command.deviceId,
    note: command.note,
  }
  const evidence = applyKeeperWitness(state, returnRecord, witnessInput, command.occurredAt ?? nowIso(), command.commandId)
  return { evidenceId: evidence.id, releaseEvidenceId: evidence.id, canIssueRelend: true, currentCycle: toolOf(state, toolCode).cycleStatus }
}

function handleKeeperPointCheck(state: ToolTransferState, command: KeeperPointCheckCommand): unknown {
  const toolCode = command.toolCode ?? T7_CODE
  const returnRecord = command.returnId ? state.returns[command.returnId] : latestReturnForTool(state, toolCode)
  if (!returnRecord) throw new ToolTransferCommandError('NOT_FOUND', '没有可点验的入柜记录')
  const keeper = actor(state, command.keeperId ?? 'keeper')
  if (keeper.role !== 'keeper') throw new ToolTransferCommandError('PERMISSION_DENIED', '只有库管可以执行柜内点验')

  const existing = Object.values(state.evidence).find(
    (evidence) => evidence.type === 'KEEPER_POINT_CHECK' && evidence.code === command.checkId,
  )
  if (existing || returnRecord.inspectionEvidenceId) {
    return { duplicate: true, checkId: command.checkId, evidenceId: existing?.id ?? returnRecord.inspectionEvidenceId }
  }

  const at = command.occurredAt ?? nowIso()
  const evidenceId = command.evidenceId ?? `EV-CHECK-${command.checkId}`
  const evidence: EvidenceRecord = {
    id: evidenceId,
    type: 'KEEPER_POINT_CHECK',
    toolCode,
    actorId: keeper.id,
    actorName: keeper.name,
    occurredAt: at,
    recordedAt: at,
    deviceId: keeper.devices[0],
    code: command.checkId,
    note: command.note ?? (command.result === 'MATCH' ? '库管点验：实物、格口与凭证一致' : '库管点验发现差异，需冻结再借资格'),
    relatedId: returnRecord.id,
    payload: { result: command.result },
  }
  state.evidence[evidenceId] = evidence
  returnRecord.inspectionEvidenceId = evidenceId
  returnRecord.status = 'CHECKED'
  const tool = toolOf(state, toolCode)
  tool.inspectionStatus = command.result
  if (command.result === 'MISMATCH') {
    tool.qualificationVersion += 1
    tool.cycleStatus = 'CABINET_DEPOSITED'
  }

  const handover = Object.values(state.handovers).find((item) => item.toolCode === toolCode)
  if (handover) {
    setHandoverItem(handover, 'keeper_point_check', {
      state: 'DONE',
      evidenceIds: [evidenceId],
      actorId: keeper.id,
      detail: `${command.result === 'MATCH' ? '点验一致' : '点验差异'}：${command.checkId}`,
    }, at)
    addWriteback(handover, `库管点验单独完成（${evidenceId}，结果 ${command.result}）；不要求借用人同时在线。`, 'KEEPER_POINT_CHECK', at, evidenceId, command.commandId)
  }

  addEvent(state, 'KEEPER_POINT_CHECK', `库管点验 T7：${command.result}（${command.checkId}）`, {
    at,
    actorId: keeper.id,
    toolCode,
    commandId: command.commandId,
    data: { checkId: command.checkId, result: command.result },
  })

  return { evidenceId, result: command.result, inspectionStatus: tool.inspectionStatus }
}

function handleContinueHandover(state: ToolTransferState, command: ContinueHandoverCommand): unknown {
  const handover = handoverOf(state, command.handoverId ?? HANDOVER_T7_ID)
  const witness = Object.values(state.returns)
    .filter((record) => record.toolCode === handover.toolCode && record.witnessEvidenceId)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]

  if (!witness) {
    throw new ToolTransferCommandError(
      'HANDOVER_WAIT_EVIDENCE',
      '现有现场证据尚不足以继续交班：至少需要一份库管入柜见证；该见证可解除等待',
      { handoverId: handover.id, releaseEvidenceKey: 'keeper_witness', waitFor: 'WITNESS_CABINET_DEPOSIT' },
    )
  }

  const at = command.occurredAt ?? nowIso()
  const duty = actor(state, command.actorId ?? 'duty')
  handover.status = 'CONTINUED_WITH_EVIDENCE'
  handover.continuedAt = at
  setHandoverItem(handover, 'handover_continue', {
    state: 'DONE',
    evidenceIds: [witness.witnessEvidenceId!],
    actorId: duty.id,
    detail: `凭库管入柜见证 ${witness.witnessEvidenceId} 继续交班；欠签名/点验不阻塞现场交接`,
  }, at)
  addWriteback(
    handover,
    `值班人凭现有现场证据继续交班（见证 ${witness.witnessEvidenceId}）。乙签收与库管点验分开异步完成，不假设三人同时在线。`,
    'HANDOVER_CONTINUED',
    at,
    witness.witnessEvidenceId,
    command.commandId,
  )
  addEvent(state, 'HANDOVER_CONTINUED', '值班人凭库管入柜见证继续班次交接', {
    at,
    actorId: duty.id,
    toolCode: handover.toolCode,
    commandId: command.commandId,
    data: { witnessEvidenceId: witness.witnessEvidenceId },
  })

  return { handoverId: handover.id, status: handover.status, releaseEvidenceId: witness.witnessEvidenceId }
}

function handleCreateRelend(state: ToolTransferState, command: CreateRelendLoanCommand): unknown {
  const toolCode = command.toolCode ?? T7_CODE
  const eligibility = evaluateRelendEligibility(state, toolCode)
  if (!eligibility.eligible) {
    throw new ToolTransferCommandError('RELEND_NOT_ELIGIBLE', eligibility.reasons[0]?.message ?? 'T7 当前不具备再借资格', {
      reasons: eligibility.reasons,
    })
  }

  if (command.idempotencyKey) {
    const existing = Object.values(state.loans).find((loan) => loan.idempotencyKey === command.idempotencyKey)
    if (existing) {
      return { duplicate: true, loanId: existing.id, credentialId: existing.credentialId, redeemable: true }
    }
  }

  const borrower = actor(state, command.borrowerActorId ?? 'bing')
  const issuer = actor(state, command.issuedByActorId ?? 'duty')
  const at = command.occurredAt ?? nowIso()
  const loanId = command.loanId ?? `LOAN-${toolCode}-BING-${state.seq + 1}`
  const credentialId = command.credentialId ?? `CRED-${loanId}`
  if (state.loans[loanId] || state.credentials[credentialId]) {
    throw new ToolTransferCommandError('CONFLICT', '新借单或凭据编号已存在')
  }

  const tool = toolOf(state, toolCode)
  const loan: LoanRecord = {
    id: loanId,
    toolCode,
    chainId: `CHAIN-${toolCode}-RELEND`,
    kind: 'RELEND',
    borrowerId: borrower.id,
    borrowerName: borrower.name,
    status: 'CREDENTIAL_ISSUED',
    stage: 'READY_TO_RELEND',
    createdAt: at,
    issuedAt: at,
    credentialId,
    idempotencyKey: command.idempotencyKey,
  }
  const credential: Credential = {
    id: credentialId,
    kind: 'RELEND_PICKUP',
    toolCode,
    loanId,
    holderId: borrower.id,
    holderName: borrower.name,
    issuerId: issuer.id,
    issuerName: issuer.name,
    status: 'ISSUED',
    version: 1,
    createdAt: at,
    updatedAt: at,
    redeemable: true,
    metadata: { cabinetId: tool.cabinetId, evidence: eligibility.releaseEvidence?.id ?? '' },
  }

  state.loans[loanId] = loan
  state.credentials[credentialId] = credential
  tool.reservedQuantity = 1
  tool.reservedLoanId = loanId
  tool.reservedCredentialId = credentialId

  const event = addEvent(state, 'RELEND_CREDENTIAL_ISSUED', `丙的 T7 新借凭据 ${credentialId} 已开出，等待库管开柜兑现`, {
    at,
    actorId: issuer.id,
    toolCode,
    commandId: command.commandId,
    data: { loanId, credentialId, borrowerId: borrower.id },
  })

  const handover = Object.values(state.handovers).find((item) => item.toolCode === toolCode)
  if (handover) {
    addWriteback(handover, `丙的新借凭据 ${credentialId} 已凭库管入柜见证开出；实物仍在柜中，兑现前不产生第二保管人。`, 'RELEND_CREDENTIAL_ISSUED', at, credentialId, command.commandId)
  }

  return {
    loanId,
    credentialId,
    borrowerName: borrower.name,
    redeemable: true,
    currentCustodian: tool.custody.holderName,
    eventId: event.id,
  }
}

function handleOpenLock(state: ToolTransferState, command: OpenCabinetLockCommand): unknown {
  const toolCode = command.toolCode ?? T7_CODE
  const tool = toolOf(state, toolCode)
  const cabinet = cabinetOf(state, command.cabinetId ?? tool.cabinetId)
  const keeper = actor(state, command.keeperId ?? cabinet.keeperId)
  if (keeper.role !== 'keeper' || cabinet.keeperId !== keeper.id) {
    throw new ToolTransferCommandError('PERMISSION_DENIED', `${keeper.name} 没有 ${cabinet.name} 的发放资格`)
  }
  if (cabinet.status !== 'ACTIVE') throw new ToolTransferCommandError('INVALID_STATE', `柜锁 ${cabinet.id} 当前不可开`)

  const at = command.occurredAt ?? nowIso()
  const sessionId = command.lockSessionId ?? `LOCK-${cabinet.id}-${state.seq + 1}`
  if (state.lockSessions.some((session) => session.id === sessionId)) {
    throw new ToolTransferCommandError('CONFLICT', `柜锁会话 ${sessionId} 已存在`)
  }

  const event = addEvent(state, 'CABINET_LOCK_OPENED', `库管 ${keeper.name} 再次开启 ${cabinet.name} 锁`, {
    at,
    actorId: keeper.id,
    toolCode,
    commandId: command.commandId,
    data: { cabinetId: cabinet.id, sessionId, credentialId: command.credentialId },
  })

  const session: LockSession = {
    id: sessionId,
    cabinetId: cabinet.id,
    toolCode,
    keeperId: keeper.id,
    keeperName: keeper.name,
    openedAt: at,
    status: 'OPEN',
    credentialId: command.credentialId,
    eventId: event.id,
  }
  state.lockSessions.push(session)

  const brief = getCabinetLockBrief(state, cabinet.id, toolCode, command.credentialId, sessionId)
  return { ...brief, lockSessionId: sessionId }
}

function handleRedeemRelend(state: ToolTransferState, command: RedeemRelendLoanCommand): unknown {
  const credential = command.credentialId ? state.credentials[command.credentialId] : undefined
  const loan = command.loanId ? state.loans[command.loanId] : credential?.loanId ? state.loans[credential.loanId] : undefined

  if (!loan || loan.kind !== 'RELEND') throw new ToolTransferCommandError('NOT_FOUND', '没有找到丙的新借单')
  const targetCredential = credential ?? (loan.credentialId ? state.credentials[loan.credentialId] : undefined)
  if (!targetCredential) throw new ToolTransferCommandError('NOT_FOUND', '没有找到丙的兑现凭据')

  const keeper = actor(state, command.keeperId ?? 'keeper')
  if (keeper.role !== 'keeper') throw new ToolTransferCommandError('PERMISSION_DENIED', '只有库管可以开柜兑现工具')

  if (loan.status === 'DELIVERED' || targetCredential.status === 'REDEEMED') {
    throw new ToolTransferCommandError('STALE_CREDENTIAL', `丙的凭据 ${targetCredential.id} 已兑现，不能再次发放 T7`, {
      loanId: loan.id,
      credentialId: targetCredential.id,
      currentCustodian: toolOf(state, loan.toolCode).custody,
    })
  }
  if (targetCredential.status !== 'ISSUED' || !targetCredential.redeemable || loan.status !== 'CREDENTIAL_ISSUED') {
    throw new ToolTransferCommandError('STALE_CREDENTIAL', `凭据 ${targetCredential.id} 当前状态 ${targetCredential.status}，不能兑现`, {
      credentialId: targetCredential.id,
      status: targetCredential.status,
    })
  }

  const tool = toolOf(state, loan.toolCode)
  if (tool.cycleStatus !== 'READY_TO_RELEND' || tool.custody.kind !== 'cabinet') {
    throw new ToolTransferCommandError(
      'RELEND_NOT_ELIGIBLE',
      `T7 当前为「${CYCLE_STATUS_LABEL[tool.cycleStatus]}」、保管位置为${tool.custody.kind === 'cabinet' ? '柜内' : '人员'}，不能兑现该凭据`,
      { currentCycle: tool.cycleStatus, currentCustody: tool.custody },
    )
  }

  let session: LockSession | undefined
  if (command.lockSessionId) {
    session = state.lockSessions.find((item) => item.id === command.lockSessionId)
    if (!session) throw new ToolTransferCommandError('NOT_FOUND', `柜锁会话 ${command.lockSessionId} 不存在`)
    if (session.status !== 'OPEN') throw new ToolTransferCommandError('STALE_STATE', `柜锁会话 ${session.id} 已使用或关闭`)
    if (session.cabinetId !== tool.cabinetId || session.toolCode !== tool.code || session.keeperId !== keeper.id) {
      throw new ToolTransferCommandError('PERMISSION_DENIED', '柜锁会话与工具、柜具或库管不匹配')
    }
  }

  const at = command.occurredAt ?? nowIso()
  const borrower = actor(state, loan.borrowerId)
  const deliveryEvidenceId = `EV-DEL-${loan.id}`
  if (!state.evidence[deliveryEvidenceId]) {
    state.evidence[deliveryEvidenceId] = {
      id: deliveryEvidenceId,
      type: 'LOAN_DELIVERY',
      toolCode: tool.code,
      actorId: keeper.id,
      actorName: keeper.name,
      occurredAt: at,
      recordedAt: at,
      witnessActorId: keeper.id,
      witnessName: keeper.name,
      note: command.deliveryLocation ?? `${tool.cabinetName}柜口，库管开柜并将 T7 实际交给丙`,
      relatedId: loan.id,
      payload: { credentialId: targetCredential.id, lockSessionId: session?.id, redemptionId: command.redemptionId },
    }
  }

  loan.status = 'DELIVERED'
  loan.deliveredAt = at
  targetCredential.status = 'REDEEMED'
  targetCredential.redeemable = false
  targetCredential.redeemedAt = at
  targetCredential.version += 1

  tool.cycleStatus = 'RELENTED'
  tool.custody = {
    holderId: borrower.id,
    holderName: borrower.name,
    kind: 'person',
    location: command.deliveryLocation ?? '柜口现场已交割',
    since: at,
    sourceEventId: deliveryEvidenceId,
    note: '新借用已实际交割；此后到达的乙历史签收不得改变本保管关系',
  }
  tool.inStockQuantity = 0
  tool.reservedQuantity = 0
  tool.reservedLoanId = undefined
  tool.reservedCredentialId = undefined
  tool.activeLoanId = loan.id
  tool.stockVersion += 1

  state.stockMovements.push({
    id: `SM-ALLOC-${loan.id}`,
    toolCode: tool.code,
    type: 'ALLOCATE',
    delta: -1,
    at,
    relatedId: loan.id,
    commandId: command.commandId,
    note: '丙凭据兑现并实际交割，柜内数量减一',
  })

  if (session) {
    session.status = 'CONSUMED'
    session.credentialId = targetCredential.id
    session.closedAt = at
  }

  const handover = Object.values(state.handovers).find((item) => item.toolCode === tool.code)
  if (handover) {
    addWriteback(
      handover,
      `丙的凭据 ${targetCredential.id} 已由库管开柜兑现并实际交割（${deliveryEvidenceId}）；T7 当前唯一保管人为丙。`,
      'RELEND_DELIVERED',
      at,
      deliveryEvidenceId,
      command.commandId,
    )
  }

  addEvent(state, 'LOAN_DELIVERY', `库管兑现 ${targetCredential.id}，T7 已实际交给丙`, {
    at,
    actorId: keeper.id,
    toolCode: tool.code,
    commandId: command.commandId,
    data: { loanId: loan.id, credentialId: targetCredential.id, borrowerId: borrower.id, lockSessionId: session?.id },
  })

  return {
    loanId: loan.id,
    credentialId: targetCredential.id,
    deliveredTo: borrower.name,
    currentCustodian: tool.custody.holderName,
    deliveryEvidenceId,
    stockAfter: tool.inStockQuantity,
  }
}

function handleSignRelend(state: ToolTransferState, command: SignRelendLoanCommand): unknown {
  const loan = command.loanId ? state.loans[command.loanId] : undefined
  const credential = command.credentialId ? state.credentials[command.credentialId] : loan?.credentialId ? state.credentials[loan.credentialId] : undefined
  if (!loan || !credential) throw new ToolTransferCommandError('NOT_FOUND', '没有找到丙的借单或凭据')
  const borrower = actor(state, command.actorId ?? loan.borrowerId)
  const existing = Object.values(state.evidence).find(
    (evidence) => evidence.type === 'LOAN_SIGNATURE' && evidence.code === command.signatureId,
  )
  if (loan.signedAt || existing) return { duplicate: true, signatureId: command.signatureId, evidenceId: existing?.id }

  const at = command.occurredAt ?? nowIso()
  const evidenceId = `EV-C-SIG-${command.signatureId}`
  state.evidence[evidenceId] = {
    id: evidenceId,
    type: 'LOAN_SIGNATURE',
    toolCode: loan.toolCode,
    actorId: borrower.id,
    actorName: borrower.name,
    occurredAt: at,
    recordedAt: at,
    deviceId: command.deviceId ?? borrower.devices[0],
    code: command.signatureId,
    relatedId: loan.id,
    note: '丙借用人签字与库管点验分开进行',
  }
  loan.signedAt = at
  credential.signatureId = command.signatureId
  credential.signedAt = at
  credential.version += 1
  addEvent(state, 'LOAN_SIGNATURE', `丙补回 T7 新借签字 ${command.signatureId}`, {
    at,
    actorId: borrower.id,
    toolCode: loan.toolCode,
    commandId: command.commandId,
  })
  return { signatureId: command.signatureId, evidenceId }
}

function handleUseWindowCredential(state: ToolTransferState, command: UseWindowCredentialCommand): unknown {
  const credential = state.credentials[command.credentialId]
  if (!credential) throw new ToolTransferCommandError('NOT_FOUND', `旧窗口凭据 ${command.credentialId} 不存在`)
  if (command.expectedCredentialVersion !== undefined && credential.version !== command.expectedCredentialVersion) {
    throw new ToolTransferCommandError('STALE_CREDENTIAL', `旧窗口凭据版本 v${command.expectedCredentialVersion} 已过期，当前 v${credential.version}`, {
      credentialId: credential.id,
      currentVersion: credential.version,
    })
  }
  if (credential.status !== 'ISSUED' || !credential.redeemable) {
    throw new ToolTransferCommandError('STALE_CREDENTIAL', `原凭据 ${credential.id} 状态为 ${credential.status}，不能再次发走工具`, {
      credentialId: credential.id,
      currentStatus: credential.status,
    })
  }

  const tool = state.tools[credential.toolCode]
  const linkedTransfer = credential.transferId ? state.transfers[credential.transferId] : undefined
  const stillDispatchable =
    credential.kind === 'WINDOW_DISPATCH' &&
    tool?.cycleStatus === 'TRANSFER_IN_TRANSIT' &&
    tool.custody.holderId === credential.holderId &&
    (!linkedTransfer || linkedTransfer.status === 'ISSUED')

  if (!stillDispatchable) {
    throw new ToolTransferCommandError(
      'STALE_CREDENTIAL',
      `柜内资格/保管链已变更：${tool ? `${tool.code} 当前为「${CYCLE_STATUS_LABEL[tool.cycleStatus]}」，保管人 ${tool.custody.holderName}` : '工具状态缺失'}。旧窗口只能交回原凭据，不能再次发走工具。`,
      {
        credentialId: credential.id,
        currentCycle: tool?.cycleStatus,
        currentCustody: tool?.custody,
        transferStatus: linkedTransfer?.status,
        canSurrender: true,
      },
    )
  }

  credential.status = 'REDEEMED'
  credential.redeemable = false
  credential.redeemedAt = command.occurredAt ?? nowIso()
  credential.version += 1
  addEvent(state, 'CREDENTIAL_USED', `旧窗口凭据 ${credential.id} 在有效状态下执行一次发运`, {
    at: command.occurredAt ?? nowIso(),
    actorId: credential.holderId,
    toolCode: credential.toolCode,
    commandId: command.commandId,
  })
  return { credentialId: credential.id, executed: true }
}

function handleSurrenderCredential(state: ToolTransferState, command: SurrenderCredentialCommand): unknown {
  const credential = state.credentials[command.credentialId]
  if (!credential) throw new ToolTransferCommandError('NOT_FOUND', `凭据 ${command.credentialId} 不存在`)
  if (credential.status === 'RETURNED') {
    return { duplicate: true, credentialId: credential.id, status: credential.status }
  }

  const at = command.occurredAt ?? nowIso()
  const actorId = command.actorId ?? credential.holderId
  const actorRecord = state.actors[actorId]
  credential.status = 'RETURNED'
  credential.redeemable = false
  credential.returnedAt = at
  credential.version += 1

  addEvent(state, 'CREDENTIAL_RETURNED', `${actorRecord?.name ?? actorId} 在旧窗口交回原凭据 ${credential.id}；未发生工具发放或转交`, {
    at,
    actorId,
    toolCode: credential.toolCode,
    commandId: command.commandId,
    data: { reason: command.reason ?? '柜内资格已变更，交回旧凭据' },
  })

  const handover = Object.values(state.handovers).find((item) => item.toolCode === credential.toolCode)
  if (handover) {
    addWriteback(handover, `旧窗口已交回原凭据 ${credential.id}；系统未再次发走 ${credential.toolCode}。`, 'CREDENTIAL_RETURNED', at, credential.id, command.commandId)
  }

  return {
    credentialId: credential.id,
    status: credential.status,
    toolCustody: state.tools[credential.toolCode]?.custody,
  }
}

function dispatchCommand(state: ToolTransferState, command: ToolTransferCommand): unknown {
  switch (command.kind) {
    case 'CREATE_TRANSFER':
      return handleCreateTransfer(state, command)
    case 'RECORD_PHYSICAL_RECEIPT':
      return handlePhysicalReceipt(state, command)
    case 'SIGN_TRANSFER':
      return handleSignTransfer(state, command)
    case 'INGEST_TRANSFEROR_RECEIPT':
      return handleTransferorReceipt(state, command)
    case 'SUBMIT_TOOL_RETURN':
      return handleSubmitReturn(state, command)
    case 'WITNESS_CABINET_DEPOSIT':
      return handleWitnessDeposit(state, command)
    case 'KEEPER_POINT_CHECK':
      return handleKeeperPointCheck(state, command)
    case 'CONTINUE_HANDOVER':
      return handleContinueHandover(state, command)
    case 'CREATE_RELEND_LOAN':
      return handleCreateRelend(state, command)
    case 'OPEN_CABINET_LOCK':
      return handleOpenLock(state, command)
    case 'REDEEM_RELEND_LOAN':
      return handleRedeemRelend(state, command)
    case 'SIGN_RELEND_LOAN':
      return handleSignRelend(state, command)
    case 'USE_WINDOW_CREDENTIAL':
      return handleUseWindowCredential(state, command)
    case 'SURRENDER_CREDENTIAL':
      return handleSurrenderCredential(state, command)
    default: {
      const exhaustive: never = command
      throw new ToolTransferCommandError('INVALID_STATE', `不支持的命令：${String((exhaustive as { kind?: string }).kind)}`)
    }
  }
}

/**
 * 执行命令。同一 commandId 的重试直接返回首次结果；业务幂等键在 handler 内去重。
 * 失败时返回 ok:false，不把半成品状态写入持久层。
 */
export function executeCommand(input: ToolTransferState, command: ToolTransferCommand): ExecutionResult {
  const state = cloneState(input)

  const processed = state.processedCommands[command.commandId]
  if (processed) {
    return { ok: true, state, data: processed.data, cached: true }
  }

  if (command.expectedStateVersion !== undefined && command.expectedStateVersion !== state.version) {
    const tool = state.tools[T7_CODE]
    return {
      ok: false,
      code: 'STALE_STATE',
      message: `旧窗口基于状态 v${command.expectedStateVersion}，当前已是 v${state.version}；请刷新后交回原凭据，不能按旧画面再次发走工具。`,
      state,
      details: {
        expectedVersion: command.expectedStateVersion,
        currentVersion: state.version,
        currentCycle: tool?.cycleStatus,
        currentCustody: tool?.custody,
      },
    }
  }

  try {
    const data = dispatchCommand(state, command)
    const at = command.occurredAt ?? nowIso()
    state.version += 1
    state.updatedAt = at
    state.processedCommands[command.commandId] = { commandId: command.commandId, at, ok: true, data }
    return { ok: true, state, data }
  } catch (error) {
    if (error instanceof ToolTransferCommandError) {
      return {
        ok: false,
        code: error.code,
        message: error.message,
        state,
        details: error.details,
      }
    }
    throw error
  }
}
