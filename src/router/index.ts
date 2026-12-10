import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import HomeView from '../views/HomeView.vue'

/** 匯出路由表，測試可以用同一份路由搭配記憶體 history。 */
export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: HomeView },
  // 新增不放在 /backends/new：「new」是合法的後端名稱，會和 /backends/:name 撞在一起
  { path: '/add', name: 'backend-new', component: () => import('../views/AddBackendView.vue') },
  { path: '/backends/:name', name: 'backend', component: () => import('../views/BackendView.vue'), props: true },
  // 由 functions/authorize.ts 導過來：?rid=<待核准請求> 或 ?error=<不可信的授權請求>
  { path: '/approve', name: 'approve', component: () => import('../views/ApproveView.vue') },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  // 清單與內頁來回時，按返回要回到原本的位置；新開的頁面從頂端開始
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes,
})

export default router
