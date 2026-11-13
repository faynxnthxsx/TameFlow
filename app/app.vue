<script setup lang="ts">
// ป๊อปอัปสำหรับรายละเอียดงาน
const taskModal = useTaskModal()


//กันไม่ให้หน้ากระพริบเมื่อโหลดธีม

useHead({
  script: [
    {
      children: `(function() {
        try {
          var theme = localStorage.getItem('tf_theme');
          var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
          if (theme === 'dark-mode' || (!theme && prefersDark)) {
            document.documentElement.dataset.theme = 'dark-mode';
          } else {
            document.documentElement.dataset.theme = 'corporate-blue';
          }
        } catch(e) {}
      })()`
    }
  ]
})
</script>

<template>
  <div>
    <NuxtLoadingIndicator color="var(--tf-color-primary)" :height="3" />
    <NuxtRouteAnnouncer />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>

    <AppToast />

    <!-- Centered 2-Column Task Detail Modal (Trello / Linear Style) -->
    <Teleport to="body">
      <div
        v-if="taskModal.selectedTaskId.value"
        class="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6"
      >
        <div
          class="absolute inset-0 bg-black/60 backdrop-blur-xs"
          @click="taskModal.close()"
        />
        <div
          class="relative z-10 flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden border border-border bg-surface shadow-modal"
        >
          <TaskDetail
            :task-id="taskModal.selectedTaskId.value"
            @close="taskModal.close()"
          />
        </div>
      </div>
    </Teleport>
  </div>
</template>
