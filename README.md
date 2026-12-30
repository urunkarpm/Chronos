# CHRONOS — Global Time, Weather, Holidays & Orbital Telemetry

![React](https://img.shields.io/badge/React-18.3.1-blue?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-blue?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4.17-38B2AC?logo=tailwind-css&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6.1.0-646CFF?logo=vite&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.185.1-black?logo=three.js&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-gold)

**Chronos** is a real-time global time zone dashboard and interactive Earth visualizer featuring a dual **2D Satellite/Midnight Flat Map** and **3D WebGL Globe**, live **SGP4 orbital satellite tracking**, airport split-flap clocks, live weather, currency conversion, upcoming holidays, and a mobile-first glassmorphic interface.

---

## 🌟 Key Features

- 🗺️ **Dual Map & 3D Globe Projections**:
  - **2D Global Map (MapLibre GL JS)**: Chronos world view with ArcGIS *Satellite Imagery* and *Midnight* themes, city/timezone markers, camera navigation, and the live solar day/night terminator.
  - **City Detail Maps (Mapcn)**: Selecting a city transitions into a Mapcn-powered street-level map with neighbourhood detail, zoom/compass controls, nearby active-city markers, and a return-to-world interaction.
  - **3D WebGL Globe (Globe.gl + Three.js)**: Lazy-loaded 3D Earth with real-time solar lighting, city night-lights emissive map, ocean specular reflections, drifting volumetric cloud layer, and pulsing city radar rings.
- 🛰️ **Real-Time SGP4 Orbital Satellite Tracking**:
  - Tracks cataloged spacecraft in 3D space using pure-JS SGP4 propagation (`satellite.js`), complete with custom Three.js 3D spacecraft models and closed 3D Keplerian orbital trajectory rings.
  - Click any satellite to open the **Satellite Telemetry HUD** with live velocity (`km/h` & `km/s`), altitude, sub-satellite coordinates, orbital period, inclination, sunlight/eclipse status, and orbit focus tracking.
- 🧭 **Explore (Zen) Mode**:
  - Distraction-free fullscreen mode that hides all dashboard chrome while keeping quick projection, map theme, and satellite toggles accessible (`Esc` to exit).
- ⏱️ **Airport Split-Flap Clocks & Reference Time Comparison**:
  - 1-second synchronized clock engine across preset and custom-added cities with split-flap typography (`AirportFlipClock`), UTC offset badges, and relative time difference against your local or pinned reference city.
- 🌤️ **Live Weather, Currency & Government Alerts**:
  - Real-time temperature (`°C` / `°F`), animated weather icons, interactive flippable currency exchange rate badges against your home currency, and regional disaster/government alert status in the pinned drawer.
- 📅 **Upcoming Holidays & Wikipedia Context**:
  - Collapsible Holidays sidebar (with state/region filtering) and an integrated **Holiday Wiki Modal** for quick background reading.
- 🔍 **Global Instant Location Search & Auto-Detection**:
  - Local scored search + OpenStreetMap Photon geocoding with automatic IANA timezone resolution (`tz-lookup`), plus one-click user location, currency, and temperature unit detection.
- 📱 **Mobile-Optimized Layout**:
  - Horizontal snap-scrolling city deck, collapsible bottom details drawer, safe-area inset support (`env(safe-area-inset-top/bottom)`), and dynamic viewport height (`100dvh`) locking.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `/` or `Cmd/Ctrl + K` | Open global location search |
| `Esc` | Exit Explore Mode, close active modal, or unpin selected region |

---

## 🛠️ Tech Stack

- **Frontend**: [React 18](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- **Build & Bundling**: [Vite 6](https://vitejs.dev/) with lazy-loaded 3D Globe chunking and vendor code-splitting
- **Styling & Animation**: [Tailwind CSS 3.4](https://tailwindcss.com/), [Framer Motion](https://www.framer.com/motion/), [Lottie React](https://lottiereact.com/), [Lucide Icons](https://lucide.dev/)
- **2D Mapping**: [MapLibre GL JS](https://maplibre.org/) + [Mapcn](https://www.mapcn.dev/) city-detail components with ArcGIS World Imagery & Dark Canvas tiles
- **3D Globe & Orbital Math**: [Globe.gl](https://globe.gl/), [Three.js](https://threejs.org/), [satellite.js](https://github.com/shashwatak/satellite-js)
- **Timezone & Geo**: [tz-lookup](https://github.com/dfilatov/tz-lookup) & `Intl.DateTimeFormat`

---

## 🚀 Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) v18.0.0 or higher
- `npm` (or `yarn` / `pnpm`)

### Installation & Local Development

```bash
# 1. Clone the repository
git clone https://github.com/urunkarpm/Chronos.git

# 2. Navigate to the project directory
cd Chronos

# 3. Install dependencies
npm install

# 4. Start the development server
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## 📦 Production Build

```bash
# Type-check with TypeScript and build optimized production chunks
npm run build

# Preview the production build locally
npm run preview
```

Production assets are emitted to `dist/`, with the heavy Three.js / Globe.gl bundle split into a deferred chunk loaded only when switching to 3D Globe view.

---

## 📁 Project Structure

```text
Chronos/
├── public/                        # Static assets, map textures, and favicon
├── src/
│   ├── components/
│   │   ├── AddCityModal.tsx       # Global city/region search & add modal
│   │   ├── AirportFlipClock.tsx   # Split-flap digital time readout
│   │   ├── AnimatedWeatherIcon.tsx# Animated weather condition icons
│   │   ├── CascadingFlipText.tsx  # Brand header flip typography
│   │   ├── ChronosLogoMark.tsx    # Custom SVG brand mark
│   │   ├── FlagIcon.tsx           # Country flag renderer
│   │   ├── FlipClock.tsx          # Flip clock container
│   │   ├── FlipDigit.tsx          # Individual animated flip digit
│   │   ├── Footer.tsx             # App footer
│   │   ├── Globe.tsx              # 3D WebGL Globe, clouds, solar light & satellites
│   │   ├── HolidaysSidebar.tsx    # Upcoming holidays drawer & state filter
│   │   ├── HolidayWikiModal.tsx   # Wikipedia summary modal for holidays
│   │   ├── CityDetailMap.tsx      # Mapcn street-level city map and nearby city markers
│   │   ├── Map.tsx                # Global map / city detail transition and lazy Globe host
│   │   ├── MapLibreFlatMap.tsx    # Chronos global MapLibre map and solar terminator
│   │   ├── ui/map.tsx             # Official Mapcn composable map components
│   │   ├── Navbar.tsx             # Floating glass header, search & mobile menu
│   │   ├── PinnedDrawer.tsx       # Detailed city drawer (solar, weather, alerts)
│   │   ├── SatelliteTelemetryHUD.tsx # Live SGP4 telemetry popover
│   │   ├── Separator.tsx          # Clock colon separator
│   │   ├── TimeGroup.tsx          # Grouped time display helper
│   │   └── TimeTile.tsx           # City clock, weather & currency rate card
│   ├── data/
│   │   ├── countryLabels.ts       # WebGL globe country label coordinates
│   │   ├── countryMetadata.ts     # Dialing codes & capital metadata
│   │   ├── satellites.ts          # TLE catalog for tracked orbital spacecraft
│   │   └── timezones.ts           # Default global regions & continent presets
│   ├── types/
│   │   ├── index.ts               # Core app, weather, holiday & alert types
│   │   ├── satellite.ts           # Satellite definition & telemetry types
│   │   └── tz-lookup.d.ts         # Type declarations for tz-lookup
│   ├── utils/
│   │   ├── currencyService.ts     # Exchange rates & currency mapping
│   │   ├── disasterAlertService.ts# Regional government/disaster alert fetcher
│   │   ├── holidayService.ts      # Upcoming holidays & state metadata API
│   │   ├── locationService.ts     # Geocoding search & user location detection
│   │   ├── satellitePure.ts       # Pure-JS SGP4 entrypoint for browser builds
│   │   ├── satelliteService.ts    # SGP4 propagation, Keplerian paths & 3D models
│   │   ├── tilePreloader.ts       # Background map tile & texture preloader
│   │   ├── timeUtils.ts           # Time formatting, solar math, audio & escaping
│   │   ├── weatherService.ts      # Open-Meteo weather fetcher & cache
│   │   └── wikiService.ts         # Wikipedia summary fetcher
│   ├── App.tsx                    # Root state, localStorage persistence & layout
│   ├── index.css                  # Tailwind base, glassmorphism & button classes
│   └── main.tsx                   # React DOM entrypoint
├── index.html                     # HTML entry with viewport-fit=cover
├── tailwind.config.js             # Custom xs/sm+ screens, colors & animations
├── tsconfig.json                  # TypeScript strict configuration
└── vite.config.ts                 # Vite aliases & manual vendor chunking
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
