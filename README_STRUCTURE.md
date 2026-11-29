# คู่มือเจาะลึกสถาปัตยกรรมและการทำ Reverse Engineering โปรเจกต์ TeamFlow

> เอกสารฉบับนี้อ้างอิงจากซอร์สโค้ดจริงทั้งหมดของ **TeamFlow** ใน `C:\TeamFlow` โดยไม่แก้ไข `README.md` เดิม ชื่อไฟล์ พาธ ชื่อสัญลักษณ์ (Symbol), ชื่อตาราง, และ SQL/TS Identifiers ทั้งหมดคงรูปภาษาอังกฤษตรงตามโค้ดจริงเพื่อใช้อ้างอิงและทำ Reverse Engineering ได้ทันที

---

## สารบัญ

1. [Executive Summary, Tech Stack, Environment Variables & Commands](#1-executive-summary-tech-stack-environment-variables--commands)
2. [โครงสร้างโฟลเดอร์และไฟล์ทั้งหมด (Full Directory Tree)](#2-โครงสร้างโฟลเดอร์และไฟล์ทั้งหมด-full-directory-tree)
3. [วงจรการบูตแอป, SSR vs Client-Only Plugins, Auth Guard และลำดับความสำคัญของ Preferences](#3-วงจรการบูตแอป-ssr-vs-client-only-plugins-auth-guard-และลำดับความสำคัญของ-preferences)
4. [อ้างอิงหน้าเว็บและ Routes ทั้งหมด 20 หน้า (Complete Pages & Routes Deep Reference)](#4-อ้างอิงหน้าเว็บและ-routes-ทั้งหมด-20-หน้า-complete-pages--routes-deep-reference)
5. [อ้างอิง Components ทั้งหมด 15 ตัว (Complete Components Reference)](#5-อ้างอิง-components-ทั้งหมด-15-ตัว-complete-components-reference)
6. [สถาปัตยกรรม State: Composables vs Pinia Stores vs Pure Utils](#6-สถาปัตยกรรม-state-composables-vs-pinia-stores-vs-pure-utils)
7. [โครงสร้างฐานข้อมูล (Database Schema), RLS Matrix, RPCs, Triggers, Storage, Realtime และ Migration Timeline](#7-โครงสร้างฐานข้อมูล-database-schema-rls-matrix-rpcs-triggers-storage-realtime-และ-migration-timeline)
8. [เจาะลึก Server API และ Integrations (Keep-Alive Cron, LINE OAuth/Push/Webhook, Written Reports Storage)](#8-เจาะลึก-server-api-และ-integrations-keep-alive-cron-line-oauthpushwebhook-written-reports-storage)
9. [ระบบ Theming (`--tf-*` Token Contract), i18n (`en`/`th`/`ja`), Security (`nuxt-security`), Cross-file Invariants และ Unit Tests](#9-ระบบ-theming---tf--token-contract-i18n-enthja-security-nuxt-security-cross-file-invariants-และ-unit-tests)
10. [ข้อควรระวังเชิงสถาปัตยกรรมและความคลาดเคลื่อนที่พบในโค้ดจริง (Architectural Gotchas & Discrepancies)](#10-ข้อควรระวังเชิงสถาปัตยกรรมและความคลาดเคลื่อนที่พบในโค้ดจริง-architectural-gotchas--discrepancies)
11. [ขั้นตอนการไล่อ่านโค้ดแบบ Step-by-Step (Reverse Engineering Walkthrough)](#11-ขั้นตอนการไล่อ่านโค้ดแบบ-step-by-step-reverse-engineering-walkthrough)

---

## 1. Executive Summary, Tech Stack, Environment Variables & Commands

### 1.1 ภาพรวมสถาปัตยกรรม (Executive Summary)

**TeamFlow** เป็นเว็บแอปพลิเคชันบริหารจัดการงานของทีมแบบ Multi-Workspace พัฒนาบน **Nuxt 4** (`app/` directory convention) ใช้ **Supabase** เป็นแกนหลักทั้ง Authentication (Email/Password + OAuth Google/GitHub), PostgreSQL Database ที่คุมสิทธิ์ทั้งหมดด้วย Row Level Security (RLS) และ `SECURITY DEFINER` RPCs, Supabase Realtime สำหรับแชตทีมและการแจ้งเตือนในแอป, และ Supabase Storage สำหรับรูปโปรไฟล์/แชตและไฟล์รายงาน นอกจากฝั่ง Client แล้ว โปรเจกต์ยังมี **Nitro Server API** ใน `server/api/` สำหรับ Vercel Cron Keep-Alive, การเชื่อมต่อบัญชีและส่งแจ้งเตือนผ่าน LINE Login / LINE Messaging API Bot และ REST API จัดเก็บ Written Reports

### 1.2 Tech Stack

| หมวดหมู่ | แพ็กเกจ / เทคโนโลยี | เวอร์ชัน (`package.json`) | บทบาทและรายละเอียดในระบบ |
|---|---|---|---|
| Core Framework | `nuxt`, `vue`, `vue-router` | `^4.4.8`, `^3.5.38`, `^5.1.0` | Universal Rendering (SSR เปิดตามค่าเริ่มต้น), ใช้โฟลเดอร์ `app/`, ปิด `pageTransition` และ `layoutTransition` |
| State Management | `pinia`, `@pinia/nuxt`, Nuxt `useState` | `^3.0.4`, `^0.11.3` | Pinia setup stores (`useWorkspacesStore`, `useChatStore`) สำหรับข้อมูล Supabase + `useState` สำหรับ UI state ระดับแอป |
| Backend / Auth / DB | `@nuxtjs/supabase`, `supabase` (CLI devDep) | `^2.0.9`, `^2.109.0` | ปิด redirect ของโมดูล (`exclude: ['/**']`) เพื่อใช้ `auth.global.ts` แทน; client typing อ้างอิง `app/types/database.types.ts` |
| Styling & Utilities | `@nuxtjs/tailwindcss`, `@vueuse/core`, `@vueuse/nuxt` | `^6.14.0`, `^14.3.0`, `^14.3.0` | Map CSS custom properties `--tf-*` ใน `tailwind.config.ts` ผ่าน helper `withAlpha()`; ใช้ `onClickOutside`, `useEventListener` |
| Internationalization | `@nuxtjs/i18n` | `^10.4.0` | โหลดไฟล์ `i18n/locales/{en,th,ja}.json`, `strategy: 'no_prefix'`, `defaultLocale: 'en'` |
| Security | `nuxt-security` | `^2.6.0` | Rate limiter (`100` req / `60000` ms) และ CSP `img-src` อนุญาต `'self'`, `data:`, Supabase storage, Google avatars |
| Unit Testing | `vitest`, `@nuxt/test-utils`, `@vue/test-utils`, `happy-dom` | `^4.1.9`, `^4.0.3`, `^2.4.11`, `^20.10.6` | ใช้ `vitest.config.ts` แยกต่างหาก (`happy-dom`, `globals: true`, alias `~`/`@` → `./app`) โดยไม่ boot Nuxt |
| Deployment & Cron | Vercel (`vercel.json`) | — | Cron `0 6 * * *` ยิง `GET /api/keep-alive` ทุกวัน 06:00 UTC กัน Supabase Free Tier หยุดทำงาน |

### 1.3 Environment Variables

| ตัวแปร | ระดับการเข้าถึง | ระบุใน `.env.example` | ไฟล์ที่เรียกใช้งาน | หน้าที่ |
|---|---|---|---|---|
| `NUXT_PUBLIC_SUPABASE_URL` | Public + Server | ใช่ | `@nuxtjs/supabase`, `server/utils/reportsStorage.ts` | URL ของโปรเจกต์ Supabase (ฝั่ง `reportsStorage.ts` fallback ไป `SUPABASE_URL` และ `runtimeConfig.public.supabase.url`) |
| `NUXT_PUBLIC_SUPABASE_KEY` | Public + Server | ใช่ | `@nuxtjs/supabase`, `server/utils/reportsStorage.ts` | Supabase Anon Key (ฝั่ง `reportsStorage.ts` fallback ไป `SUPABASE_KEY` และ `runtimeConfig.public.supabase.key`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | ใช่ | `@nuxtjs/supabase` (`serverSupabaseServiceRole`), `server/utils/reportsStorage.ts` | Key สำหรับ bypass RLS ใน `line/notify.post.ts`, `line/webhook.post.ts` และเขียน bucket `reports` |
| `LINE_LOGIN_CHANNEL_ID` | Server-only (`runtimeConfig.lineLoginChannelId`) | **ไม่** | `nuxt.config.ts`, `server/api/line/login.get.ts`, `server/api/line/callback.get.ts` | Channel ID ของ LINE Login OAuth v2.1 |
| `LINE_LOGIN_CHANNEL_SECRET` | Server-only (`runtimeConfig.lineLoginChannelSecret`) | **ไม่** | `nuxt.config.ts`, `server/api/line/callback.get.ts` | Channel Secret สำหรับแลก `code` เป็น `id_token` |
| `LINE_BOT_CHANNEL_ACCESS_TOKEN` | Server-only (`runtimeConfig.lineBotChannelAccessToken`) | **ไม่** | `nuxt.config.ts`, `server/api/line/notify.post.ts`, `server/api/line/webhook.post.ts` | Channel Access Token ของ LINE Messaging API Bot |
| `LINE_CHANNEL_ACCESS_TOKEN` | Server-only (Fallback env) | **ไม่** | `server/api/line/notify.post.ts`, `server/api/line/webhook.post.ts` | Fallback ผ่าน `process.env.LINE_CHANNEL_ACCESS_TOKEN` หาก `runtimeConfig.lineBotChannelAccessToken` ว่าง |

### 1.4 Commands (`package.json` & `pnpm`)

- Package manager: `pnpm` (`onlyBuiltDependencies: ["esbuild", "@parcel/watcher"]`)
- `pnpm dev` — รัน `nuxt dev` เปิด dev server ที่ `http://localhost:3000` (ตั้ง `vite.server.allowedHosts: true` รองรับ tunnel เช่น ngrok สำหรับทดสอบ LINE Webhook)
- `pnpm build` — รัน `nuxt build` สร้าง production bundle
- `pnpm generate` — รัน `nuxt generate`
- `pnpm preview` — รัน `nuxt preview` พรีวิว production build
- `pnpm postinstall` — รัน `nuxt prepare` สร้าง `.nuxt/tsconfig.*.json` และ auto-imports types
- `pnpm test` — รัน `vitest run` ทดสอบ unit tests ทั้งหมดใน `tests/unit/*.spec.ts`
- `pnpm vitest run tests/unit/dates.spec.ts` — รัน unit test เฉพาะไฟล์
- `pnpm supabase ...` — เรียกใช้งาน Supabase CLI (devDependency)

---

## 2. โครงสร้างโฟลเดอร์และไฟล์ทั้งหมด (Full Directory Tree)

รายการไฟล์ด้านล่างครอบคลุมไฟล์จริงทั้งหมดใน Repository ณ ปัจจุบัน (ไม่รวมโฟลเดอร์ที่ถูก ignore เช่น `node_modules/`, `.nuxt/`, `.output/`):

```text
TeamFlow/
├── .claude/
│   └── settings.local.json                   # การตั้งค่าเฉพาะเครื่องของ Claude Code
├── .env.example                              # แม่แบบตัวแปรแวดล้อม (ระบุเฉพาะคีย์ Supabase 3 ตัว)
├── .gitignore                                # กฎ ignore ของ Git
├── CLAUDE.md                                 # คู่มือสถาปัตยกรรมและ invariants (มีบางส่วนล้าสมัย ดูหัวข้อ 10)
├── README.md                                 # เอกสารเริ่มต้นของโปรเจกต์
├── README_STRUCTURE.md                       # เอกสาร Reverse Engineering ฉบับสมบูรณ์ (ไฟล์นี้)
├── nuxt.config.ts                            # Config หลักของ Nuxt 4, modules, i18n, nuxt-security, supabase, runtimeConfig
├── package.json                              # Dependencies, devDependencies และ npm scripts
├── pnpm-lock.yaml                            # Lockfile ของ pnpm
├── pnpm-workspace.yaml                       # Config workspace ของ pnpm
├── tailwind.config.ts                        # Map CSS variables --tf-* เข้ากับ Tailwind colors & shadows
├── tsconfig.json                             # TypeScript project references ไปยัง ./.nuxt/tsconfig.*.json
├── vercel.json                               # ตั้ง Vercel Cron Job ยิง GET /api/keep-alive ทุกวัน (0 6 * * *)
├── vitest.config.ts                          # Config Vitest (happy-dom, globals, alias ~/@ -> ./app)
│
├── public/
│   ├── favicon.ico                           # ไอคอนเว็บไซต์
│   └── robots.txt                            # กฎสำหรับ search engine crawlers
│
├── i18n/
│   └── locales/
│       ├── en.json                           # คำแปลภาษาอังกฤษ (495 leaf keys, 26 top-level namespaces)
│       ├── ja.json                           # คำแปลภาษาญี่ปุ่น (495 leaf keys, 26 top-level namespaces)
│       └── th.json                           # คำแปลภาษาไทย (494 leaf keys, 26 top-level namespaces, ไม่มี language.es)
│
├── app/
│   ├── app.vue                               # Root component: FOUC head script, Layout/Page, AppToast, Global TaskDetail Modal
│   ├── assets/
│   │   └── css/
│   │       ├── main.css                      # Entry CSS: import themes + Tailwind directives + base resets + scrollbars
│   │       └── themes/
│   │           ├── _variables.css            # :root fallback tokens (--tf-*) ทั้ง 35 ตัว
│   │           ├── corporate-blue.css        # ชุดสีโหมดสว่าง [data-theme="corporate-blue"]
│   │           └── dark-mode.css             # ชุดสีโหมดมืด [data-theme="dark-mode"]
│   ├── components/
│   │   ├── layout/
│   │   │   ├── AppNavbar.vue                 # แถบหัวบน (ปุ่ม drawer มือถือ, Language/Theme switchers, NotificationsBell)
│   │   │   ├── AppSidebar.vue                # แถบนำทางซ้าย 10 เมนู + การ์ดโปรไฟล์ด้านล่าง
│   │   │   ├── GlobalSearch.vue              # ค้นหา Workspace/Project แบบ dropdown (ปัจจุบันไม่ได้ mount ในแอป)
│   │   │   ├── LanguageSwitcher.vue          # Dropdown เปลี่ยนภาษา en/th/ja
│   │   │   ├── NotificationsBell.vue         # กระดิ่งแจ้งเตือน Realtime + คำเชิญค้างรับ
│   │   │   └── ThemeSwitcher.vue             # Pill toggle สลับ corporate-blue / dark-mode
│   │   ├── AppAvatar.vue                     # รูปโปรไฟล์หรือตัวอักษรย่อ fallback 1 ตัว
│   │   ├── AppDatePicker.vue                 # ปฏิทินเลือกวันที่แบบ custom พร้อม quick presets
│   │   ├── AppFlag.vue                       # ธงชาติแบบ inline SVG (th, ja, en fallback)
│   │   ├── AppIcon.vue                       # ชุดไอคอน Lucide-style SVG 44 ไอคอน
│   │   ├── AppModal.vue                      # Modal overlay ที่ Teleport ไปยัง body
│   │   ├── AppSelect.vue                     # Custom select dropdown ที่ใช้ธีม --tf-*
│   │   ├── AppToast.vue                      # ตัวแสดง Toast notifications มุมขวาล่าง
│   │   ├── BrandLogo.vue                     # โลโก้ "TF" และ wordmark "TeamFlow"
│   │   └── TaskDetail.vue                    # หน้าต่าง/หน้าเต็มจัดการรายละเอียด Task, Checklist และ Comments
│   ├── composables/
│   │   ├── useLocalePreference.ts            # จัดการภาษาที่เลือก (localStorage + user_profiles.preferred_language)
│   │   ├── useProfileState.ts                # Singleton useState('tf-profile') แชร์ชื่อ/อีเมล/avatar ทั่ว shell
│   │   ├── useTaskModal.ts                   # Singleton useState('selectedTaskId' & 'taskModalRefresh') เปิดปิด TaskDetail
│   │   ├── useTheme.ts                       # จัดการธีม (localStorage + OS fallback + user_profiles.preferred_theme)
│   │   └── useToast.ts                       # Module-scoped toast queue (success/error/info)
│   ├── layouts/
│   │   ├── auth.vue                          # Layout กลางหน้าจอสำหรับหน้า Login/Register/Reset/Join
│   │   └── default.vue                       # Layout หลัก (Sidebar + Navbar + Main scrollable area)
│   ├── middleware/
│   │   └── auth.global.ts                    # Global route guard ตรวจสอบ session ทุกเส้นทาง
│   ├── pages/
│   │   ├── activity.vue                      # /activity — ฟีดกิจกรรมรวม Tasks & Projects
│   │   ├── calendar.vue                      # /calendar — ปฏิทินงานรายเดือน/Agenda + สร้างงานด่วน
│   │   ├── chat.vue                          # /chat — แชตทีม Realtime แบบ 3-pane พร้อมอัปโหลดรูปและเปลี่ยนสีแชต
│   │   ├── confirm.vue                       # /confirm — หน้า callback หลังยืนยันอีเมล/OAuth
│   │   ├── index.vue                         # / — Dashboard ภาพรวม KPI, Donut, กราฟรายเดือน, Deadlines & Activity
│   │   ├── invitations.vue                   # /invitations — คำเชิญเข้าทีมทางอีเมล + ช่องวางลิงก์เชิญ
│   │   ├── join/
│   │   │   └── [token].vue                   # /join/:token — หน้า Landing รับลิงก์เชิญสไตล์ Discord (ดูได้แม้ยังไม่ login)
│   │   ├── login.vue                         # /login — เข้าสู่ระบบ (Email/Password, Google, GitHub, ลืมรหัสผ่าน)
│   │   ├── members.vue                       # /members — รวมรายชื่อสมาชิกทุกทีม + เปลี่ยน Role / ลบสมาชิก
│   │   ├── overview.vue                      # /overview — Redirect ทันทีไป / (แทนที่หน้า overview เดิม)
│   │   ├── profile.vue                       # /profile — แก้ไขชื่อที่แสดงและอัปโหลดรูป Avatar
│   │   ├── projects/
│   │   │   ├── index.vue                     # /projects — รายการโปรเจกต์ทั้งหมด + ตัวกรอง + สร้างโปรเจกต์
│   │   │   └── [id].vue                      # /projects/:id — Kanban Board (Drag & Drop) & List View ของโปรเจกต์
│   │   ├── register.vue                      # /register — สมัครสมาชิกใหม่
│   │   ├── reports.vue                       # /reports — Tab Analytics (KPI/CSV/Charts) & Tab Written Reports
│   │   ├── reset-password.vue                # /reset-password — ตั้งรหัสผ่านใหม่จากลิงก์ recovery
│   │   ├── settings.vue                      # /settings — ตั้งค่าธีม ภาษา เชื่อม LINE เปลี่ยนอีเมล/รหัสผ่าน และ Sign Out
│   │   ├── tasks/
│   │   │   └── [id].vue                      # /tasks/:id — หน้าเต็มแสดง <TaskDetail>
│   │   └── workspaces/
│   │       ├── index.vue                     # /workspaces — รายการทีมทั้งหมด + สร้างทีมใหม่
│   │       └── [id].vue                      # /workspaces/:id — รายละเอียดทีม โปรเจกต์ สมาชิก และสร้าง Invite Links
│   ├── plugins/
│   │   ├── locale-init.client.ts             # Client plugin: ตั้งค่า locale จาก localStorage/browser ตอน boot
│   │   ├── profile-prefs.client.ts           # Client plugin: watch user แล้วดึง preferred_theme/language จาก DB ทับ
│   │   └── theme-init.client.ts              # Client plugin: sync useState('tf-theme') และ data-theme ตอน boot
│   ├── stores/
│   │   ├── chat.ts                           # Pinia store 'chat': ข้อความแชต, สีแชต, สมาชิก, Realtime subscription
│   │   └── workspaces.ts                     # Pinia store 'workspaces': list ทีม, สร้างทีม via RPC, fetchOverview()
│   ├── types/
│   │   └── database.types.ts                 # TypeScript types ของ Supabase Schema (เขียนด้วยมือ 489 บรรทัด)
│   └── utils/
│       ├── checklist.ts                      # คำนวณเปอร์เซ็นต์ checklist (checklistCompletionPct)
│       ├── dates.ts                          # getDueStatus, timeAgo, formatDate, formatDateTime, initials, calcPct
│       ├── permissions.ts                    # WorkspaceRole, resolveCapabilities, canEditTask, ROLE_BADGE_CLASSES
│       └── tasks.ts                          # TASK_STATUSES, TASK_PRIORITIES, TASK_TYPES, type guards, groupTasksByStatus
│
├── server/
│   ├── api/
│   │   ├── keep-alive.get.ts                 # GET /api/keep-alive — Ping Supabase REST API กันโปรเจกต์พัก
│   │   ├── line/
│   │   │   ├── callback.get.ts               # GET /api/line/callback — แลก code รับ LINE id_token และบันทึก line_user_id
│   │   │   ├── login.get.ts                  # GET /api/line/login — พาผู้ใช้ไปหน้า LINE OAuth Authorize
│   │   │   ├── notify.post.ts                # POST /api/line/notify — ส่ง LINE Push Flex Message แจ้งเตือนงานที่ได้รับมอบหมาย
│   │   │   └── webhook.post.ts               # POST /api/line/webhook — รับข้อความจาก LINE Bot และตอบสรุปงานค้าง
│   │   └── reports/
│   │       ├── [id].delete.ts                # DELETE /api/reports/:id — ลบ Written Report ออกจาก JSON
│   │       ├── index.get.ts                  # GET /api/reports — ดึง Written Reports เรียงใหม่สุดก่อน
│   │       └── index.post.ts                 # POST /api/reports — เพิ่ม Written Report ใหม่ลง JSON
│   └── utils/
│       ├── line.ts                           # Helper ยิง LINE API ผ่าน node:https + ตัวสร้าง Flex Bubble/Row
│       └── reportsStorage.ts                 # อ่าน/เขียน reports/index.json บน Supabase Storage REST API
│
├── supabase/
│   └── migrations/
│       ├── 20260703000000_init_user_profiles.sql
│       ├── 20260704000000_workspaces.sql
│       ├── 20260704120000_projects_tasks.sql
│       ├── 20260704140000_workspace_invitations.sql
│       ├── 20260704160000_theme_light_dark.sql
│       ├── 20260705000000_task_checklist.sql
│       ├── 20260705120000_task_comments.sql
│       ├── 20260705140000_avatars_storage.sql
│       ├── 20260706000000_team_chat.sql
│       ├── 20260706120000_task_type.sql
│       ├── 20260707000000_invite_links.sql
│       ├── 20260723000000_locale_spanish.sql
│       ├── 20260811090000_chat_rate_limiting.sql
│       ├── 20260811120000_rate_limit_tasks_comments.sql
│       ├── 20260811120100_secure_storage.sql
│       ├── 20260928000000_remove_locale_spanish.sql
│       ├── 20261001140000_chat_edit.sql
│       ├── 20261002173600_add_line_user_id.sql
│       ├── 20261005000000_add_line_user_id.sql
│       └── 20261112000000_notifications.sql
│
└── tests/
    └── unit/
        ├── checklist.spec.ts                 # ทดสอบ checklistCompletionPct (4 tests)
        ├── dates.spec.ts                     # ทดสอบ getDueStatus (5 tests)
        ├── permissions.spec.ts               # ทดสอบ resolveCapabilities และ canEditTask (7 tests)
        └── tasks.spec.ts                     # ทดสอบ TASK_STATUSES/PRIORITIES guards, next/prevStatus, groupTasksByStatus (5 tests)
```

---

## 3. วงจรการบูตแอป, SSR vs Client-Only Plugins, Auth Guard และลำดับความสำคัญของ Preferences

### 3.1 SSR vs Client-Only Architecture

`nuxt.config.ts` ไม่ได้ปิด `ssr` (ค่าเริ่มต้นคือ `true`) ดังนั้นทุก Request แรกจะถูกประมวลผลฝั่ง Server ก่อนแล้วจึง Hydrate บน Client:

1. **สิ่งที่รันบน Server (SSR Pass)**:
   - `app/middleware/auth.global.ts` รันบนทั้ง Server และ Client โดยอาศัย `@nuxtjs/supabase` cookie-based session ผ่าน `useSupabaseUser()`
   - `nuxt.config.ts` ตั้งค่า `supabase.redirectOptions` เป็น `{ login: '/login', callback: '/confirm', exclude: ['/**'] }` เพื่อปิด redirect อัตโนมัติของโมดูล แล้วรวมศูนย์การตรวจสิทธิ์ทั้งหมดไว้ที่ `auth.global.ts`
   - `useState` 4 คีย์ (`tf-profile`, `tf-theme`, `selectedTaskId`, `taskModalRefresh`) ถูกสร้างค่าเริ่มต้นบน Server แล้ว serialize ส่งให้ Client
2. **สิ่งที่ข้ามบน Server (Client-Only `.client.ts` Plugins)**:
   - `localStorage`, `window.matchMedia`, `navigator.language`, และ DOM `document.documentElement.dataset.theme` ไม่มีบน Server
   - `app/app.vue` ฝัง **Inline Head Script** ผ่าน `useHead()` เพื่อรันก่อน paint ป้องกันหน้ากระพริบ (Theme FOUC): อ่าน `localStorage.getItem('tf_theme')` และตรวจ `window.matchMedia('(prefers-color-scheme: dark)').matches` เพื่อเซ็ต `data-theme` เป็น `'dark-mode'` หรือ `'corporate-blue'` ทันที
   - Plugins ทั้ง 3 ตัวจึงใช้ suffix `.client.ts`:
     - `app/plugins/locale-init.client.ts`: เรียก `(nuxtApp.$i18n as { setLocale: (locale: string) => unknown }).setLocale(resolveStoredLocale())` โดยตรง เพราะ `useI18n()` ใช้ได้เฉพาะใน component `setup()` เท่านั้น
     - `app/plugins/theme-init.client.ts`: เรียก `useTheme().initFromStorage()` เพื่อ sync `useState('tf-theme')` และ `dataset.theme`
     - `app/plugins/profile-prefs.client.ts`: ใช้ `watch(useSupabaseUser(), ..., { immediate: true })` เมื่อพบ `u?.id` จะ query ตาราง `user_profiles` (`preferred_theme, preferred_language`) หากตรงกับ `isThemeId` / `isLocaleId` จะเรียก `applyTheme()` และ `i18n.setLocale()` พร้อม `storeLocalePreference()` ทับค่าเดิมทันที

### 3.2 ลำดับความสำคัญของ Preferences (Preference Priority)

- **Theme**: `DB (user_profiles.preferred_theme)` > `localStorage.tf_theme` > `OS (prefers-color-scheme: dark)` > `'corporate-blue'`
- **Locale**: `DB (user_profiles.preferred_language)` > `localStorage.tf_locale` > `Browser (navigator.language.slice(0, 2))` > `'en'`

### 3.3 แผนภาพ Boot Flow, Auth Guard & Preference Priority

```mermaid
flowchart TD
    A["HTTP Request หรือ Client Navigation"] --> B["Middleware: auth.global.ts"]
    B --> C{"isPublic(to.path) หรือไม่?"}
    C -- "ไม่เป็น Public และไม่มี user" --> D["navigateTo /login"]
    C -- "เป็น /login หรือ /register แต่มี user แล้ว" --> E["navigateTo /"]
    C -- "ผ่านเงื่อนไข" --> F["Render app/app.vue"]

    F --> G["SSR Pass: สร้าง default useState และเลือก Layout"]
    G --> H{"Page Layout"}
    H -- "auth" --> I["app/layouts/auth.vue"]
    H -- "default" --> J["app/layouts/default.vue: AppSidebar + AppNavbar + Main"]

    F --> K["Client Pre-Paint: Inline useHead Script"]
    K --> L{"localStorage.tf_theme มีค่าหรือไม่?"}
    L -- "ไม่มี" --> M["เช็ค prefers-color-scheme: dark"]
    L -- "มี" --> N["ใช้ค่าจาก localStorage.tf_theme"]
    M --> O["ตั้ง document.documentElement.dataset.theme"]
    N --> O

    O --> P["Client Plugins Hydration"]
    P --> P1["locale-init.client.ts: resolveStoredLocale -> $i18n.setLocale"]
    P --> P2["theme-init.client.ts: useTheme.initFromStorage"]
    P --> P3["profile-prefs.client.ts: watch useSupabaseUser"]
    P3 --> Q{"พบ user.id หรือไม่?"}
    Q -- "พบ" --> R["Query user_profiles: preferred_theme, preferred_language"]
    R --> S["เขียนทับ localStorage, data-theme และ $i18n (DB ชนะสุด)"]
    Q -- "ไม่พบ" --> T["คงค่า localStorage / OS / default"]

    J --> U["AppSidebar onMounted -> loadProfile (useProfileState)"]
    F --> V["Mount AppToast และ Teleport Global TaskDetail Modal"]
```

---

## 4. อ้างอิงหน้าเว็บและ Routes ทั้งหมด 20 หน้า (Complete Pages & Routes Deep Reference)

หน้าเว็บทั้งหมดอยู่ใน `app/pages/` โดยทุกหน้าใช้ Layout `default` (`app/layouts/default.vue`) ยกเว้นหน้าที่มี `definePageMeta({ layout: 'auth' })` ทั้ง 5 หน้า ได้แก่ `/login`, `/register`, `/confirm`, `/reset-password`, และ `/join/:token`

| # | ไฟล์ | Route | Layout | Auth Public? | สรุปหน้าที่หลัก |
|---|---|---|---|---|---|
| 1 | `app/pages/index.vue` | `/` | `default` | No | Dashboard หลัก: KPI, Donut, กราฟรายเดือน, Deadlines, Recent Projects & Activity |
| 2 | `app/pages/overview.vue` | `/overview` | `default` | No | Redirect ทันทีไป `/` (แทนที่ Company Overview เดิม) |
| 3 | `app/pages/activity.vue` | `/activity` | `default` | No | Activity Feed รวม Tasks & Projects พร้อม filter 6 แท็บ |
| 4 | `app/pages/calendar.vue` | `/calendar` | `default` | No | ปฏิทินงานแบบ Month Grid / Agenda List + สร้างงานด่วน |
| 5 | `app/pages/chat.vue` | `/chat` | `default` | No | Team Chat 3-pane Realtime + อัปโหลดรูป + Shared Links + สีแชต |
| 6 | `app/pages/confirm.vue` | `/confirm` | `auth` | Yes | หน้าพักหลัง Email Verify / OAuth Callback |
| 7 | `app/pages/invitations.vue` | `/invitations` | `default` | No | รับ/ปฏิเสธคำเชิญทางอีเมล + ช่องวางลิงก์เชิญ |
| 8 | `app/pages/join/[token].vue` | `/join/:token` | `auth` | Yes (`/join/*`) | Landing รับลิงก์เชิญเข้า Workspace |
| 9 | `app/pages/login.vue` | `/login` | `auth` | Yes | เข้าสู่ระบบ Email/Password, Google, GitHub, ลืมรหัสผ่าน |
| 10 | `app/pages/members.vue` | `/members` | `default` | No | Directory สมาชิกแยกตาม Workspace + เปลี่ยน Role / ลบสมาชิก |
| 11 | `app/pages/profile.vue` | `/profile` | `default` | No | แก้ไข `display_name` และอัปโหลด `avatar_url` |
| 12 | `app/pages/projects/index.vue` | `/projects` | `default` | No | รายการโปรเจกต์ทั้งหมด + ตัวกรอง + สร้างโปรเจกต์ใหม่ |
| 13 | `app/pages/projects/[id].vue` | `/projects/:id` | `default` | No | Kanban Board (Drag & Drop) & List View ของโปรเจกต์ + LINE Notify |
| 14 | `app/pages/register.vue` | `/register` | `auth` | Yes | สมัครสมาชิกด้วย Email/Password |
| 15 | `app/pages/reports.vue` | `/reports` | `default` | No | Analytics Dashboard + Export CSV + Written Status Reports |
| 16 | `app/pages/reset-password.vue` | `/reset-password` | `auth` | Yes | ตั้งรหัสผ่านใหม่จากลิงก์ recovery |
| 17 | `app/pages/settings.vue` | `/settings` | `default` | No | ตั้งค่าธีม/ภาษา, เชื่อม LINE, เปลี่ยน Email/Password, Sign Out |
| 18 | `app/pages/tasks/[id].vue` | `/tasks/:id` | `default` | No | หน้าเต็มของ `<TaskDetail>` |
| 19 | `app/pages/workspaces/index.vue` | `/workspaces` | `default` | No | รายการ Workspaces ทั้งหมด + สร้างทีมใหม่ |
| 20 | `app/pages/workspaces/[id].vue` | `/workspaces/:id` | `default` | No | รายละเอียด Workspace, โปรเจกต์, สมาชิก, และสร้าง/เพิกถอน Invite Links |

### รายละเอียดเชิงลึกแต่ละหน้า (Page-by-Page Deep Reference)

#### 1. `app/pages/index.vue` (`/`)
- **Layout**: `default`
- **Composables / Data**: `useI18n()`, `useSupabaseClient()`, `useTaskModal()` (watch `taskModal.refreshTrigger` เพื่อเรียก `refresh()`), `useAsyncData('dashboard', ..., { lazy: true })`; ใช้ utils `formatDate`, `timeAgo`, `getDueStatus`, `isTaskStatus`
- **Supabase Queries**:
  - `supabase.auth.getUser()`
  - `user_profiles`: `.select('display_name').eq('id', uid).single()`
  - `workspace_members`: head count เฉพาะของ user (`.eq('user_id', uid)`) + head count รวม
  - `projects`: head count + ล่าสุด 10 รายการ (`.select('id, name, created_at, workspace:workspaces (name)')`) + activity 10 รายการ (join `creator:user_profiles!projects_created_by_fkey`)
  - `tasks`: `.select('status, due_date, created_at')` สำหรับคำนวณ donut และกราฟ 8 เดือน + dueSoon 10 รายการ (`.neq('status', 'done').not('due_date', 'is', null)`) + activity 10 รายการ (join `creator:user_profiles!tasks_created_by_fkey`)
- **UI & Flows**: การ์ด KPI 4 ใบคลิกข้ามหน้าได้ (`workspaces` → `/workspaces`, `projects`/`tasks` → `/projects`, `members` → `/members`), กราฟ CSS `conic-gradient` donut แบ่ง 5 `TaskBucket` (`done`, `in_progress`, `pending`, `due_soon`, `overdue`), กราฟ SVG Area+Line 8 เดือน (`CHART_W=320`, `CHART_H=110`) ลิงก์ไป `/reports`, และตาราง 3 คอลัมน์ด้านล่าง (จำกัดคอลัมน์ละ 3 รายการ + ลิงก์ดูทั้งหมด): Upcoming Deadlines (คลิกเปิด `taskModal.open`), Recent Projects (`/projects/:id`), Recent Activity (`/tasks/:id` หรือ `/projects/:id`)
- **Child Components**: `AppIcon`, `AppAvatar`

#### 2. `app/pages/overview.vue` (`/overview`)
- **Layout**: `default`
- **Behavior**: เรียก `await navigateTo('/', { replace: true })` ทันทีตอนโหลดหน้า (ยุบรวมเข้ากับ Dashboard `/` แล้ว); Template มีเพียงข้อความ fallback `"Redirecting to Dashboard..."`

#### 3. `app/pages/activity.vue` (`/activity`)
- **Layout**: `default`
- **Composables / Data**: `useI18n()`, `useSupabaseClient()`, `useRouter()`, `useTaskModal()` (watch `refreshTrigger`), `useAsyncData('activity-feed', ..., { lazy: true })`, `timeAgo`
- **Supabase Queries**: `auth.getUser()`, `tasks` (`.limit(100)` พร้อม `project/workspace/creator`), `projects` (`.limit(100)` พร้อม `workspace/creator`)
- **UI & Flows**: รวม tasks และ projects เป็น `FeedItem[]` เรียงตามเวลาล่าสุด; มีช่องค้นหา (`title`, `actorName`, `tag`, `team`), ตัวกรอง workspace (`team`), เรียง `newest`/`oldest`, สลับ List/Grid view, แท็บกรอง 6 แบบพร้อมตัวเลข (`all`, `open`, `done`, `project`, `assigned`, `created`), แบนเนอร์ล้างตัวกรอง, pagination (`PAGE = 12` ปุ่ม Load more), จัดกลุ่มตามวัน (`today`, `yesterday`, หรือวันที่เต็ม); คลิก task เปิด `taskModal.open(item.taskId)`, คลิก project ไป `/projects/:id`
- **Child Components**: `AppIcon`, `AppSelect`, `AppAvatar`

#### 4. `app/pages/calendar.vue` (`/calendar`)
- **Layout**: `default`
- **Composables / Data**: `useI18n()`, `useSupabaseClient()`, `useTaskModal()` (watch `refreshTrigger`), `useAsyncData('calendar-data', ..., { lazy: true })`, `TASK_PRIORITIES`
- **Supabase Queries**: `tasks` (`.not('due_date', 'is', null)`), `projects` (เรียงตามชื่อ); `createTask()` ดึง `auth.getUser()` แล้ว `tasks.insert({ project_id, title, priority, type: 'other', due_date, created_by })`
- **UI & Flows**: สลับมุมมอง Month Grid (`month`) กับ Agenda List (`list`), ปุ่ม `goToday`/`prevMonth`/`nextMonth`, กรองตามโปรเจกต์/สถานะ และคลิกการ์ดสถิติ quick-filter (`overdue`, `dueToday`, `thisWeek`), auto-jump เดือนเมื่อผลกรองอยู่นอกเดือนที่กำลังดู; ใน Month Grid แสดงสูงสุด 3 chips ต่อวัน (+ badge `+N เพิ่มเติม`), คลิกช่องว่างวันเปิด Modal สร้างงานพร้อมเติมวันที่ให้อัตโนมัติ, คลิก chip เปิด `taskModal.open`; ใช้ `<Teleport to="body">` inline สำหรับ Modal สร้างงาน (ไม่ได้ใช้ `AppModal`)
- **Child Components**: `AppIcon`, `AppSelect`, `AppDatePicker`

#### 5. `app/pages/chat.vue` (`/chat`)
- **Layout**: `default`
- **Composables / Stores**: `useI18n()`, `useWorkspacesStore()`, `useChatStore()`, `useSupabaseClient()`, `useAsyncData('chat-teams', ..., { lazy: true })`; ใช้ `CHAT_COLORS`, `resolveCapabilities`, `formatDate`, `initials`
- **Actions / Storage / Realtime**: `store.fetchWorkspaces()`, `chat.fetchMessages`, `chat.fetchColor`, `chat.fetchMembers`, `chat.subscribe`, `chat.unsubscribe` (ใน `onBeforeUnmount`), `chat.reset`, `chat.sendMessage`, `chat.updateMessage`, `chat.deleteMessage`, `chat.setColor`; อัปโหลดรูปลง bucket `'avatars'` ที่ path `${myId}/chat/${Date.now()}-${rand}.${ext}` แล้วส่งข้อความ markdown `![image](${publicUrl})`
- **UI & Flows**: Layout 3 ช่องแบบ Apple Messages — ซ้าย: รายชื่อทีม (จำทีมล่าสุดใน `localStorage.tf_chat_last_team`) + ค้นหาทีม, กลาง: ห้องแชต + ค้นหาข้อความ + ตัวแบ่งวันที่ + บับเบิลสีตาม `chat.color` + ปุ่มแก้/ลบเมื่อ hover, ขวา: Details drawer แสดงสมาชิก ตัวเลือก 15 สี และ Shared Links ที่สกัดด้วย URL regex (สูงสุด 10 ลิงก์); ตรวจสิทธิ์ `canSetColor = resolveCapabilities(role).manageChat`, `canSend = !viewOnly`, `canEditMsg = userId === myId`, `canDeleteMsg = userId === myId || manageChat`
- **Child Components**: `AppIcon`, `AppAvatar`

#### 6. `app/pages/confirm.vue` (`/confirm`)
- **Layout**: `auth` (Public)
- **Composables / Behavior**: `useI18n()`, `useSupabaseUser()`, `useRoute()`; เช็ค `route.query.error`, watch `user` (`immediate: true`) เมื่อมีค่าแล้ว redirect ไป `localStorage.getItem('tf_post_login') || '/'` พร้อมลบคีย์นั้นออก; ตั้ง timeout 8000ms เพื่อแสดงหน้า error พร้อมลิงก์กลับ `/login` หากยังไม่มี session

#### 7. `app/pages/invitations.vue` (`/invitations`)
- **Layout**: `default`
- **Composables / RPCs**: `useI18n()`, `useSupabaseClient()`, `useAsyncData('my-invitations', ..., { lazy: true })`; เรียก `rpc('my_invitations')`, `rpc('accept_invitation', { invitation_id })` (แล้วพาไป `/workspaces/:id`), `rpc('decline_invitation', { invitation_id })`
- **UI & Flows**: ช่องกรอกลิงก์/Token เชิญ (`parseToken` สกัด token จาก URL `/join/<token>` แล้วพาไป `/join/:token`), รายการคำเชิญทางอีเมลพร้อมปุ่ม Accept/Decline, และ FAQ Modal ("How it works") ผ่าน `AppModal`
- **Child Components**: `AppIcon`, `AppModal`

#### 8. `app/pages/join/[token].vue` (`/join/:token`)
- **Layout**: `auth` (Public `/join/*`)
- **Composables / RPCs**: `useRoute()`, `useI18n()`, `useSupabaseClient()`, `useAsyncData('invite-link-' + token, ..., { lazy: true })`; เรียก `rpc('invite_link_info', { link_token })`, `auth.getUser()`, และเมื่อกด Join เรียก `rpc('redeem_invite_link', { link_token })` → `/workspaces/:wsId`
- **UI & Flows**: การ์ดเชิญสไตล์ Discord รองรับ 4 สถานะ: ลิงก์ไม่ถูกต้อง/ถูกเพิกถอน, เป็นสมาชิกอยู่แล้ว (ปุ่มเข้า workspace), ล็อกอินแล้ว (ปุ่ม Join), และยังไม่ล็อกอิน (เก็บ `route.fullPath` ลง `localStorage.tf_post_login` แล้วพาไป `/login`)
- **Child Components**: `AppIcon`

#### 9. `app/pages/login.vue` (`/login`)
- **Layout**: `auth` (Public)
- **Supabase Auth**: `signInWithPassword`, `resetPasswordForEmail` (`redirectTo: ${origin}/reset-password`), `signInWithOAuth` (`google` พร้อม `prompt: 'select_account'`, `github`, `redirectTo: ${origin}/confirm`)
- **UI & Flows**: ปุ่ม Google/GitHub OAuth, ฟอร์ม Email/Password (สำเร็จแล้ว redirect ไป `localStorage.tf_post_login || '/'`), ปุ่ม Forgot password ที่แสดงข้อความกลางๆ (`resetSent`) ไม่เปิดเผยว่ามีอีเมลในระบบหรือไม่, ลิงก์ไป `/register`
- **Child Components**: `BrandLogo`, `AppIcon`

#### 10. `app/pages/members.vue` (`/members`)
- **Layout**: `default`
- **Composables / Utils**: `useI18n()`, `useSupabaseClient()`, `useAsyncData('all-members', ..., { lazy: true })`, `resolveCapabilities`, `ROLE_BADGE_CLASSES`
- **Supabase Queries / Mutations**: `auth.getUser()`, `workspace_members` (join `workspaces`, `user_profiles`), `tasks` (`.neq('status', 'done')` นับ active tasks ต่อคน), `workspace_members.update({ role })`, `workspace_members.delete()`
- **UI & Flows**: การ์ดสรุป 3 ใบ (Total Teams, Unique Members, Role Assignments), ค้นหาชื่อ/ทีม + กรองตาม Role, แสดงสมาชิกจัดกลุ่มตาม Workspace พร้อมป้าย `"you"` และจำนวน active tasks; ผู้ที่มี `manageMembers` เปลี่ยน role (`admin`/`member`/`viewer`) หรือกดลบสมาชิกที่ไม่ใช่ `owner` ผ่าน `AppModal` ยืนยันได้
- **Child Components**: `AppIcon`, `AppSelect`, `AppAvatar`, `AppModal`

#### 11. `app/pages/profile.vue` (`/profile`)
- **Layout**: `default`
- **Composables**: `useI18n()`, `useSupabaseClient()`, `useProfileState()` (`setProfile`), `useToast()`, `useRouter()`, `useAsyncData('my-profile', ..., { lazy: true })`
- **Supabase Calls**: `auth.getUser()`, `user_profiles.select('display_name, avatar_url, created_at')`, อัปโหลดไฟล์เข้า `storage.from('avatars')` ที่ `${uid}/${crypto.randomUUID()}.${ext}` (ตรวจ `image/*` และ `<= 2MB`), `user_profiles.update({ display_name, avatar_url })` แล้วอัปเดต `setProfile`, `toast.success`, และ push `/settings`
- **หมายเหตุบั๊กในโค้ด**: Template บรรทัด 149 ใช้ `initial` และบรรทัด 50/242 ใช้ `savedMsg` ซึ่งไม่มีการประกาศใน `<script setup>` (ดูหัวข้อ 10)
- **Child Components**: `AppIcon`

#### 12. `app/pages/register.vue` (`/register`)
- **Layout**: `auth` (Public)
- **Supabase Auth**: `signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: ${origin}/confirm } })`
- **UI & Flows**: ตรวจ validation ฝั่ง client (required, email regex, `PASSWORD_MIN = 8`, รหัสผ่านตรงกัน); หากได้ `data.session` ทันทีจะเข้า `/` มิฉะนั้นแสดงหน้าจอ `awaitingVerification` ให้ยืนยันอีเมล

#### 13. `app/pages/reports.vue` (`/reports`)
- **Layout**: `default`
- **Composables / Data**: `useI18n()`, `useSupabaseClient()`, `useAsyncData('reports-analytics')`, `useAsyncData('reports-written')`, `isTaskStatus`, `isTaskPriority`, `getDueStatus`, `timeAgo`
- **Supabase & Server API**: `tasks`, `projects`, `user_profiles` (ใน `onMounted`), และเรียก `GET /api/reports`, `POST /api/reports`, `DELETE /api/reports/${id}`
- **UI & Flows**:
  - **Tab 1 (`analytics`)**: กรองตามโปรเจกต์และช่วงเวลา (`month`, `30d`, `90d`, `all`), Export CSV (`teamflow-report-${range}.csv`), KPI 4 ใบพร้อม period-over-period delta, Donut สถานะ, แถบ Priority, กราฟแท่ง Daily Created vs Done
  - **Tab 2 (`written`)**: ค้นหา + กรองตามประเภท (`weekly`, `daily`, `project`, `incident`) และโปรเจกต์, แสดงการ์ดรายงาน 3 คอลัมน์ (Accomplishments, Next Steps, Blockers) + Notes, Modal สร้างรายงานใหม่และ Modal ยืนยันการลบ
- **Child Components**: `AppIcon`, `AppSelect`, `AppAvatar`, `AppModal`

#### 14. `app/pages/reset-password.vue` (`/reset-password`)
- **Layout**: `auth` (Public)
- **Supabase Auth**: `useSupabaseUser()` รอ recovery session (ตั้ง `expired = true` หลัง 8000ms หากยัง null) และเรียก `supabase.auth.updateUser({ password })`
- **UI & Flows**: ตรวจความยาว `>= 8` และการยืนยันรหัสผ่านตรงกันแบบ live; สำเร็จแล้วแสดงลิงก์กลับ `/login`
- **Child Components**: `BrandLogo`, `AppIcon`

#### 15. `app/pages/settings.vue` (`/settings`)
- **Layout**: `default`
- **Composables / Stores**: `useI18n()`, `useTheme()`, `useLocalePreference()`, `useProfileState()`, `useSupabaseClient()`, `useWorkspacesStore()`, `useAsyncData('settings-data', ..., { lazy: true })`
- **Supabase & Server Links**: `auth.getUser()`, `wsStore.fetchWorkspaces()`, `workspace_members` (นับสมาชิกไม่ซ้ำ & วันเข้าร่วมแรกสุด), `user_profiles.select('line_user_id')`, `disconnectLine()` (`update({ line_user_id: null })`), ลิงก์ `<a href="/api/line/login">` สำหรับเชื่อมต่อ LINE, `auth.updateUser({ email })`, `auth.updateUser({ password })`, `auth.signOut()` → `/login`
- **UI & Flows**: 2 คอลัมน์ — ซ้าย: เลือก Theme (`THEMES`), เลือก Language (`SUPPORTED_LOCALES`), การ์ด LINE Notification (Connect/Disconnect), Account Security (เปลี่ยนอีเมล/รหัสผ่านผ่าน `AppModal`, Sign Out); ขวา: สรุปโปรไฟล์ (ลิงก์ไป `/profile`) และสรุป Workspace
- **Child Components**: `AppIcon`, `AppFlag`, `AppModal`

#### 16. `app/pages/projects/index.vue` (`/projects`)
- **Layout**: `default`
- **Composables**: `useI18n()`, `useSupabaseClient()`, `useToast()`, `useAsyncData('all-projects', ..., { lazy: true })`
- **Supabase Calls**: `projects` (join `workspaces`), `tasks` (คำนวณ `total`, `done`, `pct`, สถานะ `active`/`not_started`/`done`), `workspaces`, `projects.insert(...)` → toast + refresh + `/projects/:id`
- **UI & Flows**: แท็บสถานะ (`all`, `active`, `not_started`, `done`) พร้อมจำนวน, ค้นหา, กรองตาม workspace (แสดงเมื่อมี >1 ทีม), เรียง (`recent`, `progress`, `name`), สลับ Grid/List view, pagination (`PAGE_SIZE = 9`), Modal สร้างโปรเจกต์ด่วน
- **Child Components**: `AppIcon`, `AppSelect`, `AppModal`

#### 17. `app/pages/projects/[id].vue` (`/projects/:id`)
- **Layout**: `default`
- **Composables / Utils**: `useRoute()`, `useI18n()`, `useSupabaseClient()`, `useToast()`, `useTaskModal()` (watch `refreshTrigger`), `useEventListener` (VueUse ปิด context menu เมื่อคลิกนอกการ์ด), `useAsyncData('project-' + projectId, ..., { lazy: true })`, `resolveCapabilities`, `canEditTask`, `groupTasksByStatus`, `TASK_STATUSES`, `TASK_PRIORITIES`, `TASK_TYPES`, `formatDate`, `getDueStatus`
- **Supabase & Server Calls**: `projects.single()`, `tasks` (join `assignee`, `comments(count)`, `checklist(id, is_done)`), `workspace_members` (join `user_profiles` รวม `line_user_id`), `rpc('workspace_role')`, `auth.getUser()`, `createTask()` (ถ้ามี `newAssignee` จะยิง `$fetch('/api/line/notify', { method: 'POST', ... })` ด้วย), `moveTask()` (optimistic update + `tasks.update({ status })`), `confirmDelete()` (`tasks.delete()`)
- **UI & Flows**: Header breadcrumb + completion pill + ปุ่ม Create Task (`capabilities?.createTask`), Toolbar ค้นหา/กรอง Assignee (`all`, `me`, `unassigned`, รายบุคคล)/กรอง Priority/`hideCompleted` (default `true`)/`compactCards`/สลับ Board vs List; Board View 3 คอลัมน์ (`todo`, `in_progress`, `done`) พร้อม pagination ต่อคอลัมน์ (`PAGE_SIZE = 10`), HTML5 Drag & Drop (`canMove(task)`), ปุ่มย้ายสถานะด่วน และ context menu 3 จุด; List View แบบตารางแก้สถานะ inline; คลิกการ์ดเปิด `taskModal.open(task.id)`
- **Child Components**: `AppIcon`, `AppSelect`, `AppAvatar`, `AppDatePicker`, `AppModal`

#### 18. `app/pages/tasks/[id].vue` (`/tasks/:id`)
- **Layout**: `default`
- **Behavior**: Wrapper หน้าเต็มสำหรับ `<TaskDetail :task-id="taskId" @close="handleClose" />` โดยเมื่อรับ `@close` จะเรียก `router.back()` หากมี `history.state.back` มิฉะนั้น `navigateTo('/')`
- **Child Components**: `TaskDetail`

#### 19. `app/pages/workspaces/index.vue` (`/workspaces`)
- **Layout**: `default`
- **Composables / Stores**: `useI18n()`, `useWorkspacesStore()`, `useToast()`, `useAsyncData('workspaces', () => store.fetchWorkspaces(), { lazy: true })`, `formatDate`, `initials`, `ROLE_BADGE_CLASSES`
- **Actions**: `store.fetchWorkspaces()`, `store.createWorkspace(name)` → `/workspaces/:id`
- **UI & Flows**: ค้นหาทีม (แสดงเมื่อมี >1 ทีม), สลับ Grid/List, แสดง Role badge, จำนวนโปรเจกต์/สมาชิก/งาน และ progress bar, Modal สร้างทีมใหม่
- **Child Components**: `AppIcon`, `AppModal`

#### 20. `app/pages/workspaces/[id].vue` (`/workspaces/:id`)
- **Layout**: `default`
- **Composables / Utils**: `useRoute()`, `useI18n()`, `useSupabaseClient()`, `useToast()`, `useTaskModal()` (watch `refreshTrigger`), `useRequestURL()`, `useAsyncData('workspace-' + workspaceId, ..., { lazy: true })`, `resolveCapabilities`, `ROLE_BADGE_CLASSES`, `formatDate`, `initials`
- **Supabase Calls**: `workspaces.single()`, `workspace_members`, `projects`, `invite_links`, `rpc('workspace_role')`, `auth.getUser()`, `tasks`, `workspaces.update({ name })`, `projects.insert(...)`, `invite_links.insert({ workspace_id, role, created_by })`, `invite_links.delete()`
- **UI & Flows**: Header แสดงชื่อทีม Role badge, ปุ่มแก้ชื่อทีม (`owner`/`admin`), Avatar stack สมาชิก, ปุ่ม Invite (`manageMembers`), ปุ่มสร้างโปรเจกต์ (`manageProjects`); กรองโปรเจกต์ (`all`, `active`, `done`) + ค้นหา; การ์ดโปรเจกต์ 2 คอลัมน์แสดงสรุปสถานะและตัวอย่างงาน 3 ชิ้น (คลิกเปิด `taskModal.open`); 3 `AppModal`: Members & Invite Links (แยก sub-tab `members`/`invites` สำหรับ manager + คัดลอก URL `/join/${token}` + revoke), Edit Workspace Name, Create Project
- **Child Components**: `AppIcon`, `AppAvatar`, `AppModal`

---

## 5. อ้างอิง Components ทั้งหมด 15 ตัว (Complete Components Reference)

### 5.1 Layout Components (`app/components/layout/`)

| Component (Auto-import Tag) | Props | Emits / Slots | Shared State / Realtime / Data | พฤติกรรมภายใน | ถูกใช้งานที่ |
|---|---|---|---|---|---|
| `AppNavbar.vue` (`<LayoutAppNavbar>`) | — | — | `useState('tf-sidebar-open', () => false)` | แถบบน `h-16` sticky มีปุ่มเปิด drawer มือถือ (`lg:hidden`) และกลุ่ม Switchers + Bell ด้านขวา | `app/layouts/default.vue` |
| `AppSidebar.vue` (`<LayoutAppSidebar>`) | — | — | `useState('tf-sidebar-open')`, `useProfileState()` (เรียก `loadProfile()` ใน `onMounted` ถ้า `email` ว่าง) | Watch `route.fullPath` เพื่อปิด drawer มือถืออัตโนมัติ; แสดง 10 เมนูหลักพร้อม active highlight และ footer ลิงก์ไป `/profile` | `app/layouts/default.vue` |
| `GlobalSearch.vue` (`<LayoutGlobalSearch>`) | — | — | `useSupabaseClient()` ดึง `workspaces` และ `projects` ตอน `onMounted` | ช่องค้นหา dropdown (`onClickOutside`) แสดงสูงสุด 5 workspaces และ 6 projects | **ไม่ได้ถูก mount ที่ใดเลย** (Unused component) |
| `LanguageSwitcher.vue` (`<LayoutLanguageSwitcher>`) | — | — | `useLocalePreference()` (`locale`, `setPreferredLocale`, `SUPPORTED_LOCALES`) | Dropdown (`onClickOutside`) แสดง `AppFlag` + รหัสภาษาตัวพิมพ์ใหญ่ สลับ `en`/`th`/`ja` | `AppNavbar.vue` |
| `NotificationsBell.vue` (`<LayoutNotificationsBell>`) | — | — | `useSupabaseUser()`, `useSupabaseClient()`, `useTaskModal()`, Realtime `notifications:${id}` (`event: '*'`) | เรียก `rpc('refresh_due_notifications')` ตอน mount, โหลด `rpc('my_invitations')` + `notifications` (30 รายการ), แสดง badge รวม (สูงสุด `99+`), mark read รายชิ้น/ทั้งหมด, คลิก notification เปิด `taskModal.open(n.task_id)` | `AppNavbar.vue` |
| `ThemeSwitcher.vue` (`<LayoutThemeSwitcher>`) | — | — | `useTheme()` (`theme`, `THEMES`, `isDark`, `setTheme`) | Pill segmented toggle 2 ช่องพร้อม sliding thumb animation สลับ `corporate-blue` / `dark-mode` | `AppNavbar.vue` |

### 5.2 Root UI Components (`app/components/`)

| Component | Props (พร้อม Default) | Emits / Slots | Shared State / Data | พฤติกรรมภายใน | ถูกใช้งานที่ |
|---|---|---|---|---|---|
| `AppAvatar.vue` | `src?: string \| null` (`null`), `name?: string \| null` (`null`), `size?: string` (`'h-9 w-9'`), `rounded?: string` (`'rounded-full'`) | — | — | แสดง `<img>` เมื่อมี `src` มิฉะนั้นแสดง `<span>` อักษรย่อ 1 ตัวผ่าน `initials(props.name, 1)` | `index.vue`, `activity.vue`, `chat.vue`, `members.vue`, `reports.vue`, `projects/[id].vue`, `workspaces/[id].vue`, `TaskDetail.vue` |
| `AppDatePicker.vue` | `modelValue?: string \| null` (`''`), `placeholder?: string` (`''`), `disabled?: boolean` (`false`) | `update:modelValue: [string]` (ISO `YYYY-MM-DD` หรือ `''`) | — | Popover ปฏิทิน (`onClickOutside`), คำนวณ `dropUp` อัตโนมัติถ้าพื้นที่ด้านล่าง `< 360px`, มี preset (`today`, `tomorrow`, `nextWeek`, `endOfMonth`, `clear`), ตาราง 35/42 ช่อง | `calendar.vue`, `projects/[id].vue`, `TaskDetail.vue` |
| `AppFlag.vue` | `code: string`, `class?: string` | — | — | Inline SVG (`preserveAspectRatio="none"`) สำหรับ `'th'`, `'ja'` และ fallback ธง UK สำหรับ `'en'`/อื่นๆ | `LanguageSwitcher.vue`, `settings.vue` |
| `AppIcon.vue` | `name: IconName`, `class?: string` | — | — | Render `<svg viewBox="0 0 24 24">` ด้วย `v-html="PATHS[name]"` รองรับ 44 ไอคอน (`dashboard`, `workspace`, `projects`, `tasks`, `calendar`, `activity`, `members`, `reports`, `settings`, `building`, `chat`, `bell`, `search`, `logout`, `plus`, `chevron-down/left/right`, `mail`, `check`, `clock`, `trash`, `user`, `user-plus`, `camera`, `menu`, `x`, `help`, `send`, `trending-up`, `link`, `copy`, `star`, `refresh`, `edit`, `list`, `info`, `play`, `check-circle`, `circle`, `flag`, `arrow-up`, `grip-vertical`, `more-horizontal`) | เกือบทุกหน้าและ layout components |
| `AppModal.vue` | `show: boolean`, `maxWidth?: string` (`'max-w-sm'`) | Emit `close: []`; Default `<slot />` | — | `<Teleport to="body">` modal overlay (`z-50`) พร้อม backdrop blur; คลิกพื้นหลังจะ emit `close` | `invitations.vue`, `members.vue`, `reports.vue`, `settings.vue`, `projects/index.vue`, `projects/[id].vue`, `workspaces/index.vue`, `workspaces/[id].vue` |
| `AppSelect.vue` | `modelValue: string`, `options: { value: string; label: string }[]`, `placeholder?: string` (`''`), `icon?: string` (`''`) | `update:modelValue: [string]` | — | Custom dropdown รองรับ `onClickOutside` และแสดงเครื่องหมายถูกหน้าตัวเลือกปัจจุบัน | `activity.vue`, `calendar.vue`, `members.vue`, `reports.vue`, `projects/index.vue`, `projects/[id].vue` |
| `AppToast.vue` | — | — | `useToast()` (`toasts`, `remove`) | `<Teleport to="body">` มุมขวาล่าง (`z-[9999]`), `<TransitionGroup name="toast">`, แสดง `success`/`error`/`info` พร้อมปุ่มปิด | `app/app.vue` |
| `BrandLogo.vue` | `withText?: boolean` (`true`), `withTagline?: boolean` (`false`), `size?: 'sm' \| 'md' \| 'lg'` (`'md'`) | — | — | ไอคอนสี่เหลี่ยมไล่สี `"TF"` + ข้อความ `"TeamFlow"` และ tagline `"Smart Team Collaboration Platform"` | `layouts/auth.vue`, `AppSidebar.vue`, `login.vue`, `reset-password.vue` |
| `TaskDetail.vue` | `taskId: string` | Emit `close: []` | `useI18n()`, `useSupabaseClient()`, `useAsyncData('task-' + props.taskId, ..., { lazy: true })` | รายละเอียดงาน 2 คอลัมน์: ซ้ายแก้ไข Title/Description inline (auto-save on blur ถ้า `isDirty`), จัดการ `task_checklist_items` (เพิ่ม/ติ๊ก/ลบ/progress bar + พับรายการที่เสร็จแล้ว), ความคิดเห็น `task_comments` (`canComment = capabilities?.createTask`); ขวาปรับ Status, Priority, Assignee (`<select>` — **ไม่ได้ยิง `/api/line/notify`**), `AppDatePicker` Due Date, ลบงาน (`capabilities?.deleteTask` แล้ว `emit('close')`); คุมสิทธิ์แก้ด้วย `canEditTask(role, isOwnTask)` | `app/app.vue` (Global Modal), `app/pages/tasks/[id].vue` |

---

## 6. สถาปัตยกรรม State: Composables vs Pinia Stores vs Pure Utils

### 6.1 ทะเบียนคีย์ `useState` และ Shared Refs

| ประเภท Storage | Key / Variable | Type | ไฟล์ต้นทาง | หน้าที่ |
|---|---|---|---|---|
| `useState` | `'tf-profile'` | `ProfileState` (`{ name: string; email: string; avatar: string \| null }`) | `app/composables/useProfileState.ts` | เก็บตัวตนผู้ใช้ที่ล็อกอินอยู่ให้ Sidebar/Profile อัปเดตทันที |
| `useState` | `'tf-theme'` | `ThemeId` (`'corporate-blue' \| 'dark-mode'`) | `app/composables/useTheme.ts` | เก็บธีมที่ใช้งานอยู่ |
| `useState` | `'selectedTaskId'` | `string \| null` | `app/composables/useTaskModal.ts` | ID ของ Task ที่เปิดใน Global `<TaskDetail>` Modal |
| `useState` | `'taskModalRefresh'` | `number` | `app/composables/useTaskModal.ts` | ตัวนับที่เพิ่มขึ้นเมื่อ `close()` เพื่อกระตุ้นให้หน้าที่เปิดอยู่ refetch |
| `useState` | `'tf-sidebar-open'` | `boolean` | `AppNavbar.vue` & `AppSidebar.vue` | สถานะเปิด/ปิด drawer บนหน้าจอมือถือ |
| Module-scoped `ref` | `const toasts` | `Ref<Toast[]>` | `app/composables/useToast.ts` | คิว toast notifications (ไม่ใช้ `useState` เพื่อไม่ serialize ข้าม SSR) |

### 6.2 Composables (`app/composables/*.ts`)

1. **`app/composables/useLocalePreference.ts`**:
   - Exports: `SUPPORTED_LOCALES = ['en', 'th', 'ja'] as const`, `type LocaleId`, `isLocaleId(value)`, `resolveStoredLocale(): LocaleId`, `storeLocalePreference(id: LocaleId): void`, `useLocalePreference()`
   - `useLocalePreference()` คืน `{ locale, setPreferredLocale(id: LocaleId) }`: อัปเดต `useI18n().locale`, บันทึก `localStorage.tf_locale` และถ้ามี `user.value?.id` จะยิง `supabase.from('user_profiles').update({ preferred_language: id }).eq('id', uid)`
2. **`app/composables/useProfileState.ts`**:
   - Exports: `interface ProfileState`, `useProfileState()` → `{ profile, loadProfile(): Promise<void>, setProfile(patch: Partial<ProfileState>): void }`
   - `loadProfile()` เรียก `supabase.auth.getUser()` แล้ว query `user_profiles.select('display_name, avatar_url').eq('id', uid).single()`
3. **`app/composables/useTaskModal.ts`**:
   - Exports: `useTaskModal()` → `{ selectedTaskId, refreshTrigger, open(id: string): void, close(): void }`
4. **`app/composables/useTheme.ts`**:
   - Exports: `THEMES = [{ id: 'corporate-blue', labelKey: 'theme.light' }, { id: 'dark-mode', labelKey: 'theme.dark' }] as const`, `type ThemeId`, `isThemeId(value)`, `useTheme()`
   - `useTheme()` คืน `{ theme, THEMES, isDark, setTheme(id), applyTheme(id), toggleTheme(), initFromStorage() }` (`setTheme` บันทึก `user_profiles.preferred_theme` เมื่อล็อกอินอยู่)
5. **`app/composables/useToast.ts`**:
   - Exports: `type ToastType = 'success' | 'error' | 'info'`, `interface Toast`, `useToast()` → `{ toasts, add(message, type = 'info', duration = 3000), remove(id), success(msg, dur?), error(msg, dur?), info(msg, dur?) }`

### 6.3 Pinia Stores (`app/stores/*.ts` — Setup Store Syntax)

1. **`app/stores/chat.ts` (`useChatStore`, store id: `'chat'`)**:
   - **Exports**: `ChatMessage`, `ChatMember`, `DEFAULT_CHAT_COLOR = '#2563eb'`, `CHAT_COLORS` (15 สี hex), `useChatStore`
   - **State**: `messages: Ref<ChatMessage[]>`, `members: Ref<ChatMember[]>`, `color: Ref<string>`, `loading: Ref<boolean>`, private `channel: RealtimeChannel | null`
   - **Actions & Realtime**:
     - `fetchMessages(workspaceId)`: ดึง `chat_messages` (`id, user_id, body, created_at, author:user_profiles (display_name, avatar_url)`) เรียงเก่าไปใหม่ สูงสุด `200` ข้อความ
     - `sendMessage(workspaceId, body)`: ตรวจ `auth.getUser()`, insert `chat_messages`, แล้วเรียก `fetchMessages(workspaceId)`
     - `updateMessage(messageId, newBody)`: optimistic update `msg.body` แล้ว `chat_messages.update({ body }).eq('id', messageId)`
     - `deleteMessage(messageId)`: optimistic filter แล้ว `chat_messages.delete().eq('id', messageId)`
     - `fetchMembers(workspaceId)`: ดึง `workspace_members` + `user_profiles`
     - `fetchColor(workspaceId)`: ดึง `workspace_chat_settings` (`maybeSingle()`), fallback เป็น `DEFAULT_CHAT_COLOR`
     - `setColor(workspaceId, next)`: ตั้ง `color` และ upsert `workspace_chat_settings` (`onConflict: 'workspace_id'`)
     - `subscribe(workspaceId)`: เรียก `unsubscribe()` ก่อน, สร้าง channel ``chat:${workspaceId}`` ฟัง `postgres_changes` (`event: '*'`, `schema: 'public'`, `table: 'chat_messages'`, `filter: workspace_id=eq.${workspaceId}`) แล้ว refetch เมื่อเกิด INSERT/UPDATE/DELETE
     - `unsubscribe()` และ `reset()`
2. **`app/stores/workspaces.ts` (`useWorkspacesStore`, store id: `'workspaces'`)**:
   - **Exports**: `WorkspaceMemberAvatar`, `WorkspaceSummary`, `OverviewMember`, `CompanyProject`, `ActivityItem`, `CompanyDashboard`, `useWorkspacesStore`
   - **State**: `workspaces: Ref<WorkspaceSummary[]>`, `loaded: Ref<boolean>`
   - **Actions**:
     - `fetchWorkspaces()`: ดึง `workspace_members` ของ user ปัจจุบันร่วมกับ `workspaces`, จากนั้นยิง bulk queries 3 ตารางพร้อมกัน via `Promise.all` (`workspace_members` + `user_profiles`, `projects`, `tasks` โดยใช้ `.in('workspace_id', ids)`) เพื่อสรุป `memberCount`, `projectCount`, `taskCount`, `doneCount`, `progress`, และ `memberAvatars` (สูงสุด 5 คน)
     - `createWorkspace(name)`: เรียก `supabase.rpc('create_workspace', { workspace_name: name })`, reload `fetchWorkspaces()`, คืน ID ทีมใหม่
     - `fetchOverview()`: รูปแบบเดียวกับ `fetchWorkspaces()` แต่รวบรวมข้อมูลข้ามทุกทีมของ user เป็น `CompanyDashboard` (นับ `overdue`, `dueSoon` ในช่วง 7 วัน, `types` breakdown, unique `members`, 5 `recentProjects`, 8 `activity`)

### 6.4 Pure Utility Functions (`app/utils/*.ts`)

ไฟล์กลุ่มนี้ไม่มีการอ้างอิง Nuxt/Vue/Supabase เพื่อใช้ทดสอบกับ Vitest ได้โดยตรง:

- **`app/utils/checklist.ts`**:
  - `export interface ChecklistItemLike { is_done: boolean }`
  - `export function checklistCompletionPct(items: ChecklistItemLike[]): number` — คืน `0` เมื่อว่าง หรือ `Math.round((done / total) * 100)`
- **`app/utils/dates.ts`**:
  - `export type DueStatus = 'none' | 'overdue' | 'due-soon' | 'upcoming'` (`DUE_SOON_DAYS = 3`)
  - `export function getDueStatus(dueDate: string | Date | null | undefined, now: Date = new Date(), isCompleted = false): DueStatus`
  - `export function timeAgo(iso: string | null | undefined, locale: string): string` (ใช้ `Intl.RelativeTimeFormat`)
  - `export function formatDate(iso: string | null | undefined, locale: string): string`
  - `export function formatDateTime(iso: string | null | undefined, locale: string): string`
  - `export function initials(name: string | null | undefined, count = 2): string`
  - `export function calcPct(part: number, total: number): number`
- **`app/utils/permissions.ts`**:
  - `export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'`
  - `export interface Capabilities` (`manageWorkspace`, `manageMembers`, `manageProjects`, `manageChat`, `createTask`, `editAnyTask`, `editOwnTask`, `deleteTask`, `viewOnly`)
  - `export function resolveCapabilities(role: WorkspaceRole): Capabilities`
  - `export function canEditTask(role: WorkspaceRole, isOwnTask: boolean): boolean` (`caps.editAnyTask || (caps.editOwnTask && isOwnTask)`)
  - `export const ROLE_BADGE_CLASSES: Record<WorkspaceRole, string>`
- **`app/utils/tasks.ts`**:
  - `export const TASK_STATUSES = ['todo', 'in_progress', 'done'] as const` (`TaskStatus`)
  - `export const TASK_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const` (`TaskPriority`)
  - `export const TASK_TYPES = ['dev', 'design', 'test', 'other'] as const` (`TaskType`)
  - `isTaskStatus(value: unknown): value is TaskStatus`
  - `isTaskPriority(value: unknown): value is TaskPriority`
  - `isTaskType(value: unknown): value is TaskType`
  - `nextStatus(status: TaskStatus): TaskStatus | null`
  - `prevStatus(status: TaskStatus): TaskStatus | null`
  - `export interface TaskStatusLike { status: TaskStatus }`
  - `groupTasksByStatus<T extends TaskStatusLike>(tasks: T[]): Record<TaskStatus, T[]>`


---

## 7. โครงสร้างฐานข้อมูล (Database Schema), RLS Matrix, RPCs, Triggers, Storage, Realtime และ Migration Timeline

ระบบฐานข้อมูลใช้ PostgreSQL บน Supabase มีทั้งหมด **12 ตาราง** ใน schema `public` ทุกตารางเปิดใช้งาน Row Level Security (RLS) และคุมสิทธิ์หลักผ่านฟังก์ชัน `public.workspace_role(ws_id)`

### 7.1 แผนภาพความสัมพันธ์ฐานข้อมูล (ER Diagram)

```mermaid
erDiagram
    user_profiles ||--o{ workspace_members : "joins"
    workspaces ||--o{ workspace_members : "has members"
    workspaces ||--o{ projects : "contains"
    workspaces ||--o{ workspace_invitations : "sends email invites"
    workspaces ||--o{ invite_links : "generates links"
    workspaces ||--o{ chat_messages : "hosts chat"
    workspaces ||--|| workspace_chat_settings : "has chat settings"
    projects ||--o{ tasks : "contains"
    tasks ||--o{ task_checklist_items : "has checklist"
    tasks ||--o{ task_comments : "has comments"
    tasks ||--o{ notifications : "triggers"
    user_profiles ||--o{ tasks : "assigned or created"
    user_profiles ||--o{ task_comments : "authors"
    user_profiles ||--o{ chat_messages : "sends"

    user_profiles {
        uuid id PK
        text display_name
        text avatar_url
        text preferred_language
        text preferred_theme
        text line_user_id
        timestamptz created_at
        timestamptz updated_at
    }

    workspaces {
        uuid id PK
        text name
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    workspace_members {
        uuid workspace_id PK
        uuid user_id PK
        text role
        timestamptz created_at
    }

    projects {
        uuid id PK
        uuid workspace_id FK
        text name
        text description
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    tasks {
        uuid id PK
        uuid project_id FK
        uuid workspace_id FK
        text title
        text description
        text status
        text priority
        text type
        uuid assignee_id FK
        date due_date
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    task_checklist_items {
        uuid id PK
        uuid task_id FK
        uuid workspace_id FK
        text content
        boolean is_done
        timestamptz created_at
    }

    task_comments {
        uuid id PK
        uuid task_id FK
        uuid workspace_id FK
        uuid author_id FK
        text body
        timestamptz created_at
    }

    workspace_invitations {
        uuid id PK
        uuid workspace_id FK
        text email
        text role
        uuid invited_by FK
        text status
        timestamptz created_at
    }

    invite_links {
        uuid id PK
        uuid workspace_id FK
        text token UK
        text role
        uuid created_by FK
        timestamptz created_at
    }

    chat_messages {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        text body
        timestamptz created_at
        timestamptz updated_at
    }

    workspace_chat_settings {
        uuid workspace_id PK
        text color
        timestamptz updated_at
    }

    notifications {
        uuid id PK
        uuid user_id FK
        text type
        uuid task_id FK
        uuid workspace_id FK
        uuid actor_id FK
        text title
        text body
        text dedupe_key
        timestamptz read_at
        timestamptz created_at
    }
```

### 7.2 รายละเอียดตาราง คอลัมน์ ข้อจำกัด (Constraints) และ Indexes

1. **`public.user_profiles`**
   - `id`: `uuid PK`, `FK -> auth.users(id) ON DELETE CASCADE`
   - `display_name`: `text` (nullable)
   - `avatar_url`: `text` (nullable)
   - `preferred_language`: `text NOT NULL DEFAULT 'en'`, `CHECK (preferred_language IN ('en', 'th', 'ja'))`
   - `preferred_theme`: `text NOT NULL DEFAULT 'corporate-blue'`, `CHECK (preferred_theme IN ('corporate-blue', 'dark-mode'))`
   - `line_user_id`: `text` (nullable)
   - `created_at`, `updated_at`: `timestamptz NOT NULL DEFAULT now()`
2. **`public.workspaces`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `name`: `text NOT NULL`, `CHECK (char_length(name) BETWEEN 1 AND 80)`
   - `created_by`: `uuid` (nullable), `FK -> auth.users(id) ON DELETE SET NULL`
   - `created_at`, `updated_at`: `timestamptz NOT NULL DEFAULT now()`
3. **`public.workspace_members`**
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE`
   - `user_id`: `uuid NOT NULL`, `FK -> public.user_profiles(id) ON DELETE CASCADE`
   - `role`: `text NOT NULL DEFAULT 'member'`, `CHECK (role IN ('owner', 'admin', 'member', 'viewer'))`
   - `created_at`: `timestamptz NOT NULL DEFAULT now()`
   - Primary Key: `(workspace_id, user_id)`
4. **`public.projects`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE`
   - `name`: `text NOT NULL`, `CHECK (char_length(name) BETWEEN 1 AND 80)`
   - `description`: `text NOT NULL DEFAULT ''`
   - `created_by`: `uuid` (nullable), `FK -> public.user_profiles(id) ON DELETE SET NULL`
   - `created_at`, `updated_at`: `timestamptz NOT NULL DEFAULT now()`
   - Index: `projects_workspace_id_idx` on `(workspace_id)`
5. **`public.tasks`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `project_id`: `uuid NOT NULL`, `FK -> public.projects(id) ON DELETE CASCADE`
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE` (เติมอัตโนมัติโดย trigger `tasks_sync_workspace`)
   - `title`: `text NOT NULL`, `CHECK (char_length(title) BETWEEN 1 AND 200)`
   - `description`: `text NOT NULL DEFAULT ''`
   - `status`: `text NOT NULL DEFAULT 'todo'`, `CHECK (status IN ('todo', 'in_progress', 'done'))`
   - `priority`: `text NOT NULL DEFAULT 'medium'`, `CHECK (priority IN ('low', 'medium', 'high', 'critical'))`
   - `type`: `text NOT NULL DEFAULT 'other'`, `CHECK (type IN ('dev', 'design', 'test', 'other'))`
   - `assignee_id`: `uuid` (nullable), `FK -> public.user_profiles(id) ON DELETE SET NULL`
   - `due_date`: `date` (nullable)
   - `created_by`: `uuid` (nullable), `FK -> public.user_profiles(id) ON DELETE SET NULL`
   - `created_at`, `updated_at`: `timestamptz NOT NULL DEFAULT now()`
   - Indexes: `tasks_project_id_idx` on `(project_id)`, `tasks_workspace_id_idx` on `(workspace_id)`
6. **`public.workspace_invitations`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE`
   - `email`: `text NOT NULL`, `CHECK (position('@' IN email) > 1)`
   - `role`: `text NOT NULL DEFAULT 'member'`, `CHECK (role IN ('admin', 'member', 'viewer'))`
   - `invited_by`: `uuid` (nullable), `FK -> public.user_profiles(id) ON DELETE SET NULL`
   - `status`: `text NOT NULL DEFAULT 'pending'`, `CHECK (status IN ('pending', 'accepted', 'declined'))`
   - `created_at`: `timestamptz NOT NULL DEFAULT now()`
   - Indexes: UNIQUE partial `workspace_invitations_unique_pending` on `(workspace_id, lower(email)) WHERE status = 'pending'`, `workspace_invitations_email_idx` on `(lower(email))`
7. **`public.task_checklist_items`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `task_id`: `uuid NOT NULL`, `FK -> public.tasks(id) ON DELETE CASCADE`
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE` (เติมอัตโนมัติโดย trigger `task_checklist_items_sync_workspace`)
   - `content`: `text NOT NULL`, `CHECK (char_length(content) BETWEEN 1 AND 200)`
   - `is_done`: `boolean NOT NULL DEFAULT false`
   - `created_at`: `timestamptz NOT NULL DEFAULT now()`
   - Index: `task_checklist_items_task_id_idx` on `(task_id)`
8. **`public.task_comments`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `task_id`: `uuid NOT NULL`, `FK -> public.tasks(id) ON DELETE CASCADE`
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE` (เติมอัตโนมัติโดย trigger `task_comments_sync_workspace`)
   - `author_id`: `uuid NOT NULL`, `FK -> public.user_profiles(id) ON DELETE CASCADE`
   - `body`: `text NOT NULL`, `CHECK (char_length(body) BETWEEN 1 AND 2000)`
   - `created_at`: `timestamptz NOT NULL DEFAULT now()`
   - Index: `task_comments_task_id_idx` on `(task_id, created_at)`
9. **`public.chat_messages`**
   - `id`: `uuid PK DEFAULT gen_random_uuid()`
   - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE`
   - `user_id`: `uuid NOT NULL`, `FK -> public.user_profiles(id) ON DELETE CASCADE`
   - `body`: `text NOT NULL`, `CHECK (char_length(body) BETWEEN 1 AND 2000)`
   - `created_at`: `timestamptz NOT NULL DEFAULT now()`
   - `updated_at`: `timestamptz` (nullable, เพิ่มใน migration #17)
   - Index: `chat_messages_workspace_created_idx` on `(workspace_id, created_at)`
10. **`public.workspace_chat_settings`**
    - `workspace_id`: `uuid PK`, `FK -> public.workspaces(id) ON DELETE CASCADE`
    - `color`: `text NOT NULL DEFAULT '#2563eb'`, `CHECK (char_length(color) BETWEEN 1 AND 32)`
    - `updated_at`: `timestamptz NOT NULL DEFAULT now()`
11. **`public.invite_links`**
    - `id`: `uuid PK DEFAULT gen_random_uuid()`
    - `workspace_id`: `uuid NOT NULL`, `FK -> public.workspaces(id) ON DELETE CASCADE`
    - `token`: `text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', '')`
    - `role`: `text NOT NULL DEFAULT 'member'`, `CHECK (role IN ('admin', 'member', 'viewer'))`
    - `created_by`: `uuid` (nullable), `FK -> public.user_profiles(id) ON DELETE SET NULL`
    - `created_at`: `timestamptz NOT NULL DEFAULT now()`
    - Indexes: UNIQUE `(token)`, `invite_links_workspace_idx` on `(workspace_id)`
12. **`public.notifications`**
    - `id`: `uuid PK DEFAULT gen_random_uuid()`
    - `user_id`: `uuid NOT NULL`, `FK -> auth.users(id) ON DELETE CASCADE`
    - `type`: `text NOT NULL`, `CHECK (type IN ('task_assigned', 'task_comment', 'task_due_soon', 'task_overdue'))`
    - `task_id`: `uuid` (nullable), `FK -> public.tasks(id) ON DELETE CASCADE`
    - `workspace_id`: `uuid` (nullable), `FK -> public.workspaces(id) ON DELETE CASCADE`
    - `actor_id`: `uuid` (nullable), `FK -> auth.users(id) ON DELETE SET NULL`
    - `title`: `text NOT NULL`
    - `body`: `text NOT NULL DEFAULT ''`
    - `dedupe_key`: `text` (nullable)
    - `read_at`: `timestamptz` (nullable)
    - `created_at`: `timestamptz NOT NULL DEFAULT now()`
    - Indexes: `notifications_user_created_idx` on `(user_id, created_at DESC)`, UNIQUE partial `notifications_dedupe_idx` on `(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL`

### 7.3 RLS Matrix & Policies (ทุก Policy กำหนด `TO authenticated`)

| ตาราง | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `user_profiles` | `"user_profiles are viewable by authenticated users"`: `true` | ไม่มี (สร้างผ่าน trigger `on_auth_user_created`) | `"users can update their own profile"`: `id = auth.uid()` | ไม่มี (cascade จาก `auth.users`) |
| `workspaces` | `"members can view their workspaces"`: `workspace_role(id) is not null` | ไม่มี (ใช้ RPC `create_workspace()`) | `"owners can update their workspaces"`: `workspace_role(id) = 'owner'` | `"owners can delete their workspaces"`: `workspace_role(id) = 'owner'` |
| `workspace_members` | `"members can view membership of their workspaces"`: `workspace_role(workspace_id) is not null` | `"managers can add members"`: `owner`/`admin` และ `role <> 'owner'` | `"managers can update member roles"`: `owner`/`admin` และ `role <> 'owner'` | `"managers can remove members and members can leave"`: (`owner`/`admin` หรือ `user_id = auth.uid()`) และ `role <> 'owner'` |
| `projects` | `"members can view projects"`: `workspace_role(workspace_id) is not null` | `"managers can create projects"`: `owner`/`admin` และ `created_by = auth.uid()` | `"managers can update projects"`: `owner`/`admin` | `"managers can delete projects"`: `owner`/`admin` |
| `tasks` | `"members can view tasks"`: `workspace_role(workspace_id) is not null` | `"contributors can create tasks"`: `owner`/`admin`/`member` และ `created_by = auth.uid()` | `"managers edit any task, members their own"`: `owner`/`admin` หรือ (`member` และ `created_by = auth.uid()`) | `"managers can delete tasks"`: `owner`/`admin` |
| `workspace_invitations` | `"managers and invitees can view invitations"`: `owner`/`admin` หรือ `lower(email) = lower(auth.jwt() ->> 'email')` | `"managers can send invitations"`: `owner`/`admin` และ `invited_by = auth.uid()` และ `status = 'pending'` | ไม่มี (ใช้ RPC `accept_invitation` / `decline_invitation`) | `"managers can cancel invitations"`: `owner`/`admin` |
| `task_checklist_items` | `"members can view checklist items"`: `workspace_role(workspace_id) is not null` | `"task editors can add checklist items"`: `can_edit_task(task_id)` | `"task editors can update checklist items"`: `can_edit_task(task_id)` | `"task editors can delete checklist items"`: `can_edit_task(task_id)` |
| `task_comments` | `"members can view comments"`: `workspace_role(workspace_id) is not null` | `"contributors can add comments"`: `owner`/`admin`/`member` และ `author_id = auth.uid()` | ไม่มี | `"authors and managers can delete comments"`: `author_id = auth.uid()` หรือ `owner`/`admin` |
| `chat_messages` | `"members can read chat"`: `workspace_role(workspace_id) is not null` | `"members can send chat"`: `owner`/`admin`/`member` และ `user_id = auth.uid()` | `"authors can update chat"`: `user_id = auth.uid()` | `"authors and managers can delete chat"`: `user_id = auth.uid()` หรือ `owner`/`admin` |
| `workspace_chat_settings` | `"members can read chat settings"`: `workspace_role(workspace_id) is not null` | `"managers can set chat settings"`: `owner`/`admin` | `"managers can update chat settings"`: `owner`/`admin` | ไม่มี |
| `invite_links` | `"managers can view invite links"`: `owner`/`admin` | `"managers can create invite links"`: `owner`/`admin` และ `created_by = auth.uid()` | ไม่มี | `"managers can revoke invite links"`: `owner`/`admin` |
| `notifications` | `notifications_select_own`: `user_id = auth.uid()` | ไม่มี (สร้างจาก triggers & RPC `SECURITY DEFINER`) | `notifications_update_own`: `user_id = auth.uid()` | `notifications_delete_own`: `user_id = auth.uid()` |

### 7.4 SQL Functions & RPCs

| ชื่อฟังก์ชัน | Parameters & Return Type | Security / Volatility | ตรรกะสำคัญ |
|---|---|---|---|
| `public.workspace_role` | `(ws_id uuid) -> text` | `STABLE`, `SECURITY DEFINER`, `set search_path = public` | คืน `role` ของ `auth.uid()` จาก `workspace_members` ป้องกัน infinite RLS recursion |
| `public.create_workspace` | `(workspace_name text) -> uuid` | `SECURITY DEFINER`, `set search_path = public` | เช็ค `auth.uid() is not null`, insert `workspaces` และ insert `(new_id, auth.uid(), 'owner')` ลง `workspace_members` ใน transaction เดียว |
| `public.my_invitations` | `() -> table(id, workspace_id, workspace_name, role, created_at)` | `STABLE`, `SECURITY DEFINER`, `set search_path = public` | Join `workspace_invitations` + `workspaces` ที่ `status = 'pending'` และตรงกับ `lower(auth.jwt() ->> 'email')` |
| `public.accept_invitation` | `(invitation_id uuid) -> uuid` | `SECURITY DEFINER`, `set search_path = public` | ตรวจ email จาก JWT, insert `workspace_members` (`on conflict do nothing`), อัปเดต `status = 'accepted'`, คืน `workspace_id` |
| `public.decline_invitation` | `(invitation_id uuid) -> void` | `SECURITY DEFINER`, `set search_path = public` | อัปเดต `status = 'declined'` สำหรับคำเชิญที่ตรงกับ JWT email |
| `public.can_edit_task` | `(t_id uuid) -> boolean` | `STABLE`, `SECURITY DEFINER`, `set search_path = public` | `true` เมื่อเป็น `owner`/`admin` ของทีม หรือเป็น `member` ที่ `tasks.created_by = auth.uid()` |
| `public.invite_link_info` | `(link_token text) -> table(workspace_id, workspace_name, role, already_member)` | `STABLE`, `SECURITY DEFINER`, `set search_path = public` | อ่านข้อมูลลิงก์เชิญได้แม้ยังไม่ได้เป็นสมาชิกหรือยังไม่ล็อกอิน และเช็ค `already_member` ของ `auth.uid()` |
| `public.redeem_invite_link` | `(link_token text) -> uuid` | `SECURITY DEFINER`, `set search_path = public` | บังคับ `auth.uid() is not null`, insert `workspace_members` (`on conflict do nothing`), คืน `workspace_id` |
| `public.refresh_due_notifications` | `() -> void` | `SECURITY DEFINER`, `set search_path = public`, `grant execute to authenticated` | สร้าง notification `task_overdue` (`due_date < current_date`) หรือ `task_due_soon` (`<= current_date + 1`) สำหรับงานที่ไม่ใช่ `'done'` ของ `auth.uid()` โดยใช้ `dedupe_key` + `on conflict do nothing` |

### 7.5 Triggers & Trigger Functions

| Trigger Name | Table | Timing & Event | Trigger Function | หน้าที่ & Security |
|---|---|---|---|---|
| `on_auth_user_created` | `auth.users` | `AFTER INSERT` | `handle_new_user()` (`SECURITY DEFINER`) | สร้างแถว `user_profiles` อัตโนมัติจาก `raw_user_meta_data` (`full_name`/`name`, `avatar_url`) |
| `user_profiles_touch_updated_at` | `user_profiles` | `BEFORE UPDATE` | `touch_updated_at()` (invoker) | อัปเดต `new.updated_at = now()` |
| `workspaces_touch_updated_at` | `workspaces` | `BEFORE UPDATE` | `touch_updated_at()` | อัปเดต `updated_at` |
| `projects_touch_updated_at` | `projects` | `BEFORE UPDATE` | `touch_updated_at()` | อัปเดต `updated_at` |
| `tasks_touch_updated_at` | `tasks` | `BEFORE UPDATE` | `touch_updated_at()` | อัปเดต `updated_at` |
| `tasks_sync_workspace` | `tasks` | `BEFORE INSERT OR UPDATE OF project_id` | `tasks_sync_workspace()` (`SECURITY DEFINER`) | คัดลอก `workspace_id` จาก `projects` มา denormalize ไว้ที่ `tasks` |
| `enforce_tasks_rate_limit` | `tasks` | `BEFORE INSERT` | `check_tasks_rate_limit()` (`SECURITY DEFINER`, **ไม่มี `set search_path`**) | จำกัดสูงสุด 20 tasks/นาที ต่อ `created_by` (ERRCODE `'42900'`) |
| `tasks_notify_assigned` | `tasks` | `AFTER INSERT OR UPDATE OF assignee_id` | `notify_task_assigned()` (`SECURITY DEFINER`) | แจ้งเตือน `'task_assigned'` ให้ `assignee_id` เมื่อถูกมอบหมายงานโดยผู้อื่น (`assignee_id <> auth.uid()`) |
| `task_checklist_items_sync_workspace` | `task_checklist_items` | `BEFORE INSERT OR UPDATE OF task_id` | `checklist_sync_workspace()` (`SECURITY DEFINER`) | คัดลอก `workspace_id` จาก `tasks` |
| `task_comments_sync_workspace` | `task_comments` | `BEFORE INSERT` | `comment_sync_workspace()` (`SECURITY DEFINER`) | คัดลอก `workspace_id` จาก `tasks` |
| `enforce_task_comments_rate_limit` | `task_comments` | `BEFORE INSERT` | `check_task_comments_rate_limit()` (`SECURITY DEFINER`, **ไม่มี `set search_path`**) | จำกัดสูงสุด 20 comments/นาที ต่อ `author_id` (ERRCODE `'42900'`) |
| `task_comments_notify` | `task_comments` | `AFTER INSERT` | `notify_task_comment()` (`SECURITY DEFINER`) | แจ้งเตือน `'task_comment'` ไปยัง `assignee_id` และ `created_by` (ที่ไม่ใช่ `author_id`) พร้อมตัด `body` 140 ตัวอักษร |
| `enforce_chat_rate_limit` | `chat_messages` | `BEFORE INSERT` | `check_chat_rate_limit()` (`SECURITY DEFINER`, **ไม่มี `set search_path`**) | จำกัดสูงสุด 20 ข้อความ/นาที ต่อ `user_id` (ERRCODE `'42900'`) |
| `chat_messages_touch_updated_at` | `chat_messages` | `BEFORE UPDATE` | `touch_updated_at()` | อัปเดต `updated_at` เมื่อแก้ไขข้อความแชต |
| `workspace_chat_settings_touch_updated_at` | `workspace_chat_settings` | `BEFORE UPDATE` | `touch_updated_at()` | อัปเดต `updated_at` เมื่อเปลี่ยนสีแชต |

### 7.6 Storage Buckets & Realtime Publications

- **Storage Bucket `'avatars'`** (`20260705140000_avatars_storage.sql` + `20260811120100_secure_storage.sql`):
  - `public = true`, `file_size_limit = 2097152` (2MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']`
  - Policies บน `storage.objects`: SELECT สาธารณะทั้ง bucket; INSERT/UPDATE/DELETE (`to authenticated`) ต้องมีโฟลเดอร์แรกของ path เท่ากับ `auth.uid()::text` (`(storage.foldername(name))[1] = auth.uid()::text`) — ทั้งรูปโปรไฟล์และรูปใน `chat.vue` (`${myId}/chat/...`) จึงอัปโหลดลง bucket นี้ได้
- **Storage Bucket `'reports'`**:
  - ถูกใช้งานโดย `server/utils/reportsStorage.ts` เพื่อเก็บไฟล์ `index.json` **แต่ไม่มี SQL migration ใดสร้าง bucket นี้ไว้** ต้องสร้างไว้ใน Supabase Dashboard ล่วงหน้า
- **Supabase Realtime Publications (`supabase_realtime`)**:
  1. `public.chat_messages` (เพิ่มใน `20260706000000_team_chat.sql`)
  2. `public.notifications` (เพิ่มใน `20261112000000_notifications.sql`)

### 7.7 สรุปลำดับเวลา Migrations ทั้ง 20 ไฟล์ (`supabase/migrations/`)

1. `20260703000000_init_user_profiles.sql` — สร้าง `user_profiles`, `touch_updated_at()`, `handle_new_user()`, trigger `on_auth_user_created`
2. `20260704000000_workspaces.sql` — สร้าง `workspaces`, `workspace_members`, `workspace_role()`, `create_workspace()`
3. `20260704120000_projects_tasks.sql` — สร้าง `projects`, `tasks`, `tasks_sync_workspace()`
4. `20260704140000_workspace_invitations.sql` — สร้าง `workspace_invitations`, RPCs `my_invitations`, `accept_invitation`, `decline_invitation`
5. `20260704160000_theme_light_dark.sql` — จำกัด `preferred_theme` ให้เหลือเฉพาะ `('corporate-blue', 'dark-mode')`
6. `20260705000000_task_checklist.sql` — สร้าง `task_checklist_items`, `checklist_sync_workspace()`, `can_edit_task()`
7. `20260705120000_task_comments.sql` — สร้าง `task_comments`, `comment_sync_workspace()`
8. `20260705140000_avatars_storage.sql` — สร้าง public bucket `'avatars'` + 4 storage policies
9. `20260706000000_team_chat.sql` — สร้าง `chat_messages`, `workspace_chat_settings` + เพิ่มเข้า `supabase_realtime`
10. `20260706120000_task_type.sql` — เพิ่มคอลัมน์ `tasks.type` (`dev`/`design`/`test`/`other`)
11. `20260707000000_invite_links.sql` — สร้าง `invite_links`, RPCs `invite_link_info`, `redeem_invite_link`
12. `20260723000000_locale_spanish.sql` — เพิ่ม `'es'` ใน check constraint `preferred_language`
13. `20260811090000_chat_rate_limiting.sql` — เพิ่ม `check_chat_rate_limit()` (20 msgs/min)
14. `20260811120000_rate_limit_tasks_comments.sql` — เพิ่ม `check_tasks_rate_limit()` และ `check_task_comments_rate_limit()` (20/min)
15. `20260811120100_secure_storage.sql` — จำกัดขนาดไฟล์ bucket `'avatars'` เป็น 2MB และ 4 MIME types ภาพ
16. `20260928000000_remove_locale_spanish.sql` — ถอด `'es'` ออกจาก check constraint `preferred_language` กลับเป็น `('en', 'th', 'ja')`
17. `20261001140000_chat_edit.sql` — เพิ่ม `chat_messages.updated_at`, trigger `touch_updated_at`, และ UPDATE RLS policy
18. `20261002173600_add_line_user_id.sql` — เพิ่มคอลัมน์ `user_profiles.line_user_id`
19. `20261005000000_add_line_user_id.sql` — ไฟล์ซ้ำกับ #18 (`add column if not exists line_user_id text`)
20. `20261112000000_notifications.sql` — สร้าง `notifications`, triggers `notify_task_assigned` / `notify_task_comment`, RPC `refresh_due_notifications()`, เพิ่มเข้า `supabase_realtime`

---

## 8. เจาะลึก Server API และ Integrations (Keep-Alive Cron, LINE OAuth/Push/Webhook, Written Reports Storage)

### 8.1 Server Utilities (`server/utils/`)

- **`server/utils/line.ts`**:
  - ค่าคงที่: `TF_PRIMARY = '#0ea5e9'`, `LINE_GREEN = '#00B900'`
  - `httpsPost({ url, headers, body })`: ใช้ dynamic `import('node:https')` แทน `$fetch`/`undici` เพื่อหลีกเลี่ยงบั๊ก `undici` IPv6 DNS timeout บน Node.js บน Windows เมื่อยิง `api.line.me`; คำนวณ `Content-Length` ด้วย `Buffer.byteLength(opts.body)` (หมายเหตุ: ไม่ได้ตรวจ `res.statusCode` เพื่อ throw error)
  - `lineReply(token, replyToken, messages)` & `linePush(token, to, messages)`
  - `buildFlexBubble({ headerText, bodyContents, footerLabel?, footerUri? })` & `flexRow(label, value, valueColor?)`: ตัวสร้าง LINE Flex Message
- **`server/utils/reportsStorage.ts`**:
  - Export `interface WrittenReport` (`id`, `title`, `type: 'weekly' | 'daily' | 'project' | 'incident'`, `projectId`, `projectName`, `accomplishments`, `nextSteps`, `blockers`, `notes?`, `authorId`, `authorName`, `authorAvatar`, `createdAt`)
  - `getSupabaseCredentials()` อ่านจาก `process.env` แล้ว fallback ไป `useRuntimeConfig().public.supabase`
  - `getWrittenReports()`: `GET ${url}/storage/v1/object/reports/index.json` (คืน `[]` หากพังหรือไม่พบ)
  - `saveWrittenReports(reports)`: `PUT ${url}/storage/v1/object/reports/index.json` พร้อม header `'x-upsert': 'true'` (แบบ read-modify-write ไม่มี concurrency lock)

### 8.2 API Endpoints (`server/api/`)

| Method & Route | ไฟล์ | Auth Check | การทำงานและรายละเอียดสำคัญ | ข้อควรระวัง / Quirks |
|---|---|---|---|---|
| `GET /api/keep-alive` | `server/api/keep-alive.get.ts` | ไม่มี | ยิง `GET ${url}/rest/v1/user_profiles?select=id&limit=1` ด้วย anon key (ตั้งเวลาใน `vercel.json` `0 6 * * *`) | คืน `{ ok: true, reached: true, at }` แม้ query error |
| `GET /api/line/login` | `server/api/line/login.get.ts` | ไม่มี | สร้าง random `state`, เซ็ต cookie `line_auth_state` (`maxAge: 600`), redirect ไป `access.line.me/oauth2/v2.1/authorize` (`scope=profile openid`) | Import `getCookie` แต่ไม่ได้ใช้ |
| `GET /api/line/callback` | `server/api/line/callback.get.ts` | `serverSupabaseUser(event)` | แลก `code` เอา `id_token` จาก `api.line.me/oauth2/v2.1/token`, decode JWT payload เอา `sub`, แล้วอัปเดต `user_profiles.line_user_id` ด้วย `serverSupabaseClient(event)` | ไม่ได้เช็ค `query.state` เทียบ `line_auth_state` (ช่องโหว่ CSRF), ไม่ได้ตรวจลายเซ็น JWT, error redirect ไป `/profile?error=...` แต่สำเร็จ redirect ไป `/settings?line_connected=true` |
| `POST /api/line/notify` | `server/api/line/notify.post.ts` | **ไม่มี Auth** (ใช้ `serverSupabaseServiceRole`) | รับ `{ assigneeId, taskTitle, projectName, projectId }`, ค้น `user_profiles.line_user_id`, ส่ง LINE Push Flex Card | Hardcode `taskUrl` เป็น `http://localhost:3000/projects/${projectId}`; คืน HTTP 200 `{ error: ... }` เมื่อพลาด; import `TF_PRIMARY` แต่ไม่ได้ใช้ |
| `POST /api/line/webhook` | `server/api/line/webhook.post.ts` | **ไม่มี Auth** (ใช้ `serverSupabaseServiceRole`) | รับ `{ events }`, ถ้าข้อความมีคำว่า `'งาน'` หรือ `'task'` จะสร้าง Flex สรุปงานค้าง (`todo`, `in_progress`, งานครบกำหนดใน `0..3` วัน สูงสุด 3 ชิ้น) พร้อมปุ่มเปิด `origin` | ไม่ได้ตรวจ header `x-line-signature` (HMAC) |
| `GET /api/reports` | `server/api/reports/index.get.ts` | **ไม่มี Auth** | อ่าน `getWrittenReports()` แล้วเรียงตาม `createdAt` จากใหม่ไปเก่า | ใครก็เรียกอ่านรายงานได้หากรู้ endpoint |
| `POST /api/reports` | `server/api/reports/index.post.ts` | **ไม่มี Auth** | ตรวจ `title` และ `accomplishments` (400 หากว่าง), สร้าง `WrittenReport` (`crypto.randomUUID()`), prepend และบันทึกผ่าน `saveWrittenReports()` | เชื่อถือ `authorId`, `authorName`, `authorAvatar` จาก request body โดยตรง |
| `DELETE /api/reports/:id` | `server/api/reports/[id].delete.ts` | **ไม่มี Auth** | กรอง report ที่ `id` ตรงกันออกแล้วเขียนทับลง `reports/index.json` | ไม่มีตรวจสอบสิทธิ์ผู้ลบ; ลบ `id` ที่ไม่มีอยู่ก็ยังคืน `{ ok: true }` |

---

## 9. ระบบ Theming (`--tf-*` Token Contract), i18n (`en`/`th`/`ja`), Security (`nuxt-security`), Cross-file Invariants และ Unit Tests

### 9.1 CSS `--tf-*` Token Contract & Tailwind Mapping

ไฟล์ `app/assets/css/main.css` โหลด `_variables.css`, `corporate-blue.css`, และ `dark-mode.css` ก่อน `@tailwind base/components/utilities` โดยห้าม Component ใช้สี hex แบบ hardcode (ยกเว้นตัวเลือกสีแชต `CHAT_COLORS`)

ทั้ง 35 Tokens แบ่งเป็น 9 กลุ่มหลักดังนี้:

| กลุ่ม | Token Names (`--tf-*`) | Tailwind Map (`tailwind.config.ts`) | `corporate-blue` | `dark-mode` |
|---|---|---|---|---|
| **Surfaces (4)** | `--tf-color-bg`, `--tf-color-surface`, `--tf-color-surface-alt`, `--tf-color-border` | `bg`, `surface`, `surface-alt`, `border` | `#f8fafc`, `#ffffff`, `#f1f5f9`, `#e2e8f0` | `#0b1120`, `#131b2e`, `#1b2439`, `#263248` |
| **Text (3)** | `--tf-color-text`, `--tf-color-text-muted`, `--tf-color-text-inverse` | `text`, `text-muted`, `text-inverse` | `#0f172a`, `#64748b`, `#ffffff` | `#e2e8f0`, `#94a3b8`, `#0f172a` |
| **Brand (5)** | `--tf-color-primary`, `--tf-color-primary-hover`, `--tf-color-primary-fg`, `--tf-color-brand-accent`, `--tf-color-secondary` | `primary`, `primary-hover`, `primary-fg`, `brand-accent`, `secondary` | `#2563eb`, `#1d4ed8`, `#ffffff`, `#7c3aed`, `#64748b` | `#60a5fa`, `#93c5fd`, `#0b1120`, `#8b5cf6`, `#94a3b8` |
| **Semantic (4)** | `--tf-color-success`, `--tf-color-warning`, `--tf-color-danger`, `--tf-color-info` | `success`, `warning`, `danger`, `info` | `#16a34a`, `#d97706`, `#dc2626`, `#0891b2` | `#22c55e`, `#f59e0b`, `#f87171`, `#22d3ee` |
| **Status Buckets (2)** | `--tf-color-status-pending`, `--tf-color-status-duesoon` | *(ไม่ได้ map ใน tailwind, ใช้ผ่าน `var()`)* | `#eab308`, `#f97316` | `#facc15`, `#fb923c` |
| **Priority Tags (4)** | `--tf-color-priority-low`, `--tf-color-priority-medium`, `--tf-color-priority-high`, `--tf-color-priority-critical` | `priority-low`, `priority-medium`, `priority-high`, `priority-critical` | `#64748b`, `#2563eb`, `#d97706`, `#dc2626` | `#94a3b8`, `#60a5fa`, `#f59e0b`, `#f87171` |
| **Chrome (4)** | `--tf-color-navbar-bg`, `--tf-color-sidebar-bg`, `--tf-color-sidebar-text`, `--tf-color-sidebar-text-active` | `navbar-bg`, `sidebar-bg`, `sidebar-text`, `sidebar-text-active` | `#ffffff`, `#1f2f5c`, `#c3d0ec`, `#ffffff` | `#131b2e`, `#16265a`, `#a9c0ef`, `#ffffff` |
| **Elevation (3)** | `--tf-shadow-card`, `--tf-shadow-modal`, `--tf-shadow-glow` | `shadow-card`, `shadow-modal`, `shadow-glow` | rgba light | rgba dark |
| **Charts (6)** | `--tf-chart-series-1` .. `--tf-chart-series-6` | *(ไม่ได้ map ใน tailwind, ใช้ผ่าน `var()`)* | `#2563eb`, `#16a34a`, `#d97706`, `#9333ea`, `#0891b2`, `#dc2626` | `#60a5fa`, `#22c55e`, `#f59e0b`, `#c084fc`, `#22d3ee`, `#f87171` |

*หมายเหตุ*: `tailwind.config.ts` ใช้ helper `withAlpha(cssVar)` ด้วย `color-mix(in srgb, var(${cssVar}) calc(<alpha-value> * 100%), transparent)` ทำให้รองรับ opacity modifiers เช่น `bg-primary/10` ได้กับทุกสี

### 9.2 Internationalization (`i18n/locales/*.json`)

- รองรับ 3 ภาษา: `en.json` (495 leaf keys), `ja.json` (495 leaf keys), `th.json` (494 leaf keys — ไม่มี key `language.es` ที่ตกค้างอยู่ใน `en`/`ja`)
- `nuxt.config.ts` ใช้ `strategy: 'no_prefix'`, `defaultLocale: 'en'`, `langDir: '../i18n/locales'`
- **26 Top-Level Namespaces**: `common`, `dashboard`, `nav`, `overview`, `theme`, `language`, `auth`, `profile`, `workspace`, `project`, `task`, `taskStatus`, `taskPriority`, `taskType`, `chat`, `invite`, `role`, `validation`, `error`, `activity`, `members`, `reports`, `settings`, `calendar`, `notifications`, `search` (รวมกลุ่มคำแปลครบทุกหน้าและโมดูล)

### 9.3 Security (`nuxt-security`)

- ตั้งค่าใน `nuxt.config.ts` ภายใต้ `security`:
  - `rateLimiter`: `tokensPerInterval: 100`, `interval: 60000`, `throwError: true`
  - `headers.contentSecurityPolicy['img-src']`: `["'self'", 'data:', 'https://ieorzmqmqjqrbeqlzjqd.supabase.co', 'https://*.googleusercontent.com']`

### 9.4 Cross-File Invariants (ค่า Enum ที่ต้องแก้พร้อมกันทั้ง TS และ SQL)

1. **`WorkspaceRole`** (`app/utils/permissions.ts`) ↔ CHECK constraints ใน `workspaces.sql`, `workspace_invitations.sql`, `invite_links.sql` (คำเชิญและลิงก์เชิญห้ามกำหนด `owner`) และ `resolveCapabilities()` ต้องตรงกับ RLS ของ `tasks` และ `chat_messages`
2. **`TASK_STATUSES` & `TASK_PRIORITIES`** (`app/utils/tasks.ts`) ↔ CHECK constraints ใน `20260704120000_projects_tasks.sql` และชื่อ token `--tf-color-priority-*`
3. **`TASK_TYPES`** (`app/utils/tasks.ts`: `'dev' | 'design' | 'test' | 'other'`) ↔ CHECK constraint ใน `20260706120000_task_type.sql`
4. **`SUPPORTED_LOCALES`** (`app/composables/useLocalePreference.ts`) & `nuxt.config.ts` `i18n.locales` ↔ `20260928000000_remove_locale_spanish.sql` (`'en'`, `'th'`, `'ja'`)
5. **`THEMES`** (`app/composables/useTheme.ts`) & CSS files ↔ `20260704160000_theme_light_dark.sql` (`'corporate-blue'`, `'dark-mode'`)

### 9.5 Unit Tests (`tests/unit/*.spec.ts`)

ผลรัน `pnpm test` (`vitest run` v4.1.9, `happy-dom`) ผ่านครบ **4 ไฟล์ 21 test cases** (0 skipped):
- `tests/unit/checklist.spec.ts` (4 tests): ทดสอบ `checklistCompletionPct` (ว่าง, ยังไม่เสร็จเลย, เสร็จทั้งหมด, ปัดเศษ)
- `tests/unit/dates.spec.ts` (5 tests): ทดสอบ `getDueStatus` (`null`, เสร็จแล้ว, เกินกำหนด, ใกล้ครบกำหนดใน 3 วัน, upcoming) — *ยังไม่มี test*: `timeAgo`, `formatDate`, `formatDateTime`, `initials`, `calcPct`
- `tests/unit/permissions.spec.ts` (7 tests): ทดสอบ `resolveCapabilities` (`owner`, `viewer`, `member`, `manageChat` ทุก role) และ `canEditTask` (`admin`, `member` ของตัวเอง/คนอื่น, `viewer`) — *ยังไม่มี test*: `ROLE_BADGE_CLASSES` และ assertion ครบทุก field ของ `admin`
- `tests/unit/tasks.spec.ts` (5 tests): ทดสอบ `isTaskStatus`, `isTaskPriority`, `nextStatus`, `prevStatus`, `groupTasksByStatus` — *ยังไม่มี test*: `isTaskType`

---

## 10. ข้อควรระวังเชิงสถาปัตยกรรมและความคลาดเคลื่อนที่พบในโค้ดจริง (Architectural Gotchas & Discrepancies)

### 10.1 ความไม่ตรงกันระหว่าง `CLAUDE.md` กับซอร์สโค้ดจริง

1. **ภาษาสเปน (`es`)**: `CLAUDE.md` ระบุว่ารองรับ `en/th/ja/es` แต่โค้ดจริง (`nuxt.config.ts`, `useLocalePreference.ts`, `20260928000000_remove_locale_spanish.sql`) ถอด `es` ออกแล้ว เหลือเพียง `en`/`th`/`ja` (แต่ยังมี key `language.es` ตกค้างใน `en.json` และ `ja.json` ขณะที่ `th.json` ไม่มี)
2. **Server API & `.env.example`**: `CLAUDE.md` ระบุว่า `keep-alive.get.ts` เป็น route เดียวใน `server/api/` แต่โค้ดจริงมีถึง **8 endpoints** (เพิ่ม `line/*` 4 ตัว และ `reports/*` 3 ตัว) พร้อม `LINE_*` env vars ใน `nuxt.config.ts` ที่ไม่ได้จดไว้ใน `.env.example` หรือ `CLAUDE.md`
3. **ฟีเจอร์หลัง Phase 7**: `CLAUDE.md` เล่าถึงแค่ migration `20260707*` แต่มีอีก 9 migrations ตามมาจนถึง `20261112*` (Rate Limiting 20/min, Storage 2MB limit, Chat Edit `updateMessage`/`deleteMessage`, `line_user_id`, และ `notifications`) รวมถึงโมดูล `nuxt-security` และ `vite.server.allowedHosts: true`
4. **ขอบเขต Event ของ Chat Realtime**: `CLAUDE.md` บอกว่า `useChatStore.subscribe()` ฟังเฉพาะ `INSERT` แต่โค้ดจริงใน `app/stores/chat.ts` ฟัง `event: '*'` (ทั้ง INSERT, UPDATE และ DELETE)
5. **OS Dark Mode Fallback**: `CLAUDE.md` ระบุว่า fallback ระดับ browser/OS ใช้กับภาษาเท่านั้น แต่ทั้ง `app.vue` inline head script และ `useTheme().initFromStorage()` เช็ค `prefers-color-scheme: dark` เมื่อไม่มี `localStorage.tf_theme`

### 10.2 ความไม่ตรงกันใน Database & Types

6. **`app/types/database.types.ts` ขาดตาราง Chat**: ตาราง `chat_messages` และ `workspace_chat_settings` **ไม่มีอยู่ใน `database.types.ts`** และ `notifications.Relationships` เป็น `[]` ทั้งที่มี 4 FKs ใน SQL ส่วน `notifications.Update` อนุญาตแก้เฉพาะ `read_at` เท่านั้น
7. **SQL Rate Limit Functions ขาด `SET search_path`**: `check_chat_rate_limit()`, `check_tasks_rate_limit()` และ `check_task_comments_rate_limit()` ประกาศเป็น `SECURITY DEFINER` แต่ลืมใส่ `set search_path = public` (ต่างจาก RPC อื่นๆ)
8. **Migration ซ้ำซ้อน**: `20261002173600_add_line_user_id.sql` และ `20261005000000_add_line_user_id.sql` รันคำสั่งเดียวกันซ้ำ
9. **Bucket `'reports'` ไม่อยู่ใน Migrations**: `server/utils/reportsStorage.ts` อ่าน/เขียนที่ `reports/index.json` แต่ไม่มี migration สร้าง bucket `'reports'`

### 10.3 ความปลอดภัยและจุดบกพร่องใน Server API & Frontend

10. **LINE Notify Hardcode URL & ไร้ Auth**: `server/api/line/notify.post.ts` hardcode `taskUrl` เป็น `http://localhost:3000/projects/${projectId}` (แทนที่จะใช้ origin จริง), ใช้ `serverSupabaseServiceRole` โดยไม่เช็ค session ผู้เรียก, และ `TaskDetail.vue` `updateAssignee()` ไม่ได้เรียก endpoint นี้ (มีเพียง `projects/[id].vue` `createTask()` ที่เรียก)
11. **LINE Callback & Webhook Gaps**: `line/callback.get.ts` ไม่ได้ตรวจสอบ `query.state` กับ cookie `line_auth_state` (เสี่ยง CSRF), ไม่ตรวจ signature ของ `id_token`, และ error redirect ไป `/profile` แต่สำเร็จ redirect ไป `/settings`; ส่วน `line/webhook.post.ts` ไม่ได้ตรวจลายเซ็น `x-line-signature`
12. **Reports APIs ไร้ Auth**: `GET /api/reports`, `POST /api/reports`, `DELETE /api/reports/:id` ไม่มีตรวจ session ผู้ใช้, เชื่อใจ `authorId`/`authorName` จาก request body, และไม่มี lock เมื่อเขียนไฟล์ JSON พร้อมกัน
13. **บั๊กตัวแปรที่ไม่ได้ประกาศใน `app/pages/profile.vue`**: Template บรรทัด 149 ใช้ `initial` และบรรทัด 50/242 ใช้ `savedMsg` ซึ่งถูกลบออกจาก `<script setup>` ไปแล้วตอนย้ายมาใช้ `useToast()`
14. **โค้ดค้าง/ซ้ำซ้อนใน Frontend**:
    - `app/components/layout/GlobalSearch.vue` ถูกสร้างและแก้ไขไว้แต่ไม่ได้ mount ที่ใดเลย
    - `app/pages/overview.vue` redirect ไป `/` ทันที แต่ `useWorkspacesStore.fetchOverview()` ยังคงอยู่ใน `app/stores/workspaces.ts`
    - `<NuxtLoadingIndicator>` ถูกเรนเดอร์ซ้ำทั้งใน `app/app.vue` และใน `app/layouts/{default,auth}.vue`
    - **นิยาม "Due Soon" ไม่เท่ากัน**: `app/utils/dates.ts` (`getDueStatus`) ใช้ `DUE_SOON_DAYS = 3`, `notifications` SQL RPC ใช้ `current_date + 1` (1 วัน), แต่ `useWorkspacesStore.fetchOverview()` ใช้ช่วง 7 วัน

---

## 11. ขั้นตอนการไล่อ่านโค้ดแบบ Step-by-Step (Reverse Engineering Walkthrough)

หากต้องการทำความเข้าใจหรือแก้ไขระบบ TeamFlow อย่างเป็นระบบ ให้ไล่อ่านตามลำดับ 7 ขั้นตอนนี้:

1. **ขั้นที่ 1 — Config & Boundaries**: อ่าน `package.json` → `nuxt.config.ts` → `tailwind.config.ts` → `vitest.config.ts` → `vercel.json` เพื่อเข้าใจโมดูลที่เปิดใช้, CSP/rate-limit, `i18n`, และ `runtimeConfig`
2. **ขั้นที่ 2 — App Entry & Guards**: อ่าน `app/app.vue` → `app/middleware/auth.global.ts` → `app/layouts/{default,auth}.vue` → `app/plugins/*.client.ts` เพื่อเห็นลำดับ SSR vs Client Hydration, Theme FOUC guard, และลำดับความสำคัญของ Preferences (`DB > localStorage > OS/Browser > default`)
3. **ขั้นที่ 3 — Shared Pure Logic & State**: อ่าน `app/utils/*.ts` (กฎสิทธิ์และสถานะงานที่ unit test ครอบคลุม) → `app/composables/*.ts` (`useState` singletons) → `app/stores/{workspaces,chat}.ts` (จุดเชื่อมต่อ Supabase + Realtime)
4. **ขั้นที่ 4 — Database Contract & RLS**: ไล่อ่าน `supabase/migrations/*.sql` ตามลำดับเวลาควบคู่กับ `app/types/database.types.ts` โดยจับตาที่ `workspace_role()`, `can_edit_task()`, denormalized `workspace_id` triggers, และ `SECURITY DEFINER` RPCs
5. **ขั้นที่ 5 — Shell & Reusable Components**: อ่าน `app/components/layout/{AppSidebar,AppNavbar,NotificationsBell,ThemeSwitcher,LanguageSwitcher}.vue` → `app/components/{AppModal,AppSelect,AppDatePicker,AppToast,TaskDetail}.vue`
6. **ขั้นที่ 6 — Feature Pages**:
   - Auth & Onboarding: `login.vue`, `register.vue`, `confirm.vue`, `reset-password.vue`, `join/[token].vue`, `invitations.vue`
   - Core Work Management: `index.vue`, `workspaces/index.vue`, `workspaces/[id].vue`, `projects/index.vue`, `projects/[id].vue`, `tasks/[id].vue`
   - Collaboration & Analytics: `chat.vue`, `calendar.vue`, `activity.vue`, `members.vue`, `reports.vue`, `profile.vue`, `settings.vue`
7. **ขั้นที่ 7 — Server APIs & Verification**: อ่าน `server/utils/{line,reportsStorage}.ts` → `server/api/**` และรัน `pnpm test` เพื่อตรวจสอบ invariant ฝั่ง utility ทั้งหมดหลังแก้ไข
