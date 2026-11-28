# Google Flight Helper (Google-Flight-Helper)

A lightweight Chrome extension for comparing Google Flights fares across countries, saving recent airports and flight history, and automatically expanding and sorting booking options by price (supports **English / 简体中文 / 繁體中文**).

<!-- README-I18N:START -->

**English** | [简体中文](./README.zh-CN.md) | [繁體中文](./README.zh-TW.md)

<!-- README-I18N:END -->

## Features

### 1. One-Click Country & Currency Switching
- **Floating panel (`✈️ Google Flight Helper`)**: Switch sales regions and currencies directly on Google Flights search and flight booking pages without scrolling to the page footer.
- **Multi-language & custom regions**: Supports **English, 简体中文, and 繁體中文**. First-time setup detects your browser language and populates matching default regions; switching languages in Settings keeps your configured countries intact (12 built-in quick presets plus custom `gl` / `curr` entries, toggling, and reordering).
- **Dual pricing modes** (toggle **Always use current currency** directly on flight details pages):
  - **Per-country currency**: Switch to each country's local currency to inspect native regional pricing.
  - **Always use current currency**: Keep your active display currency fixed while changing sales country so price differences stand out at a glance.

### 2. Search Page: Quick Airports & Flight History
- **Recent Origins & Destinations**: Automatically saves your last **10 origins** and **10 destinations**—click any chip to append it to the current search (up to 5 locations per side; for multi-city trips, click the target leg field first).
- **📊 Flight History**: Automatically saves viewed flights with **Related / All** filtering, displaying city IATA codes, stops, and departure/arrival times (with `+1` / `+2` overnight day offsets). Click any entry to reopen its details page or delete it anytime.

### 3. Flight Details Page: Option Sorting & Sequential Price Scan
- **Auto-expand & sort by lowest price**: Automatically expands collapsed booking options and sorts native airline/OTA rows from lowest to highest price (toggleable in Settings).
- **Auto-record while browsing**: Automatically records the lowest complete price whenever you manually switch countries, without overwriting a complete record with partial results.
- **🔍 Scan Prices**: On click, sequentially checks enabled regions in a single temporary background tab using your configured interval, random jitter, and minimum option threshold, then restores your original currency. Stops immediately on unexpected redirects or CAPTCHAs.

### 4. Security & Privacy
- Runs only on `https://www.google.com/travel/flights/*` and stays inactive on all other sites.
- All settings, recent airports, and cached flight history (up to 50 flights) stay strictly in local Chrome storage and are never uploaded.

## Installation & Usage

> Requirements: Desktop **Google Chrome** (116+ recommended) or compatible Manifest V3 Chromium browser. Ready to use with no build step.

1. Download the latest release archive (e.g., `Google-Flight-Helper-v0.2.zip`) from the [Releases page](https://github.com/298/Google-Flight-Helper/releases) and extract it to a permanent folder containing `manifest.json`.
2. Open `chrome://extensions/` in Chrome and enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the extracted folder.
4. Visit [Google Flights](https://www.google.com/travel/flights) to use the floating panel; click **`⚙️`** on the panel or the extension toolbar icon to open Settings.

## Release Notes

### v0.2
- Added **English / 简体中文 / 繁體中文** localization across the floating panel, Settings page, and Chrome metadata, with Google Flights DOM support for Simplified Chinese, Traditional Chinese, and English pages, automatic browser-language default regions on first run, and non-destructive Settings language switching.
- Fixed incomplete expansion of collapsed booking options on flight details pages so price sorting includes all hidden providers.
- Moved the **Always use current currency** quick toggle onto the booking page panel; upgraded search history to two-line **📊 Flight History** cards (route/stops + departure/arrival times with `+1/+2` day offsets) and a side-by-side recent airports layout.

### v0.1
- Initial public release: multi-country/currency switching, recent airport quick-append (one-way, round-trip, multi-city), flight price history, automatic booking option expansion/sorting, and rate-limited sequential multi-region scanning.
