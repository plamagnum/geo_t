<script setup>
// Набір контурних іконок (stroke = currentColor).
defineProps({ name: { type: String, required: true }, size: { type: Number, default: 20 } });
const PATHS = {
  pan: "M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3",
  pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  spray: "M7 11h7v10H7zM9 11V8h3v3M12 8h2M17 5h.01M20 4h.01M19 8h.01M22 7h.01M20 11h.01M17 2h.01",
  brush: "M18.4 2.6a2 2 0 0 1 2.9 2.9L12 14.8 9.2 12zM9 13c-2 0-3.5 1.5-3.5 3.3 0 1.4-1 2.4-2.5 2.7 1.3 1.3 3 2 4.7 2 2.8 0 4.8-2 4.8-4.6",
  line: "M5 19L19 5",
  arrow: "M5 19L19 5M10 5h9v9",
  area: "M5 8l6-4 8 5-2 9-9 2-3-6z",
  stamp: "M12 21s-6-6.2-6-11a6 6 0 0112 0c0 4.8-6 11-6 11zM12 8a2 2 0 110 4 2 2 0 010-4z",
  text: "M5 7V5h14v2M12 5v14M9 19h6",
  eraser: "M9 20h11M4 15l9-9 6 6-7 7H8zM8.5 10.5l6 6",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  upload: "M12 16V5M7 10l5-5 5 5M5 20h14",
  fullscreen: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  fit: "M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5M9 9l-5-5M15 9l5-5M9 15l-5 5M15 15l5 5",
  menu: "M4 6h16M4 12h16M4 18h16",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  check: "M5 12l5 5 9-10",
  play: "M7 4.5v15l12-7.5z",
  x: "M6 6l12 12M18 6L6 18",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  copy: "M8 8h11v12H8zM5 16V4h11",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 110 6 3 3 0 010-6z",
  home: "M4 11l8-7 8 7M6 9.5V20h12V9.5",
  school: "M3 10l9-5 9 5-9 5-9-5zM7 12.5V17c0 1.5 2.5 3 5 3s5-1.5 5-3v-4.5M21 10v6",
  key: "M15 7a4 4 0 11-3.9 4.9L4 19v2h3v-2h2v-2h2l1.1-1.1A4 4 0 0115 7zM16 9h.01",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  quiz: "M9 9a3 3 0 115 2c-1 .7-2 1.3-2 3M12 17h.01M12 22a10 10 0 110-20 10 10 0 010 20z",
  map: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  folder: "M3 7h6l2 2h10v10H3z",
  book: "M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7",
  users: "M8 11a3 3 0 110-6 3 3 0 010 6zM2 20c0-3 3-5 6-5s6 2 6 5M17 11a3 3 0 100-6M16 15c3 0 6 2 6 5",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  send: "M4 12l16-8-6 16-3-7z",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
  spider: "M12 9a3 3 0 110 6 3 3 0 010-6zM12 9V4M12 15v5M9 12H3M15 12h6M9.5 9.5L5 5M14.5 9.5L19 5M9.5 14.5L5 19M14.5 14.5L19 19",
  user: "M12 12a4 4 0 110-8 4 4 0 010 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  clock: "M12 22a10 10 0 110-20 10 10 0 010 20zM12 6v6l4 2",
  refresh: "M20 11a8 8 0 10-2 6M20 4v7h-7",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  chevronLeft: "M15 6l-6 6 6 6",
  chevronRight: "M9 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  note: "M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h6",
  contours: "M3 13c0-6 5-10 10-9s9 5 8 10-6 6-10 6-8-2-8-7zM7.5 13c0-3 2.5-5 5.5-4.5s4.5 2.5 4 5-3 3-5 3-4.5-1-4.5-3.5zM12 12.5h.01",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM7 7h.01M17 7h.01M7 17h.01M14 14h2v2M20 14v2M14 20h2M18.5 18v2H20",
  dice: "M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
  pin: "M9 3h6l-1 7 3 3H7l3-3zM12 13v8",
  sword: "M14.5 3H21v6.5L10 20.5 3.5 14zM5 13l6 6M3 21l3-3M16 8l-6 6"
};
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="PATHS[name] || PATHS.x" :fill="name === 'area' ? 'currentColor' : 'none'" :fill-opacity="name === 'area' ? .25 : 0" />
  </svg>
</template>
