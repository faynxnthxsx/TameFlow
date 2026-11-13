<script setup lang="ts">
import { SUPPORTED_LOCALES } from '~/composables/useLocalePreference'

const { t, locale } = useI18n()
const { theme, THEMES, setTheme } = useTheme()
const { locale: appLocale, setPreferredLocale } = useLocalePreference()
const { profile, loadProfile } = useProfileState()
const supabase = useSupabaseClient()
const wsStore = useWorkspacesStore()

onMounted(() => {
  if (!profile.value.email) loadProfile()
})

const { data, pending, refresh } = await useAsyncData('settings-data', async () => {
  const { data: auth } = await supabase.auth.getUser()
  const uid = auth.user?.id ?? null
  const email = auth.user?.email ?? null
  let joined = auth.user?.created_at ?? null

  if (!wsStore.loaded) await wsStore.fetchWorkspaces()

  // Unique people across all my teams
  const wsIds = wsStore.workspaces.map((w) => w.id)
  let uniqueMembers = 0
  if (wsIds.length) {
    const { data: mrows } = await supabase
      .from('workspace_members')
      .select('user_id')
      .in('workspace_id', wsIds)
    uniqueMembers = new Set((mrows ?? []).map((r) => r.user_id)).size
  }

  let lineUserId = null

  if (uid) {
    // Get earliest membership date as "joined"
    const { data: mems } = await supabase
      .from('workspace_members')
      .select('created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: true })
      .limit(1)
    if (mems?.[0]) joined = mems[0].created_at

    // Fetch LINE user ID
    const { data: prof } = await supabase
      .from('user_profiles')
      .select('line_user_id')
      .eq('id', uid)
      .single()
    if (prof) lineUserId = prof.line_user_id
  }

  return { email, joined, uniqueMembers, lineUserId }
}, { lazy: true })

const teamTotals = computed(() => ({
  teams: wsStore.workspaces.length,
  members: data.value?.uniqueMembers ?? 0,
  projects: wsStore.workspaces.reduce((n, w) => n + w.projectCount, 0)
}))

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'U'
}
function formatDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
}

// --- change password ---
const showPw = ref(false)
const pw = ref('')
const pw2 = ref('')
const pwErr = ref('')
const pwOk = ref(false)
const savingPw = ref(false)
const pwShort = computed(() => pw.value.length > 0 && pw.value.length < 8)
const pwMismatch = computed(() => pw2.value.length > 0 && pw.value !== pw2.value)
const pwValid = computed(() => pw.value.length >= 8 && pw.value === pw2.value)

function openPw() {
  showPw.value = true
  pw.value = ''
  pw2.value = ''
  pwErr.value = ''
  pwOk.value = false
}
async function savePassword() {
  pwErr.value = ''
  if (pw.value.length < 8) { pwErr.value = t('settings.pwTooShort'); return }
  if (pw.value !== pw2.value) { pwErr.value = t('validation.passwordMismatch'); return }
  savingPw.value = true
  const { error } = await supabase.auth.updateUser({ password: pw.value })
  savingPw.value = false
  if (error) { pwErr.value = t('error.generic'); return }
  pwOk.value = true
  setTimeout(() => (showPw.value = false), 1200)
}

// --- change email ---
const showEmail = ref(false)
const newEmail = ref('')
const emailErr = ref('')
const emailOk = ref(false)
const savingEmail = ref(false)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function openEmail() {
  showEmail.value = true
  newEmail.value = ''
  emailErr.value = ''
  emailOk.value = false
}
async function saveEmail() {
  emailErr.value = ''
  const next = newEmail.value.trim()
  if (!EMAIL_RE.test(next)) { emailErr.value = t('settings.emailInvalid'); return }
  if (next.toLowerCase() === (data.value?.email ?? '').toLowerCase()) { emailErr.value = t('settings.emailSame'); return }
  savingEmail.value = true
  const { error } = await supabase.auth.updateUser({ email: next })
  savingEmail.value = false
  if (error) { emailErr.value = t('error.generic'); return }
  emailOk.value = true
}

const signingOut = ref(false)
async function signOut() {
  signingOut.value = true
  await supabase.auth.signOut()
  await navigateTo('/login')
}

async function disconnectLine() {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return
  await supabase.from('user_profiles').update({ line_user_id: null }).eq('id', auth.user.id)
  if (data.value) data.value.lineUserId = null
}
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header -->
    <div class="border-b border-border pb-4">
      <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('nav.settings') }}</h1>
      <p class="mt-1 text-xs text-text-muted leading-relaxed">{{ t('settings.subtitle') }}</p>
    </div>

    <!-- Main Content Layout -->
    <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
      <!-- Left Column: Preferences, Integrations, Account (2 cols) -->
      <div class="space-y-6 lg:col-span-2">
        <!-- Appearance & Language Card -->
        <section class="border border-border bg-surface p-5 shadow-card">
          <div class="flex items-center gap-2 border-b border-border pb-3">
            <span class="grid h-7 w-7 place-items-center bg-primary/10 text-primary">
              <AppIcon name="settings" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-sm font-bold text-text">{{ t('theme.label') }} & {{ t('language.label') }}</h2>
              <p class="text-[11px] text-text-muted">{{ t('settings.appearanceDesc') }}</p>
            </div>
          </div>

          <div class="mt-4 space-y-4">
            <!-- Theme Selector -->
            <div>
              <label class="mb-2 block text-xs font-semibold uppercase tracking-wider text-text-muted">
                {{ t('theme.label') }}
              </label>
              <div class="grid grid-cols-3 gap-2.5">
                <button
                  v-for="opt in THEMES"
                  :key="opt.id"
                  type="button"
                  class="flex items-center gap-2.5 border p-2.5 text-xs font-semibold uppercase tracking-wider transition text-left"
                  :class="theme === opt.id ? 'border-primary bg-primary/10 text-primary shadow-xs' : 'border-border bg-surface text-text-muted hover:border-text-muted hover:text-text'"
                  @click="setTheme(opt.id)"
                >
                  <span
                    class="h-3.5 w-3.5 shrink-0 border border-border"
                    :class="opt.isDark ? 'bg-zinc-900' : 'bg-white'"
                  />
                  <span class="truncate flex-1">{{ t(opt.labelKey) }}</span>
                  <AppIcon v-if="theme === opt.id" name="check" class="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            </div>

            <!-- Language Selector -->
            <div class="border-t border-border/60 pt-4">
              <label class="mb-2 block text-xs font-semibold uppercase tracking-wider text-text-muted">
                {{ t('language.label') }}
              </label>
              <div class="grid grid-cols-3 gap-2.5">
                <button
                  v-for="lc in SUPPORTED_LOCALES"
                  :key="lc"
                  type="button"
                  class="flex items-center gap-2.5 border p-2.5 text-xs font-semibold uppercase tracking-wider transition text-left"
                  :class="appLocale === lc ? 'border-primary bg-primary/10 text-primary shadow-xs' : 'border-border bg-surface text-text-muted hover:border-text-muted hover:text-text'"
                  @click="setPreferredLocale(lc)"
                >
                  <AppFlag :code="lc" class="h-3.5 w-5 shrink-0 object-cover" />
                  <span class="truncate flex-1">{{ t(`language.${lc}`) }}</span>
                  <AppIcon v-if="appLocale === lc" name="check" class="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- LINE Notification Integration -->
        <section class="border border-border bg-surface p-5 shadow-card">
          <div class="flex items-center justify-between border-b border-border pb-3">
            <div class="flex items-center gap-2">
              <span class="grid h-7 w-7 place-items-center bg-[#00B900]/10 text-[#00B900]">
                <AppIcon name="bell" class="h-4 w-4" />
              </span>
              <div>
                <h2 class="text-sm font-bold text-text">การแจ้งเตือน LINE</h2>
                <p class="text-[11px] text-text-muted">รับการแจ้งเตือนงานใหม่และการมอบหมายผ่าน LINE</p>
              </div>
            </div>
            <span
              v-if="data?.lineUserId"
              class="border border-[#00B900]/30 bg-[#00B900]/10 px-2 py-0.5 text-[10px] font-bold text-[#00B900]"
            >
              เชื่อมต่อแล้ว
            </span>
          </div>

          <div class="mt-4">
            <div v-if="pending" class="flex h-16 items-center justify-center border border-dashed border-border bg-surface-alt/40 text-xs text-text-muted">
              กำลังตรวจสอบสถานะการเชื่อมต่อ...
            </div>

            <div
              v-else-if="data?.lineUserId"
              class="flex flex-wrap items-center justify-between gap-3 border border-[#00B900]/30 bg-[#00B900]/5 p-3.5"
            >
              <div class="flex items-center gap-3 min-w-0">
                <span class="grid h-9 w-9 shrink-0 place-items-center bg-[#00B900] text-white">
                  <AppIcon name="check" class="h-5 w-5" />
                </span>
                <div class="min-w-0">
                  <p class="text-xs font-bold text-text">ผูกบัญชี LINE เรียบร้อยแล้ว</p>
                  <p class="truncate text-[11px] text-text-muted">คุณจะได้รับการแจ้งเตือนงานทันทีเมื่อมีคนมอบหมายงานให้คุณ</p>
                </div>
              </div>
              <button
                type="button"
                class="border border-border bg-surface px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted hover:border-danger hover:bg-danger/10 hover:text-danger transition"
                @click="disconnectLine"
              >
                ยกเลิกการเชื่อมต่อ
              </button>
            </div>

            <div
              v-else
              class="flex flex-col items-start justify-between gap-3 border border-border bg-surface-alt/40 p-3.5 sm:flex-row sm:items-center"
            >
              <div>
                <p class="text-xs font-bold text-text">ยังไม่ได้เชื่อมต่อบัญชี LINE</p>
                <p class="mt-0.5 text-[11px] text-text-muted leading-relaxed">
                  เชื่อมต่อเพื่อรับการแจ้งเตือนงานใหม่ กำหนดส่ง และการอัปเดตงานในทีม
                </p>
              </div>
              <a
                href="/api/line/login"
                class="inline-flex shrink-0 items-center gap-1.5 bg-[#00B900] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white shadow-xs transition hover:bg-[#009900]"
              >
                <AppIcon name="chat" class="h-3.5 w-3.5" />
                <span>เชื่อมต่อ LINE</span>
              </a>
            </div>
          </div>
        </section>

        <!-- Account Security & Sign Out -->
        <section class="border border-border bg-surface p-5 shadow-card">
          <div class="flex items-center gap-2 border-b border-border pb-3">
            <span class="grid h-7 w-7 place-items-center bg-info/10 text-info">
              <AppIcon name="user" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-sm font-bold text-text">{{ t('settings.account') }}</h2>
              <p class="text-[11px] text-text-muted">{{ t('settings.accountDesc') }}</p>
            </div>
          </div>

          <div class="mt-3 divide-y divide-border/60">
            <!-- Email row -->
            <div class="flex items-center justify-between py-3">
              <div class="flex items-center gap-3">
                <span class="grid h-8 w-8 place-items-center bg-surface-alt text-text-muted">
                  <AppIcon name="mail" class="h-4 w-4" />
                </span>
                <div>
                  <p class="text-xs font-semibold text-text">{{ t('settings.changeEmail') }}</p>
                  <p class="text-[11px] text-text-muted">{{ data?.email || '—' }}</p>
                </div>
              </div>
              <button
                type="button"
                class="border border-border bg-surface px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted hover:border-primary hover:text-primary hover:bg-surface-alt transition"
                @click="openEmail"
              >
                {{ t('common.edit') }}
              </button>
            </div>

            <!-- Password row -->
            <div class="flex items-center justify-between py-3">
              <div class="flex items-center gap-3">
                <span class="grid h-8 w-8 place-items-center bg-surface-alt text-text-muted">
                  <AppIcon name="link" class="h-4 w-4" />
                </span>
                <div>
                  <p class="text-xs font-semibold text-text">{{ t('settings.changePassword') }}</p>
                  <p class="text-[11px] text-text-muted">{{ t('settings.changePasswordDesc') }}</p>
                </div>
              </div>
              <button
                type="button"
                class="border border-border bg-surface px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted hover:border-primary hover:text-primary hover:bg-surface-alt transition"
                @click="openPw"
              >
                {{ t('common.edit') }}
              </button>
            </div>

            <!-- Sign out row -->
            <div class="flex items-center justify-between py-3">
              <div class="flex items-center gap-3">
                <span class="grid h-8 w-8 place-items-center bg-danger/10 text-danger">
                  <AppIcon name="logout" class="h-4 w-4" />
                </span>
                <div>
                  <p class="text-xs font-semibold text-danger">{{ t('settings.signOut') }}</p>
                  <p class="text-[11px] text-text-muted">{{ t('settings.signOutDesc') }}</p>
                </div>
              </div>
              <button
                type="button"
                :disabled="signingOut"
                class="border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-danger hover:bg-danger hover:text-white transition disabled:opacity-50"
                @click="signOut"
              >
                {{ t('settings.signOut') }}
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- Right Column: Profile Summary & Workspace Stats (1 col) -->
      <div class="space-y-6 lg:col-span-1">
        <!-- User Profile Card -->
        <section class="border border-border bg-surface p-5 shadow-card">
          <div class="flex items-start justify-between border-b border-border pb-4">
            <div class="flex items-center gap-3">
              <img
                v-if="profile.avatar"
                :src="profile.avatar"
                alt=""
                class="h-12 w-12 border border-border object-cover"
              />
              <span
                v-else
                class="grid h-12 w-12 place-items-center bg-primary text-base font-bold text-primary-fg shadow-xs"
              >
                {{ initials(profile.name) }}
              </span>
              <div class="min-w-0">
                <h3 class="truncate text-sm font-bold text-text">{{ profile.name || 'ผู้ใช้งาน' }}</h3>
                <p class="truncate text-xs text-text-muted">{{ profile.email || data?.email }}</p>
              </div>
            </div>
          </div>

          <div class="mt-4 space-y-3 text-xs">
            <div class="flex items-center justify-between">
              <span class="text-text-muted">{{ t('settings.joinedOn') }}</span>
              <span class="font-medium text-text">{{ formatDate(data?.joined ?? null) }}</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-text-muted">{{ t('settings.version') }}</span>
              <span class="border border-border bg-surface-alt px-1.5 py-0.2 text-[10px] font-bold text-text">v1.0</span>
            </div>
          </div>

          <NuxtLink
            to="/profile"
            class="mt-4 flex w-full items-center justify-center gap-1.5 border border-border bg-surface-alt/60 py-2 text-xs font-semibold uppercase tracking-wider text-text transition hover:bg-surface-alt hover:text-primary"
          >
            <AppIcon name="user" class="h-3.5 w-3.5" />
            <span>{{ t('settings.editProfile') }}</span>
          </NuxtLink>
        </section>

        <!-- Workspace Summary Strip -->
        <section class="border border-border bg-surface p-5 shadow-card">
          <div class="flex items-center gap-2 border-b border-border pb-3">
            <span class="grid h-7 w-7 place-items-center bg-surface-alt text-text-muted">
              <AppIcon name="workspace" class="h-4 w-4" />
            </span>
            <h2 class="text-sm font-bold text-text">{{ t('settings.teamInfo') }}</h2>
          </div>

          <div class="mt-4 grid grid-cols-3 gap-2 text-center">
            <div class="border border-border bg-surface-alt/30 p-2.5">
              <p class="text-lg font-bold text-text">{{ teamTotals.teams }}</p>
              <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{{ t('settings.teamsTotal') }}</p>
            </div>
            <div class="border border-border bg-surface-alt/30 p-2.5">
              <p class="text-lg font-bold text-text">{{ teamTotals.members }}</p>
              <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{{ t('settings.membersTotal') }}</p>
            </div>
            <div class="border border-border bg-surface-alt/30 p-2.5">
              <p class="text-lg font-bold text-text">{{ teamTotals.projects }}</p>
              <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{{ t('settings.projectsTotal') }}</p>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- Change Email Modal -->
    <AppModal :show="showEmail" max-width="max-w-md" @close="showEmail = false">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg shadow-xs">
              <AppIcon name="mail" class="h-4 w-4" />
            </span>
            <h2 class="text-base font-bold text-text">{{ t('settings.changeEmail') }}</h2>
          </div>
          <button type="button" class="p-1 text-text-muted hover:text-text" @click="showEmail = false">
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <template v-if="emailOk">
          <div class="mt-4 border border-success/30 bg-success/10 p-3 text-xs text-success flex items-start gap-2">
            <AppIcon name="check" class="mt-0.5 h-4 w-4 shrink-0" />
            <span>{{ t('settings.emailChangeSent') }}</span>
          </div>
          <button
            type="button"
            class="mt-4 w-full bg-primary py-2 text-xs font-semibold uppercase tracking-wider text-primary-fg shadow-xs transition hover:bg-primary-hover"
            @click="showEmail = false"
          >
            {{ t('common.close') }}
          </button>
        </template>

        <form v-else class="mt-4 space-y-3.5" @submit.prevent="saveEmail">
          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text-muted">
              {{ t('settings.currentEmail') }}
            </label>
            <p class="border border-border bg-surface-alt px-3 py-2 text-xs font-medium text-text">
              {{ data?.email || '—' }}
            </p>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
              {{ t('settings.newEmail') }} <span class="text-danger">*</span>
            </label>
            <input
              v-model="newEmail"
              type="email"
              autocomplete="email"
              :placeholder="t('settings.newEmail')"
              class="h-9 w-full border border-border bg-surface px-3 text-xs text-text placeholder:text-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <p v-if="emailErr" class="border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
            {{ emailErr }}
          </p>

          <div class="flex items-center justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-wider text-text-muted hover:bg-surface-alt hover:text-text"
              @click="showEmail = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="savingEmail || !newEmail.trim()"
              class="bg-primary px-4 py-2 text-xs font-semibold uppercase tracking-wider text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              {{ savingEmail ? t('common.loading') : t('settings.updateEmail') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>

    <!-- Change Password Modal -->
    <AppModal :show="showPw" max-width="max-w-md" @close="showPw = false">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg shadow-xs">
              <AppIcon name="link" class="h-4 w-4" />
            </span>
            <h2 class="text-base font-bold text-text">{{ t('settings.changePassword') }}</h2>
          </div>
          <button type="button" class="p-1 text-text-muted hover:text-text" @click="showPw = false">
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <template v-if="pwOk">
          <div class="mt-4 border border-success/30 bg-success/10 p-3 text-xs text-success flex items-center gap-2">
            <AppIcon name="check" class="h-4 w-4" />
            <span>{{ t('settings.passwordChanged') }}</span>
          </div>
        </template>

        <form v-else class="mt-4 space-y-3.5" @submit.prevent="savePassword">
          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
              {{ t('settings.newPassword') }} <span class="text-danger">*</span>
            </label>
            <input
              v-model="pw"
              type="password"
              autocomplete="new-password"
              :placeholder="t('settings.newPassword')"
              class="h-9 w-full border bg-surface px-3 text-xs text-text placeholder:text-text-muted/60 focus:outline-hidden"
              :class="pwShort ? 'border-danger focus:border-danger' : 'border-border focus:border-primary'"
            />
            <p v-if="pwShort" class="mt-1 text-[11px] text-danger">{{ t('settings.pwTooShort') }}</p>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
              {{ t('settings.confirmNewPassword') }} <span class="text-danger">*</span>
            </label>
            <input
              v-model="pw2"
              type="password"
              autocomplete="new-password"
              :placeholder="t('settings.confirmNewPassword')"
              class="h-9 w-full border bg-surface px-3 text-xs text-text placeholder:text-text-muted/60 focus:outline-hidden"
              :class="pwMismatch ? 'border-danger focus:border-danger' : 'border-border focus:border-primary'"
            />
            <p v-if="pwMismatch" class="mt-1 text-[11px] text-danger">{{ t('validation.passwordMismatch') }}</p>
          </div>

          <p v-if="pwErr" class="border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
            {{ pwErr }}
          </p>

          <div class="flex items-center justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-wider text-text-muted hover:bg-surface-alt hover:text-text"
              @click="showPw = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="savingPw || !pwValid"
              class="bg-primary px-4 py-2 text-xs font-semibold uppercase tracking-wider text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              {{ savingPw ? t('common.loading') : t('settings.updatePassword') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>
  </div>
</template>
