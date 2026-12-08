import { allRows, saveRows } from '@/data/local-store'
import { MODULE_BY_KEY } from '@/data/modules'
import type { EntryRow } from '@/data/types'
import {
  createSeedState,
  executeCommand,
  type ExecutionResult,
  type HandoverChecklist,
  type ToolTransferCommand,
  type ToolTransferState,
} from './tool-transfer-engine'

const STORAGE_KEY = 'patrol-notes:tool-transfer:v1'
const LAST_RETURN_COMMAND_KEY = 'patrol-notes:tool-transfer:last-return-command:v1'

function isBrowserStorageAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

export function saveLastReturnCommand(command: ToolTransferCommand): void {
  if (!isBrowserStorageAvailable() || command.kind !== 'SUBMIT_TOOL_RETURN') return
  try {
    window.localStorage.setItem(LAST_RETURN_COMMAND_KEY, JSON.stringify(command))
  } catch {
    // 忽略草稿保存失败，不影响台账命令本身。
  }
}

export function loadLastReturnCommand(): ToolTransferCommand | null {
  if (!isBrowserStorageAvailable()) return null
  try {
    const raw = window.localStorage.getItem(LAST_RETURN_COMMAND_KEY)
    if (!raw) return null
    const command = JSON.parse(raw) as ToolTransferCommand
    if (command.kind === 'SUBMIT_TOOL_RETURN' && typeof command.commandId === 'string' && typeof command.returnId === 'string') {
      return command
    }
    return null
  } catch {
    return null
  }
}

export function clearLastReturnCommand(): void {
  if (!isBrowserStorageAvailable()) return
  try {
    window.localStorage.removeItem(LAST_RETURN_COMMAND_KEY)
  } catch {
    // ignore
  }
}

function cloneSeed(): ToolTransferState {
  return JSON.parse(JSON.stringify(createSeedState())) as ToolTransferState
}

export function loadToolTransferState(): ToolTransferState {
  if (!isBrowserStorageAvailable()) return cloneSeed()

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const seed = cloneSeed()
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
    const parsed = JSON.parse(raw) as Partial<ToolTransferState>
    if (parsed.schemaVersion !== 1 || !parsed.tools || !parsed.version) {
      const seed = cloneSeed()
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
    return parsed as ToolTransferState
  } catch {
    const seed = cloneSeed()
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed))
    } catch {
      // 存储不可用时仍允许当前页面内存演练。
    }
    return seed
  }
}

export function persistToolTransferState(state: ToolTransferState): void {
  if (!isBrowserStorageAvailable()) return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 配额或隐私模式下保留内存状态，页面仍可完成本次操作。
  }
}

export function resetToolTransferState(): ToolTransferState {
  const seed = cloneSeed()
  persistToolTransferState(seed)
  return seed
}

function handoverRowFromChecklist(handover: HandoverChecklist, state: ToolTransferState): EntryRow {
  const meta = MODULE_BY_KEY.get('handover')
  const fields = meta?.fields ?? [
    '交出人员',
    '接班人员',
    '未完成项',
    '交接地点',
    '登记编号',
    '负责人',
    '生效版本',
    '附注',
  ]
  const outstanding = handover.items.filter((item) => item.state !== 'DONE').map((item) => item.label)
  const latestWritebacks = handover.writebacks.slice(-6).map((item) => `${item.at.slice(11, 16)} ${item.text}`)
  const status =
    handover.status === 'COMPLETE'
      ? '已确认'
      : handover.status === 'CONTINUED_WITH_EVIDENCE'
        ? '待确认'
        : '草稿'

  const values: Record<string, string> = {
    ['交出人员']: handover.fromName,
    ['接班人员']: handover.toName,
    ['未完成项']: outstanding.length ? outstanding.join('；') : 'T7 工具转借事项已全部闭环',
    ['交接地点']: handover.location,
    ['登记编号']: handover.code,
    ['负责人']: '工具转借办理回写',
    ['生效版本']: `tool-transfer-v${state.version}`,
    ['附注']: latestWritebacks.join(' | ').slice(0, 1800),
  }

  return {
    id: 0,
    ...Object.fromEntries(fields.map((field) => [field, values[field] ?? ''])),
    status,
    pending: status !== '已确认',
    abnormal: outstanding.some((label) => label.includes('差异')),
    ...values,
  } as EntryRow
}

/** 将转借签收/见证结果回写到既有“班次交接”清单，保持共享工作台可查。 */
export async function syncHandoverToWorkbench(state: ToolTransferState): Promise<void> {
  const handover = Object.values(state.handovers)[0]
  if (!handover) return

  try {
    const all = await allRows()
    const rows = [...(all.handover ?? [])]
    const existingIndex = rows.findIndex((row) => String(row['登记编号'] ?? '') === handover.code)
    const row = handoverRowFromChecklist(handover, state)

    if (existingIndex >= 0) {
      const existing = rows[existingIndex]
      rows[existingIndex] = {
        ...existing,
        ...row,
        id: existing.id,
      }
    } else {
      const nextId = Math.max(0, ...rows.map((item) => Number(item.id) || 0)) + 1
      rows.push({ ...row, id: nextId })
    }
    await saveRows('handover', rows)
  } catch (error) {
    // 回写共享清单失败不应阻止转借台账本身落盘；页面时间线仍保留证据。
    console.warn('工具转借结果回写交班清单失败', error)
  }
}

export async function dispatchToolTransfer(command: ToolTransferCommand): Promise<ExecutionResult> {
  const current = loadToolTransferState()
  const result = executeCommand(current, command)
  if (result.ok) {
    persistToolTransferState(result.state)
    await syncHandoverToWorkbench(result.state)
  }
  return result
}

export async function saveScenarioState(state: ToolTransferState): Promise<void> {
  persistToolTransferState(state)
  await syncHandoverToWorkbench(state)
}
