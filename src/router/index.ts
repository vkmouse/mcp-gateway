import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    // 由 functions/authorize.ts 導過來：?rid=<待核准請求> 或 ?error=<不可信的授權請求>
    { path: '/approve', name: 'approve', component: () => import('../views/ApproveView.vue') },
  ],
})

export default router
