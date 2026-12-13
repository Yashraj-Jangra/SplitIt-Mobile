# SplitIt Mobile Releases

Official release documentation and binaries for the SplitIt Mobile app.

---

## [v1.3.6] - 2026-12-13

> **Target OS**: Android 10+ (API 29+) (iOS IPA skipped for this release; workflow artifacts updated to `SplitIt-v1.3.6.ipa`)  
> **Build Number**: `12`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.3.6.apk`** | Android Release APK | `129.5 MB` (`135,832,717 bytes`) | `b9813727cb236cd0e5fad03a41023deb731af45e8eabe8ef38d7a32cfc720bd4` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.3.6.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.3.6.apk
```

### 🚀 Highlights & Changelog

- **Analytics, Settlements, Receipts & Expense Forms**:
  - Attributed personal spend to actual consumption (`yourOwed`) with open-window comparisons (`analysis/index.tsx`); fixed UPI zero-amount omission & return sync (`upi.ts`, `settlements/[id].tsx`, `settle/qr.tsx`, `settle/new.tsx`).
  - Hardened receipt scanner upload URLs & stack return, expense edit hydration, local note ordering, unsaved-change exit confirmation, and reconciled live split sublines in `SplitOptionsModal.tsx`.
- **Groups, Budgets, Home, Search, Charts & Pickers**:
  - Added uncached offline retry views, Leave Group flow, and fixed `'settlements'` filter typo across `groups/[id]/*`; fixed Day-31 budget rollover, future-month surplus illusions, `% of cap` bars, and allocation overflow warnings.
  - Migrated chart scrubbing to native RNGH `GestureDetector`, fixed 1-point timeline baselines, added quick month/year picking & 1D/7D range presets (`DatePickerModal`, `DateRangePickerModal`), prevented `BottomSheetModal` double opens, and virtualized full-history `UniversalSearchModal`.
- **AI, Notifications, Support, Auth, Accessibility & Core (`@splitit/core`)**:
  - Protected fenced code blocks and tight lists in `AiMarkdownView` with internal route deep-linking; added near-bottom scroll locking, Retry actions without burning session quota, and budget cache invalidation in `ai/chat.tsx` & `ai.service.ts`.
  - Added in-flight deduplication, serialized notification preference saves, `'closed'` ticket tab filtering fix, and offline retry UI; deferred cold-start notification routing until auth readiness (`app/_layout.tsx`), aligned 8-character password validation & autofill attributes, honored OS Reduce Motion (`QuantumLogo`, `OfflineBanner`), removed custom-scheme `autoVerify` from `app.json`, and refined keyword specificity, cent-precision history diffs, and local `YYYY-MM-DD` balance history parsing in `@splitit/core`.

---

## [v1.3.5] - 2026-12-07

> **Target OS**: Source release merged in PR #2 (`75dba89` / `af6469d`; standalone binary superseded by `v1.3.6`)  
> **Build Number**: `11`  
> **Package**: `com.splitit.app`

- Unified API headers & debounced HTTP 401 session expiry (`api-headers.ts`, `auth.service.ts`, `auth.context.tsx`).
- Removed offline fake-success mutations & mocks across group, settlement, support, notification, AI, and account deletion flows.
- Added $O(n \log n)$ largest-remainder split reconciliation, escaped category keyword regexes, safe local-day date bounds, Android UPI `<queries>` declarations, Reanimated skeleton loaders, and row-tap toggling across `Equally`/`By shares` split modes.

---

## [v1.3.4] - 2026-11-20

> **Target OS**: Android 10+ (API 29+) (iOS build skipped for this release)  
> **Build Number**: `10`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.3.4.apk`** | Android Release APK | `129.5 MB` (`135,756,549 bytes`) | `bb6933b2b9f0a231a55b550ed170d8d56397c49eedd62d2a9e5f4573e01283c7` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.3.4.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.3.4.apk
```

> *Note: Standalone iOS IPA compilation is skipped for v1.3.4 to prioritize the Android production release.*

### 🚀 Highlights & Changelog

#### 📷 Flagship Optical Receipt Camera & Vision Studio (`app/ai/scanner.tsx`)
- **Optical Vignetted Document Viewfinder**:
  - Dark vignette mask (`rgba(0, 0, 0, 0.60)`) centering focus exclusively on the document frame.
  - Precision L-shaped corner brackets (18px radius) tinted in theme accent with micro-HUD edge alignment ticks.
  - Hardware-accelerated dynamic laser scanning beam (`scanLineY` Reanimated worklet) sweeping continuously with soft drop-shadow and gradient glow trail.
  - Interactive tap-to-focus reticle with spring dampening (`focusScale` 1.35 → 1.0) and tactile haptic ticks.
  - Toggleable 3x3 rule-of-thirds composition grid (`Grid3x3`) and torch toggle (`Zap`/`ZapOff`).
  - Segmented floating zoom ladder (`1x`, `2x`) with haptic selection detents.
  - Flagship 82px mechanical shutter button with `PressableScale` active depression (0.88) and 90ms screen-wide optical flash overlay.
  - Left-flanked gallery photo import button (`ImageIcon`) and right-flanked camera facing toggle (`RotateCcw`).
  - Purged all legacy demo buttons ("Try Demo Cafe Bodega Receipt", "Demo" button) and mock handlers.
- **AI Vision Processing HUD**:
  - High-tech AI processing card with `QuantumSpinner`, dynamic multi-stage progression tracker, and animated progress bar.
- **Executive Vision Review & Inspection Studio**:
  - Emerald status badge and 99.4% confidence shield verification pill.
  - High-resolution captured receipt thumbnail preview.
  - Inline editable Merchant/Title input with pencil indicator.
  - Financial amount spotlight showing detected total with currency symbol and tax notation.
  - AI category pill with master category breadcrumb.
  - Dual action buttons: "Retake" and high-contrast "Use in Expense" directly pre-filling `/expenses/new` with the image URI.
- **Executive Permission Screen**:
  - Obsidian canvas with dual-ring glowing camera aperture graphic, 3-point feature checklist, "Enable Camera Access" primary CTA, and "Choose from Photos" secondary action.

#### 🌐 In-App Update Engine & Direct Release Navigation
- Integrated `expo-application` for runtime package version verification.
- Automatic cache invalidation and version comparison checks to eliminate stale update popups.
- In-app update modal switches to "You're Up to Date" when on the latest version and suppresses download CTA.
- Direct GitHub repository and releases links across Profile, Preferences, and About screens.

#### ⚡ Sliding Group Tab Transitions & Interactive Predictive Back
- Hardware-accelerated 2-window sliding stage architecture across group tabs in `app/groups/[id]/index.tsx`.
- Horizontal swipe gestures (`Gesture.Pan()`) between tabs with directional slop guards releasing vertical gestures to the parent `ScrollView`.
- Native Android 14/15 Predictive Back real-time window tracking in `MainActivity.kt` and `InteractiveSwipeBack.tsx`.
- Continuous ribbon calendar with sleek range highlight, date chip indicators, and no-overflow bottom action buttons in `AnalyticsDateFilterModal.tsx`.

---

## [v1.3.3] - 2026-11-18

> **Target OS**: Android 10+ (API 29+) & iOS 15+  
> **Build Number**: `9`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.3.3.apk`** | Android Release APK | `129.4 MB` (`135,729,605 bytes`) | `74d9dd279f50894a1c4ca86bf800aab49214c3dbf749aaeedc904722cf413994` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.3.3.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.3.3.apk
```

---

### 🚀 Highlights & Changelog

#### ✨ Animation Modernization & Predictive Back Gestures
- **Native Android 14/15 Predictive Back**:
  - Platform-adaptive stack transitions in `app/_layout.tsx` enabling native Predictive Back (`android:enableOnBackInvokedCallback="true"`).
  - Progressive edge swipe scaling, 28dp rounded corners, elevation shadows, and underlying screen reveal.
- **Hardware-Accelerated Spring Physics (`PressableScale`)**:
  - Reanimated 4 UI-thread worklets (`useSharedValue` + `withSpring`) for tactile touch depression (`activeScale: 0.97`).
  - Integrated across Group Cards, Home Action Dock, Group Pebbles, and Activity transaction rows.
- **UI-Thread Tab & Modal Worklets**:
  - Reanimated 4 worklets for Group Detail Tabs sliding pill, content slide/fade, and Add Expense FAB.
  - Reanimated UI-thread springs in `SplitOptionsModal.tsx`, `PayerSelectModal.tsx`, and `OfflineBanner.tsx`.

#### 🛡️ State-Aware Safe Back Navigation & Notification Deduplication
- **Deduplication Engine**:
  - 4000ms unique identifier deduplication window in `src/services/notification.service.ts` to prevent duplicate notification click dispatches.
  - Active route duplicate suppression via `navigateFromNotification` in `app/_layout.tsx`.
- **State-Aware Safe Back Hook (`useSafeBack`)**:
  - Checked back navigation with fallback routes and Android hardware back button synchronization.
  - 600ms card navigation lock across Home, Groups, and Activity screens.

#### 🎨 Visual & Layout Polishing
- Harmonized top/bottom padding and eliminated ghost vertical offset in `KeyboardStickyBottomBar`.
- Vertical page scroll-locking during horizontal timeline scrub and donut chart interaction across Analytics.
- Open editorial two-tier header and hardware-accelerated `ReanimatedSwipeable` swipe-to-read gesture on Notifications page.

---

## [v1.3.2] - 2026-10-31

> **Target OS**: Android 10+ (API 29+) & iOS 15+  
> **Build Number**: `8`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.3.2.apk`** | Android Release APK | `129.4 MB` (`135,712,465 bytes`) | `fef3ce0939547a3bd4f0a409233e7cb4300b547a7e0ff5ebb765349f99ac0da8` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.3.2.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.3.2.apk
```

---

### 🚀 Highlights & Changelog

#### 🎨 In-App Update UI Overhaul & Open Editorial Layout
- **Abolished Card Soup & Div Nesting**:
  - Eliminated boxed card containers (`headerCard`, `securityTrustCard`, `guaranteeBox`, `trustHeroCard`, `stepsCard`) in favor of an open editorial layout.
  - Enforced width parity (`paddingHorizontal: 0` inside modal content) restoring 25-30% of usable mobile viewport width.
  - Replaced boxed step cards with an open vertical timeline using circular status nodes and continuous hairline stem lines.
- **Banished Magic Sparkles from Updates**:
  - Replaced `Sparkles` with purposeful `ArrowUpCircle` across all software update entrypoints (`HomeScreen` update banner, `UpdateModal` version pills, `AboutScreen`, `PreferencesScreen`, and `ProfileScreen`).
- **Modal Locking & Zero-Residue Cancellation**:
  - Added `dismissible={false}` locking during active downloads and package installer handover: intercepts swipe gestures, backdrop taps, and Android back button to prevent accidental termination.
  - Fixed download abort race condition via `isCancelledRef` to prevent error alerts on deliberate cancellation.
  - Aggressive immediate cache purge ensuring 0 leftover APK chunks on cancel.
- **Architectural Rules Standardized**:
  - Codified Section 6 in `design.md` and `.agents/rules/theming.md` covering modal width parity, no-div layout, stem-line timelines, zero marketing fluff, and semantic icon discipline.

---

## [v1.3.1] - 2026-10-31

> **Target OS**: Android 10+ (API 29+) & iOS 15+  
> **Build Number**: `7`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.3.1.apk`** | Android Release APK | `129.4 MB` (`135,717,181 bytes`) | `364748372734be9a17470bbacbcf8560551e15b870af6b724fd55b8776762c80` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.3.1.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.3.1.apk
```

---

### 🚀 Highlights & Changelog

#### 🔔 Self-Hosted Direct Firebase Cloud Messaging (FCM HTTP v1) Engine
- **Direct FCM Push Infrastructure**: Migrated entirely from Expo push servers to direct native Google FCM HTTP v1 dispatch for instant, guaranteed background and locked-screen delivery.
- **Native Device Token Acquisition**: Direct integration with Google Play Services via `Notifications.getDevicePushTokenAsync()`.
- **System Notification Channel Routing**: Full support for Android 8.0 through Android 15 categorized notification channels (`expenses`, `settlements`, `reminders`, `budgets`, `groups`, `announcements`) with `#00C4CC` cyan theme tinting.
- **Google Services Plugin Integration**: Native `google-services.json` registered in `app.json` and compiled with the official Gradle Google Services plugin.

#### 🧹 Poller Pruning & Memory Optimization
- **Eliminated Obsolete Polling Infrastructure**: Completely removed `expo-background-fetch`, `expo-task-manager`, 10-second active interval poller, and 500-ID alert history cache.
- **Clean Lifecycle**: Decoupled push delivery from app foreground/background state.

---

## [v1.3.0] - 2026-10-31

> **Target OS**: Android 10+ (API 29+) & iOS 15+  
> **Build Number**: `6`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.3.0.apk`** | Android Release APK | `129.5 MB` (`135,753,929 bytes`) | `3d6d3330dc39adf82c19c38463b18629d06997a63d1c703728fb94ae863df44a` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.3.0.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.3.0.apk
```

---

### 🚀 Highlights & Changelog

#### 🔄 In-App Direct Release Updates via GitHub API
- **Live GitHub Releases Integration**: Direct background and manual checking against GitHub Releases API (`https://api.github.com/repos/Yashraj-Jangra/SplitIt-Mobile/releases/latest`) with semver comparator and 4-hour `AsyncStorage` caching.
- **Native Android APK Installer**: Downloads and executes the native Android Package Installer using `REQUEST_INSTALL_PACKAGES` permission via `expo-file-system/legacy` and `expo-intent-launcher`.
- **Live Progress & Streaming Stats**: Animated bottom-sheet download progress with downloaded MB / total MB and percentage indicators.
- **Fallback Browser Channel**: 1-tap fallback link to download directly from the official web browser release page.

#### 🛡️ Interactive User Trust & Install Permission Architecture
- **Proactive Trust Education**: Intercepts the first-time update flow before Android's system "Unknown Apps" security alert can startle the user.
- **Security & Transparency Badges**: Highlights Verified GitHub Release (`Yashraj-Jangra/SplitIt-Mobile`), cryptographic keystore signature verification, and zero storage residue guarantee.
- **Step-by-Step Interactive Walkthrough**: Educates the user on why Android asks for permission, with a 3-step numbered guide.
- **Direct Android Settings Deep-Link**: Launches `IntentLauncher.ActivityAction.MANAGE_UNKNOWN_APP_SOURCES` targeting `package:com.splitit.app` directly.
- **Seamless AppState Resume Re-trigger**: Detects when the user toggles the switch and presses Back to return to SplitIt, automatically launching the download & package installer without friction.
- **Error Recovery Assistance**: If installation is cancelled or blocked, displays an actionable "Open Install Permissions" recovery button.

#### 🧹 4-Tier Zero-Residue Storage Lifecycle Guarantee
- **Clean Slate Guarantee**: Guarantees no residual `.apk` chunks or orphaned files are left on user devices:
  1. *Tier 1 (Pre-Download)*: Completely purges `${FileSystem.cacheDirectory}updates/` before starting a new download.
  2. *Tier 2 (Abort / Error)*: Purges temporary update folder immediately upon user cancellation or download failure in `catch`/`finally`.
  3. *Tier 3 (Post-Intent)*: Purges temporary APK immediately once Android Package Installer intent resolves, plus a 60-second background watchdog timer.
  4. *Tier 4 (Cold-Start Sweep)*: Mounted in `useAppSync.ts` to sweep any potential orphaned residue every time app is launched.

#### ⚙️ Settings, Preferences & Dashboard Alignment
- **About SplitIt Screen**: Dedicated "SOFTWARE UPDATES" card with "Check Now" button, real-time status feedback, and dynamic build metadata (`Version 1.3.0 (Build 6)`).
- **Settings / Profile Screen**: "Check for Updates" action row in Settings under Support & Legal with live feedback alerts.
- **Preferences Screen**: Added "SYSTEM & UPDATES" settings section with one-tap update check.
- **Home Dashboard**: Non-intrusive release alert banner prompting users to review and install whenever a new release is available.

---

## [v1.2.1] - 2026-10-31

> **Target OS**: Android 10+ (API 29+) & iOS 15+  
> **Build Number**: `5`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.2.1.apk`** | Android Release APK | `129.4 MB` (`135,676,597 bytes`) | `8dbd00fcd52f1aa150472598767c026d496848cd39b030eef9cd20e2d82fabd8` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.2.1.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.2.1.apk
```

---

### 🚀 Highlights & Changelog

#### 🔄 Automatic Cross-Screen Data Revalidation & SWR Architecture
- **Stale-While-Revalidate (SWR) Engine**: Replaced rigid 45-second cache locks across core tabs (`HomeScreen`, `GroupsScreen`, `ActivityScreen`) with high-performance Stale-While-Revalidate (SWR) background revalidation with a lightweight 2.5-second cooldown.
- **Zero-Flicker Screen Navigation**: Instant 0ms cached rendering on back navigation and tab switching without blank screens or full-screen skeleton spinners, seamlessly updating UI when fresh server data arrives.
- **Real-Time Cross-Screen Event Bus**: Subscribed `ExpenseDetailScreen`, `SettlementDetailScreen`, and `GroupDetailScreen` to real-time data events, immediately updating transaction breakdown trees, audit logs, and balances upon any user mutation.

#### ⚡ Centralized AppState Lifecycle & Network Recovery Sync
- **App Foreground / Unlock Revalidation (`useAppSync`)**: Automatically catches up and refreshes active view data whenever the application is resumed, brought to foreground, or unlocked from sleep (`AppState: 'active'`).
- **Offline-to-Online Recovery Catch-up**: Listens to `NetInfo` connectivity transitions and triggers silent background synchronization the moment network connectivity is restored.
- **Live Sync & Push Dispatch Reactivity**: Paired incoming push notification catches with active screen revalidation.

#### 📋 Group Activity Stream & Audit Logs Synchronization
- **Real-Time Feed & Logs Alignment**: Synchronized Group Detail **Activity** tab (expenses/settlements stream) and **Logs** tab (`GroupHistoryTab`) to auto-refresh upon actions, tab changes, and pull-to-refresh.
- **Audit Restoration & Deletion Events**: Dispatches typed events when restoring deleted expenses or settlements and deleting audit events.

#### 🛡️ Multi-Tier Cache Invalidation Consistency
- **Unified Cache Eviction**: Purges both in-memory maps and disk storage (`AsyncStorage`) keys (`STORAGE_KEYS.GROUP_DETAIL`, `STORAGE_KEYS.USER_TRANSACTIONS`, `STORAGE_KEYS.USER_SETTLEMENTS`) across `expenseService`, `groupService`, and `settlementService`.
- **Comment Persistence & Scoping**: Fixed local comment updates to persist offline details and emit cross-screen events.

---

## [v1.2.0] - 2026-10-30

> **Target OS**: Android 10+ (API 29+) & iOS 15+  
> **Build Number**: `4`  
> **Package**: `com.splitit.app`

### 📦 Artifacts & Downloads

| File | Type | Size | SHA256 Checksum |
| :--- | :--- | :--- | :--- |
| **`SplitIt-v1.2.0.apk`** | Android Release APK | `129.4 MB` (`135,671,901 bytes`) | `7cd7a6bc36c2a3fe1994afe6f2380e5c64db8279b1142d98e59f91b92fc3f0aa` |

```bash
# Verify checksum on Windows (PowerShell)
Get-FileHash -Algorithm SHA256 .\SplitIt-v1.2.0.apk

# Verify checksum on Linux / macOS
sha256sum SplitIt-v1.2.0.apk
```

---

### 🚀 Highlights & Changelog

#### 🛡️ Background Push Notification Architecture & WorkManager Integration
- **Native WorkManager Background Fetch**: Integrated `expo-background-fetch` and `expo-task-manager` (`SPLITIT_BACKGROUND_NOTIFICATION_SYNC`) configured with `stopOnTerminate: false` and `startOnBoot: true`, enabling the Android OS Job Scheduler to periodically poll for and present unread notification alerts even when the application is completely killed or after device reboots.
- **Persistent Storage Alert Deduplication**: Backed alerted notification IDs in persistent `AsyncStorage` (`@splitit:alerted_notification_ids`, rolling 500-ID window), eliminating duplicate alert sounds while ensuring notifications arriving while closed or sleeping are never swallowed or lost.
- **Multi-Trigger Instant Catch-up**: Paired background fetch with immediate `AppState: 'active'` resume listener and `NetInfo` network reconnection hooks, guaranteeing zero delay when unlocking the phone or regaining cellular/Wi-Fi coverage.
- **High-Priority Expo Dispatch & Auto-Pruning**: Configured backend Expo dispatch with `priority: 'high'` and `ttl: 86400` to penetrate Android Doze mode, paired with automatic pruning of obsolete tokens on `DeviceNotRegistered` responses.

#### ✨ Real-Time Push Notification Engine & Live Sync Presenter
- **Live On-Device Poller & Presenter**: Implemented continuous background sync (`startLiveSync`) with 12s polling and immediate `AppState` active listener for instantaneous notification detection.
- **Categorized Android Channels**: Routed system alerts across 7 high-importance Android system channels (`expenses`, `settlements`, `reminders`, `budgets`, `groups`, `announcements`, `default`) with custom vibration, sound, and notification badge dots.
- **Cold-Start Routing**: Seamlessly deep-links directly into targeted circular groups, expenses, and settlements when clicking notifications while the app was closed.
- **Standalone Expo Token Fix**: Resolved `ERR_NOTIFICATIONS_NO_EXPERIENCE_ID` by binding explicit EAS project ID and registering push tokens directly with the remote backend.

#### 🎨 Flagship AST Markdown Rendering System
- **Structured Financial Markdown**: Custom recursive AST Markdown renderer (`AiMarkdownView`) engineered for financial breakdown cards, bold highlights, blockquotes, and nested ordered/unordered lists.
- **Synchronized Column Financial Tables**: Responsive horizontally scrollable tables with dynamic column width alignment across debts and split breakdowns.
- **Interactive Checklist Blocks**: Native emerald task checklist format for group budget items and pending settlements.

#### 🤖 AI Financial Assistant Experience & Session Persistence
- **Spatial Bottom-Sheet Modal**: Upgraded animation from horizontal sliding to native vertical bottom-to-top presentation (`slide_from_bottom`) with intuitive drag-to-dismiss gesture matching web parity.
- **Cross-Navigation Session Memory**: Preserves user conversation history across screens and back-navigation until manually reset or reaching the cap.
- **30-Message Session Limit**: Enforced hard 30-message user chat limit (`MAX_USER_CHATS = 30`) with live counter pill (`X/30`), contextual limit warning card, and one-tap session reset.
- **In-Bubble Shining Thinking State**: Animated gradient wave shimmer directly inside the AI response bubble reflecting reasoning progress without layout shifts.

#### ⌨️ Native Hardware-Synchronized Keyboard Handling
- **React Native Keyboard Controller**: Integrated Software Mansion's `react-native-keyboard-controller`, completely eliminating Android keyboard flicker, modal jumps, and input obscuring at 120fps.
- **Zero Bottom Clearance Collisions**: Adjusted safe area offsets and scroll padding in `Add Expense` modal for effortless input focusing.

#### 🔔 Notifications Center Polish
- **Zero Transparency Gesture Leaks**: Replaced translucent row backgrounds with solid matte charcoal `#18191E`, preventing underlying "Mark Read" triggers from bleeding through during touch or swipe.
- **Unified Single Swipe**: Clean right-to-left swipe-to-read gesture; removed redundant inline checkmark icons and bypassed gesture listeners on read items.
- **Reclaimed Header Space**: Removed unnecessary push banners and clutter for an edge-to-edge minimalist dark aesthetic.

#### ⚡ 120Hz Hardware Acceleration & Tab Performance
- **Progressive Activity Feed Virtualization**: Migrated group activity streams to progressive `FlatList` windowing, reducing initial group load time by 75%.
- **Screen Decoupling & Query Caching**: Enabled `freezeOnBlur` on non-active tabs with 45-second stale time query deduplication to prevent redundant re-renders and network fetches.
- **Manifest Hardware Acceleration**: Enabled `hardwareAccelerated="true"` and `largeHeap="true"` in Android Manifest for butter-smooth 120Hz rendering on high-refresh-rate displays.

---

### 📲 Installation Guide

1. Download **`SplitIt-v1.2.0.apk`** from repository root or GitHub Releases.
2. If prompted on Android, allow *“Install from unknown sources”* for your browser or file manager.
3. Tap the file to install or update from previous versions (`v1.1.1` or `v1.1.0`). All local data and sessions will be preserved.

