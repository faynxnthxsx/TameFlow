<script setup lang="ts">
const route = useRoute()
const router = useRouter()

const taskId = route.params.id as string

function handleClose() {
  if (router.options.history.state.back) {
    router.back()
  } else {
    navigateTo('/')
  }
}
</script>

<template>
  <div class="mx-auto max-w-4xl border border-border bg-surface shadow-card">
    <TaskDetail :task-id="taskId" @close="handleClose" />
  </div>
</template>
