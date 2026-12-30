<script setup>
import { onMounted, watch } from 'vue'

const props = defineProps({
  currentUser: { type: Object, default: null }
})

const emit = defineEmits(['logout', 'profile-updated'])
const route = useRoute()
const { isCollapsed } = useDesktopSidebar()
const links = computed(() => [
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard', show: true },
  { to: '/users', label: 'Manage Users', icon: 'users', show: ['superadmin', 'system_admin'].includes(props.currentUser?.role_name) },
  { to: '/organizations', label: 'Manage Organizations', icon: 'organizations', show: ['superadmin', 'system_admin'].includes(props.currentUser?.role_name) },
  { to: '/concerns', label: 'Manage Concerns', icon: 'concerns', show: true },
  { to: '/concern-categories', label: 'Concern Categories', icon: 'categories', show: props.currentUser?.role_name === 'superadmin' },
  { to: '/login-history', label: 'Login History', icon: 'history', show: props.currentUser?.role_name === 'superadmin' }
].filter(link => link.show))

function syncSidebarWidth(collapsed) {
  if (import.meta.client) {
    document.documentElement.style.setProperty('--desktop-sidebar-width', collapsed ? '5rem' : '16rem')
  }
}

function toggleSidebar() {
  isCollapsed.value = !isCollapsed.value
}

watch(isCollapsed, syncSidebarWidth, { immediate: true })

onMounted(() => {
  try {
    isCollapsed.value = localStorage.getItem('concern-sidebar-collapsed') === 'true'
  } catch {
    // Keep the current in-memory preference when storage is unavailable.
  }
  syncSidebarWidth(isCollapsed.value)
})

watch(isCollapsed, (collapsed) => {
  try {
    localStorage.setItem('concern-sidebar-collapsed', String(collapsed))
  } catch {
    // Sidebar collapsing remains usable when browser storage is unavailable.
  }
})
</script>

<template>
  <aside
    class="desktop-sidebar fixed inset-y-0 left-0 z-40 hidden h-screen flex-col bg-blue-950 text-white lg:flex"
    :class="isCollapsed ? 'w-20' : 'w-64'"
    :data-collapsed="isCollapsed"
    :aria-label="isCollapsed ? 'Collapsed main navigation' : 'Main navigation'"
  >
    <div class="flex min-h-24 items-center px-4 py-5" :class="isCollapsed ? 'justify-center px-2' : ''">
      <div v-if="isCollapsed" class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white" title="Felcris Centrale">
        <img src="/images/Felcriscentrale-Logo-for-title.jpeg" alt="Felcris Centrale" class="h-9 w-9 object-cover" />
      </div>
      <div v-else class="min-w-0">
        <h1 class="truncate text-lg font-bold">Felcris Centrale</h1>
        <p class="mt-1 truncate text-xs text-slate-400">Concern Management System</p>
      </div>

    </div>

    <nav class="sidebar-navigation flex-1 space-y-1 overflow-y-auto px-3 py-4" :class="isCollapsed ? 'px-2' : ''" aria-label="Main menu">
      <NuxtLink
        v-for="link in links"
        :key="link.to"
        :to="link.to"
        :aria-label="link.label"
        :title="isCollapsed ? link.label : undefined"
        :aria-current="route.path === link.to ? 'page' : undefined"
        :class="[
          route.path === link.to ? 'bg-blue-800 text-white' : 'text-blue-100/80 hover:bg-white hover:text-black',
          isCollapsed ? 'justify-center px-0' : 'gap-3 px-4'
        ]"
        class="sidebar-nav-link flex min-h-11 items-center rounded-lg py-3 text-sm font-medium transition duration-200 ease-out hover:scale-[1.02] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <NavIcon :name="link.icon" />
        <span class="sidebar-nav-label overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200" :class="isCollapsed ? 'max-w-0 opacity-0' : 'max-w-52 opacity-100'">{{ link.label }}</span>
      </NuxtLink>
    </nav>

    <div class="mt-auto p-3" :class="isCollapsed ? 'px-2' : 'p-4'">
      <UserProfileControl
        :current-user="currentUser"
        :compact="isCollapsed"
        @logout="emit('logout')"
        @profile-updated="emit('profile-updated', $event)"
      />

      <div class="mt-3 border-t border-blue-200/15 pt-3">
        <button
          type="button"
          class="sidebar-toggle group inline-flex min-h-10 w-full cursor-pointer items-center rounded-lg text-blue-100/80 transition duration-200 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
          :class="isCollapsed ? 'justify-center px-0' : 'gap-3 px-2'"
          :aria-label="isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          :aria-expanded="!isCollapsed"
          :title="isCollapsed ? 'Expand sidebar' : undefined"
          @click="toggleSidebar"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-110 group-active:scale-95" :class="isCollapsed ? 'rotate-180' : ''" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M14.25 5.25 7.5 12l6.75 6.75M16.5 5.25 9.75 12l6.75 6.75" />
          </svg>
          <span v-if="!isCollapsed" class="text-xs font-semibold">Collapse sidebar</span>
        </button>
      </div>
    </div>
  </aside>
</template>
