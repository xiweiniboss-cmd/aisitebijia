---
name: 可乐AI比价
description: AI subscription price comparison and source collection tool.
colors:
  ink: "#202829"
  text: "#2d3435"
  text-muted: "#5a6061"
  background: "#f9f9f9"
  surface: "#f2f4f4"
  surface-selected: "#dde4e5"
  surface-hover: "#ebeeef"
  border-muted: "#adb3b4"
  white-tinted: "#f8f8f8"
  success-bg: "#e8f3ec"
  success-text: "#2f7a4b"
  warning-bg: "#fff7e8"
  warning-text: "#7a541b"
  info-bg: "#eef3f8"
  info-text: "#47657a"
  danger-bg: "#fbe9e7"
  danger-text: "#9b3328"
  brand-green: "#45bf78"
typography:
  display:
    fontFamily: "Noto Serif SC, Songti SC, SimSun, Georgia, serif"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "0"
  title:
    fontFamily: "Manrope, PingFang SC, Microsoft YaHei, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "0"
  body:
    fontFamily: "Manrope, PingFang SC, Microsoft YaHei, Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.7
    letterSpacing: "0"
  label:
    fontFamily: "Manrope, PingFang SC, Microsoft YaHei, Arial, sans-serif"
    fontSize: "0.68rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.14em"
rounded:
  sm: "8px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.text}"
    textColor: "{colors.white-tinted}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  button-soft:
    backgroundColor: "{colors.surface-selected}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  chip-selected:
    backgroundColor: "{colors.surface-selected}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    padding: "10px 16px"
  input-pill:
    backgroundColor: "#ffffff"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "44px"
---

# Design System: 可乐AI比价

## 1. Overview

**Creative North Star: "The Price Desk"**

可乐AI比价 should feel like a calm comparison desk for noisy AI subscription markets. The interface has a restrained editorial surface, but its real job is operational: scan, compare, verify, and move quickly to the original source.

Public comparison pages use midnight blue surfaces, a mint accent for available prices and actions, and compact sans-serif controls. The light palette below applies to the administration interface.

This system rejects marketing-site composition, decorative AI motifs, heavy gradients, and ambiguous trust badges. Data should look specific, current, and easy to challenge.

**Key Characteristics:**
- Default to product cards and respect explicit table links with `view=table`.
- Rounded pill controls for search, filters, tabs, and primary actions.
- Soft green and red status chips, always paired with explicit text.
- Brand icons for platforms and source context.
- Limit rotation to the interactive product. Keep comparison rows stable.

## 2. Colors

The palette is a restrained warm-gray product system with one fresh green brand accent and semantic colors for inventory and review states.

### Primary

- **Ink Black-Green** (`#202829`): Logo text, headings, table emphasis, and primary text moments.
- **Working Charcoal** (`#2d3435`): Primary buttons, body foreground, and control text.
- **Radar Green** (`#45bf78`): Positive accents on light surfaces. Use sparingly.

### Secondary

- **Muted Slate** (`#5a6061`): Secondary labels, timestamps, helper text, and inactive controls.
- **Panel Mist** (`#f2f4f4`): Sticky platform nav, table headers, metric tiles, and subtle grouped panels.
- **Selected Mist** (`#dde4e5`): Active platform tabs and selected soft controls.

### Neutral

- **Page White-Gray** (`#f9f9f9`): Main page background.
- **Tinted White** (`#f8f8f8`): Primary button text on dark controls.
- **Border Fog** (`#adb3b4`): Low-opacity rings, dividers, and stable container boundaries.

### Semantic

- **Available Green** (`#e8f3ec` / `#2f7a4b`): In-stock counts, available status chips, positive probe results.
- **Out-of-stock Red** (`#fbe9e7` / `#9b3328`): Out-of-stock chips and unavailable row emphasis.
- **Warning Amber** (`#fff7e8` / `#7a541b`): Parse warnings, caveats, and non-blocking attention.
- **Info Blue** (`#eef3f8` / `#47657a`): Neutral system information and secondary status.

### Named Rules

**The Status Text Rule.** Green and red never stand alone. Every inventory indicator must say "有货" or "缺货".

**The Accent Scarcity Rule.** Radar Green belongs to brand signal and success state emphasis. It should not become decorative page chrome.

## 3. Typography

**Display Font:** Noto Serif SC with Songti SC, SimSun, Georgia fallback.
**Body Font:** Manrope with PingFang SC, Microsoft YaHei, Arial fallback.
**Label/Mono Font:** SFMono-Regular, Consolas, Liberation Mono for code-like snippets.

Use the sans-serif stack throughout public comparison pages, including the hero. Align prices with tabular numbers.

### Hierarchy

- **Display** (600-800, 2.25rem to 3rem, 1.12 line-height): Page titles on light surfaces.
- **Headline** (600, 1.5rem to 1.875rem, 1.2 line-height): Section titles and empty states.
- **Title** (700, 1rem, 1.35 line-height): Product names, source names, and important row labels.
- **Body** (400-500, 0.875rem, 1.7 line-height): Summaries, helper text, admin explanations, and row metadata.
- **Label** (600, 0.68rem, 0.14em tracking): Table heads, metric labels, and compact metadata where uppercase styling is already used.

### Named Rules

**The Data Sans Rule.** Tables, form labels, buttons, filters, and prices use the sans stack. Reserve serif for headings on light administration pages.

## 4. Elevation

The system uses tonal layering first and shadows second. Most surfaces are flat with light rings or borders. Shadows appear on major comparison containers, cards, and floating submit dialogs to separate working layers without making the interface feel glossy.

### Shadow Vocabulary for Light Surfaces

- **Soft Table Lift** (`0 20px 55px rgba(45,52,53,0.045)`): Main comparison tables and product cards.
- **Control Lift** (`0 16px 45px rgba(45,52,53,0.05)`): Search input and selected segmented controls.
- **Dialog Lift** (`0 30px 80px rgba(45,52,53,0.18)`): Modal submit flow only.

### Named Rules

**The Flat Table Rule.** Data rows should not float individually. Use dividers, row hover, and a shared container.

## 5. Components

### Buttons

Use dark text on mint for search and channel submissions. Keep links to
quotes separate from the card grip. Give all controls a visible focus ring.
Use compact rectangular buttons for administrative actions.

### Chips

- **Style:** Full pills with soft semantic backgrounds and compact bold text.
- **State:** Selected platform tabs use a mint outline and tinted fill. Inventory chips use Available Green or Out-of-stock Red.
- **Rule:** Chips are labels or filters, not explanations. Keep copy short.

### Cards / Containers

Use dark panels with rounded corners and a subtle blue border. Reserve depth and moving reflections for the central product. Keep administrative panels light.

- **Internal Padding:** 16px for compact admin panels, 24px for public cards, 40px only for major page rhythm.

### Inputs / Fields

- **Style:** Public controls use dark translucent fills and light borders. Admin inputs are rectangular for density and clearer form alignment.
- **Focus:** Use mint on dark surfaces. Do not rely on color alone for errors.
- **Error / Disabled:** Error surfaces use red-tinted background and explicit message copy.

### Navigation

- **Public:** Keep the logo header sticky and allow horizontal scrolling within the platform navigation.
- **Admin:** Tab strip with count badges and clear active state.
- **Mobile:** Keep controls compact; keep platform tabs horizontally scrollable.

### Tables

- **Header:** Use a slightly lighter header above the dark rows and keep column widths stable.
- **Rows:** Divider-separated with hover tint. Unavailable rows may use a light red-tinted background.
- **Actions:** Use compact links for row-level "查看" or purchase actions.

## 6. Do's and Don'ts

Do show the lowest available price in list views.

Do expose source name, original product title, status, update time, and purchase link in detail views.

Do use official platform logos where available for ChatGPT, Claude, Gemini, Grok, Google, API/CDK, and email categories.

Do keep stock state to "有货" and "缺货" unless the product requirement changes.

Do make admin review actions explicit: try collect, approve and import, merge existing source, or add collector todo.

Don't show out-of-stock prices as the usable lowest price.

Don't use broad credibility scores, vague confidence labels, or multi-layer status jargon.

Don't make manual price entry feel like the default workflow.

Keep the home page search and selected price visible alongside the product showcase.

Don't let filters, labels, or buttons resize unpredictably when Chinese text is longer than expected.

## 7. Product showcase and comparison

![Home page with the local sample catalog](docs/assets/kele-home.webp)

Use the same mint C icon in the header and browser tab. Public pages use a
`#070e18` base, `#101c2a` panels, `#f3f8ff` text and `#54f2ce` accents.
Keep product information and navigation readable outside the rotating card.

Drag the central card to rotate. Leave vertical scrolling available outside
its grip. Use the outer area or previous and next buttons to change products.
Arrow keys rotate, Enter flips and Home restores the initial view. Page Up
and Page Down switch products on the home page. Reduced motion disables
inertia and automatic motion while retaining manual rotation.

Keep the home page catalog and its filters independent of the showcase.
On product detail pages, show in-stock offers first and load out-of-stock
offers when their section opens. Local sorting covers loaded offers.
