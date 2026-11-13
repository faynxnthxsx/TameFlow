<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    modelValue?: string | null
    placeholder?: string
    disabled?: boolean
  }>(),
  { modelValue: '', placeholder: '', disabled: false }
)

const emit = defineEmits<{ 'update:modelValue': [string] }>()
const { t, locale } = useI18n()

const open = ref(false)
const dropUp = ref(false)
const root = ref<HTMLElement | null>(null)

onClickOutside(root, () => (open.value = false))

function toIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function fromIso(s?: string | null): Date | null {
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

const today = new Date()
const todayIso = toIso(today)

// Committed date object
const committed = computed(() => fromIso(props.modelValue))

// Formatted display label on closed trigger
const displayLabel = computed(() => {
  if (!committed.value) return ''
  return committed.value.toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })
})

// Current month being viewed in calendar
const currentMonth = ref(
  new Date(
    (committed.value ?? today).getFullYear(),
    (committed.value ?? today).getMonth(),
    1
  )
)

watch(open, (isOpen) => {
  if (!isOpen) return
  if (committed.value) {
    currentMonth.value = new Date(
      committed.value.getFullYear(),
      committed.value.getMonth(),
      1
    )
  } else {
    currentMonth.value = new Date(today.getFullYear(), today.getMonth(), 1)
  }

  nextTick(() => {
    const rect = root.value?.getBoundingClientRect()
    if (!rect) return
    const PANEL_HEIGHT = 360
    dropUp.value =
      window.innerHeight - rect.bottom < PANEL_HEIGHT && rect.top > PANEL_HEIGHT
  })
})

const monthLabel = computed(() =>
  currentMonth.value.toLocaleDateString(locale.value, {
    month: 'long',
    year: 'numeric'
  })
)

// Weekday headers: Sunday to Saturday
const weekdays = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2024, 0, 7 + i)
    return d.toLocaleDateString(locale.value, { weekday: 'narrow' })
  })
)

interface CalCell {
  date: Date
  iso: string
  isCurrentMonth: boolean
  isToday: boolean
  isSelected: boolean
}

// Complete 35 or 42 grid cells including trailing/leading days
const gridCells = computed<CalCell[]>(() => {
  const y = currentMonth.value.getFullYear()
  const m = currentMonth.value.getMonth()

  const firstDayOfMonth = new Date(y, m, 1)
  const startDayOfWeek = firstDayOfMonth.getDay() // 0 = Sunday

  const daysInCurrentMonth = new Date(y, m + 1, 0).getDate()
  const daysInPrevMonth = new Date(y, m, 0).getDate()

  const cells: CalCell[] = []

  // 1. Trailing days from previous month
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const d = new Date(y, m - 1, daysInPrevMonth - i)
    const iso = toIso(d)
    cells.push({
      date: d,
      iso,
      isCurrentMonth: false,
      isToday: iso === todayIso,
      isSelected: iso === props.modelValue
    })
  }

  // 2. Days in current month
  for (let d = 1; d <= daysInCurrentMonth; d++) {
    const date = new Date(y, m, d)
    const iso = toIso(date)
    cells.push({
      date,
      iso,
      isCurrentMonth: true,
      isToday: iso === todayIso,
      isSelected: iso === props.modelValue
    })
  }

  // 3. Leading days for next month to complete row of 7
  let nextDay = 1
  while (cells.length % 7 !== 0 || cells.length < 35) {
    const date = new Date(y, m + 1, nextDay++)
    const iso = toIso(date)
    cells.push({
      date,
      iso,
      isCurrentMonth: false,
      isToday: iso === todayIso,
      isSelected: iso === props.modelValue
    })
  }

  return cells
})

function prevMonth() {
  currentMonth.value = new Date(
    currentMonth.value.getFullYear(),
    currentMonth.value.getMonth() - 1,
    1
  )
}

function nextMonth() {
  currentMonth.value = new Date(
    currentMonth.value.getFullYear(),
    currentMonth.value.getMonth() + 1,
    1
  )
}

function jumpToday() {
  currentMonth.value = new Date(today.getFullYear(), today.getMonth(), 1)
}

// Quick presets
function selectPreset(type: 'today' | 'tomorrow' | 'nextWeek' | 'endOfMonth' | 'clear') {
  if (type === 'clear') {
    emit('update:modelValue', '')
    open.value = false
    return
  }

  const d = new Date()
  if (type === 'today') {
    // already today
  } else if (type === 'tomorrow') {
    d.setDate(d.getDate() + 1)
  } else if (type === 'nextWeek') {
    d.setDate(d.getDate() + 7)
  } else if (type === 'endOfMonth') {
    d.setMonth(d.getMonth() + 1, 0)
  }

  emit('update:modelValue', toIso(d))
  open.value = false
}

function selectCell(cell: CalCell) {
  emit('update:modelValue', cell.iso)
  open.value = false
}

function clear() {
  emit('update:modelValue', '')
  open.value = false
}
</script>

<template>
  <div ref="root" class="relative">
    <!-- Trigger Input Box -->
    <div
      class="flex h-10 w-full items-center justify-between border bg-surface px-3 text-xs text-text transition"
      :class="[
        open ? 'border-primary shadow-xs' : 'border-border hover:border-primary/60',
        disabled ? 'opacity-60 cursor-not-allowed bg-surface-alt' : 'cursor-pointer'
      ]"
      @click="!disabled && (open = !open)"
    >
      <div class="flex items-center gap-2 min-w-0">
        <AppIcon
          name="calendar"
          class="h-3.5 w-3.5 shrink-0"
          :class="displayLabel ? 'text-primary' : 'text-text-muted'"
        />
        <span
          class="truncate text-xs font-medium"
          :class="displayLabel ? 'text-text' : 'text-text-muted/60'"
        >
          {{ displayLabel || placeholder || 'เลือกวันที่...' }}
        </span>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <button
          v-if="displayLabel && !disabled"
          type="button"
          class="grid h-4 w-4 place-items-center text-text-muted hover:text-danger transition"
          :title="t('common.clear')"
          @click.stop="clear"
        >
          <AppIcon name="x" class="h-3 w-3" />
        </button>
        <AppIcon
          name="chevron-down"
          class="h-3 w-3 text-text-muted transition-transform"
          :class="{ 'rotate-180 text-primary': open }"
        />
      </div>
    </div>

    <!-- Dropdown Calendar Popover -->
    <Transition
      enter-active-class="transition duration-120 ease-out"
      enter-from-class="scale-95 opacity-0"
      enter-to-class="scale-100 opacity-100"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="scale-100 opacity-100"
      leave-to-class="scale-95 opacity-0"
    >
      <div
        v-if="open"
        class="absolute z-50 w-72 sm:w-80 border border-border bg-surface p-3.5 shadow-modal"
        :class="dropUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'"
      >
        <!-- Quick Presets Row -->
        <div class="flex flex-wrap items-center gap-1 border-b border-border pb-2.5">
          <button
            type="button"
            class="border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-muted hover:border-primary hover:bg-primary/10 hover:text-primary transition"
            @click="selectPreset('today')"
          >
            วันนี้
          </button>
          <button
            type="button"
            class="border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-muted hover:border-primary hover:bg-primary/10 hover:text-primary transition"
            @click="selectPreset('tomorrow')"
          >
            พรุ่งนี้
          </button>
          <button
            type="button"
            class="border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-muted hover:border-primary hover:bg-primary/10 hover:text-primary transition"
            @click="selectPreset('nextWeek')"
          >
            +1 สัปดาห์
          </button>
          <button
            type="button"
            class="border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-muted hover:border-primary hover:bg-primary/10 hover:text-primary transition"
            @click="selectPreset('endOfMonth')"
          >
            สิ้นเดือน
          </button>
          <button
            v-if="modelValue"
            type="button"
            class="ml-auto text-[10px] font-medium text-danger hover:underline"
            @click="selectPreset('clear')"
          >
            ล้าง
          </button>
        </div>

        <!-- Month Navigation Header -->
        <div class="mt-2.5 flex items-center justify-between px-1">
          <span class="text-xs font-bold text-text uppercase tracking-wider capitalize">
            {{ monthLabel }}
          </span>

          <div class="flex items-center gap-1">
            <button
              type="button"
              class="border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-text-muted hover:text-text transition"
              @click="jumpToday"
            >
              เดือนนี้
            </button>
            <button
              type="button"
              class="grid h-6 w-6 place-items-center border border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text transition"
              @click="prevMonth"
            >
              <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              class="grid h-6 w-6 place-items-center border border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text transition"
              @click="nextMonth"
            >
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <!-- Weekday Headers -->
        <div class="mt-2 grid grid-cols-7 border-y border-border/60 bg-surface-alt/40 py-1 text-center">
          <span
            v-for="(w, i) in weekdays"
            :key="i"
            class="text-[10px] font-bold uppercase tracking-wider text-text-muted"
          >
            {{ w }}
          </span>
        </div>

        <!-- Day Cells (Instant 1-Click Select) -->
        <div class="mt-1.5 grid grid-cols-7 gap-1">
          <button
            v-for="cell in gridCells"
            :key="cell.iso"
            type="button"
            class="relative grid h-8 place-items-center text-xs transition"
            :class="[
              cell.isSelected
                ? 'bg-primary font-bold text-primary-fg shadow-xs ring-1 ring-primary'
                : cell.isCurrentMonth
                  ? 'text-text hover:bg-primary/10 hover:text-primary font-medium'
                  : 'text-text-muted/40 hover:bg-surface-alt font-normal',
              cell.isToday && !cell.isSelected
                ? 'border border-primary font-bold text-primary bg-primary/5'
                : ''
            ]"
            @click="selectCell(cell)"
          >
            <span>{{ cell.date.getDate() }}</span>
            <span
              v-if="cell.isToday && !cell.isSelected"
              class="absolute bottom-0.5 h-1 w-1 bg-primary"
            />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>
