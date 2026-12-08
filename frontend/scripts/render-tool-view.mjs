// 轻量 SSR 冒烟：在不启动浏览器的情况下挂载 ToolTransferView，
// 确认模板、路由注入、种子数据和关键 testid 能完整渲染。
import { createServer } from 'vite'
import { createApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { renderToString } from 'vue/server-renderer'

const vite = await createServer({
  logLevel: 'error',
  server: { middlewareMode: true },
})

try {
  const ToolTransferView = (await vite.ssrLoadModule('/src/views/ToolTransferView.vue')).default
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/tool-transfer', name: 'tool-transfer-smoke', component: ToolTransferView }],
  })
  const app = createApp(ToolTransferView)
  app.use(router)
  await router.push('/tool-transfer?q=LOAN-T7-20261208-JIA')
  await router.isReady()

  const html = await renderToString(app)
  const required = [
    'data-testid="tool-transfer-page"',
    'data-testid="run-scenario"',
    'data-testid="create-transfer-hero"',
    'data-testid="create-transfer"',
    'data-testid="current-custodian"',
    'data-testid="cycle-stepper"',
    'data-testid="handover-detail"',
    'data-testid="handover-item-b_signature"',
    'data-testid="relend-eligibility"',
    'data-testid="release-hints"',
    'data-testid="submit-return"',
    'data-testid="retry-return"',
    'data-testid="keeper-witness"',
    'data-testid="create-relend"',
    'data-testid="open-cabinet-lock"',
    'data-testid="redeem-relend"',
    'data-testid="stale-old-window-use"',
    'data-testid="return-stale-credential"',
    'data-testid="event-timeline"',
    '甲',
    '乙',
    '丙',
    'T7',
    '转交在途',
    '乙班次间转借签收',
  ]

  const missing = required.filter((token) => !html.includes(token))
  if (missing.length) {
    console.error('SSR 冒烟缺少关键内容：', missing)
    process.exitCode = 1
  } else {
    console.log(`✅ ToolTransferView SSR 冒烟通过，渲染 ${html.length} 字符，包含 ${required.length} 个关键标记`)
  }
} catch (error) {
  console.error('ToolTransferView SSR 冒烟失败：', error)
  process.exitCode = 1
} finally {
  await vite.close()
}
