<script setup lang="ts">
const { t } = useI18n()

// กำหนด state เปิดปิด sidebar โดยค่าเริ่มต้นให้ปิดไว้
const sidebarOpen = useState('tf-sidebar-open', () => false)
</script>

<template>
  <header
    class="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-border bg-navbar-bg px-4 sm:px-6"
  >
    <div class="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
      <button
        type="button"
        class="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-text-muted hover:bg-surface-alt hover:text-text lg:hidden"
        :aria-label="t('nav.dashboard')"
        @click="sidebarOpen = !sidebarOpen"
      >
        <AppIcon name="menu" class="h-5 w-5" />
      </button>
      <LayoutGlobalSearch />
    </div>

    <div class="flex items-center justify-end gap-2 sm:gap-3">
      <LayoutLanguageSwitcher />
      <LayoutThemeSwitcher />
      <LayoutNotificationsBell />
    </div>
  </header>
</template>
