/**
 * Drawn people and rooms for the sample accounts. The app shows them as profile pictures and as
 * what their cameras see, so that no picture on the website is of a real person.
 */

const HAIR = {
  bob: (c) => `
    <path d="M382 372c-22-150 50-226 162-226 118 0 184 84 160 232-6 62-4 104 6 132-60 26-268 28-334 0 12-34 14-82 6-138z" fill="${c}"/>`,
  bobFront: (c) => `
    <path d="M420 356c-8-102 40-162 128-162 84 0 128 58 118 160-52-10-86-36-104-74-26 42-72 68-142 76z" fill="${c}"/>`,
  short: () => '',
  shortFront: (c) => `
    <path d="M414 350c-26-126 38-196 132-196 104 0 158 74 128 196l-22-6c-2-44-14-68-34-84-56 16-122 12-164-6-14 22-20 50-20 90z" fill="${c}"/>`,
  curls: (c) =>
    `<g fill="${c}">${[
      [420, 250, 66],
      [470, 190, 70],
      [548, 164, 76],
      [624, 192, 70],
      [672, 254, 66],
      [398, 330, 58],
      [694, 334, 58],
      [404, 408, 50],
      [690, 412, 50],
      [546, 230, 90],
    ]
      .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`)
      .join('')}</g>`,
  curlsFront: (c) =>
    `<g fill="${c}">${[
      [448, 270, 40],
      [496, 240, 44],
      [552, 232, 44],
      [606, 244, 42],
      [648, 274, 38],
    ]
      .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`)
      .join('')}</g>`,
  bun: (c) => `
    <circle cx="560" cy="132" r="62" fill="${c}"/>
    <path d="M412 372c-22-140 42-208 134-208 98 0 156 72 134 208-8 24-16 40-22 48H430c-8-12-14-28-18-48z" fill="${c}"/>`,
  bunFront: (c) => `
    <path d="M418 346c0-98 48-150 130-150 80 0 126 54 122 150-34-30-54-58-64-90-54 44-122 62-188 90z" fill="${c}"/>`,
  long: (c) => `
    <path d="M392 380c-30-154 44-232 154-232 114 0 184 84 156 232-4 90 14 182 42 250H348c32-70 48-160 44-250z" fill="${c}"/>`,
  longFront: (c) => `
    <path d="M416 372c-8-112 40-176 130-176 88 0 134 62 124 176-22-22-36-62-40-104-60 6-120-4-154-22-14 50-32 94-60 126z" fill="${c}"/>`,
};

function person({ skin, shade, hair, style, top, collar, beard, glasses, phones }) {
  return `
    ${HAIR[style](hair)}
    <path d="M214 900c6-168 88-250 236-276h192c148 26 230 108 236 276z" fill="${top}"/>
    <path d="M470 520h152v116c-22 46-130 46-152 0z" fill="${shade}"/>
    <path d="M448 624c40 62 156 62 196 0l22 8c-40 96-200 96-240 0z" fill="${collar}"/>
    <ellipse cx="418" cy="394" rx="24" ry="34" fill="${shade}"/>
    <ellipse cx="674" cy="394" rx="24" ry="34" fill="${shade}"/>
    <path d="M420 340c0-94 52-142 126-142s126 48 126 142v66c0 98-56 164-126 164s-126-66-126-164z" fill="${skin}"/>
    ${beard ? `<path d="M420 400c12 40 34 44 60 38 40-14 92-14 132 0 26 6 48 2 60-38v14c0 104-56 168-126 168s-126-64-126-168z" fill="${beard}"/>` : ''}
    ${HAIR[`${style}Front`](hair)}
    <g fill="none" stroke="#1d1722" stroke-width="7" stroke-linecap="round">
      <path d="M470 344q22-14 44-4M580 340q22-10 44 4"/>
      <path d="M548 384q-14 34 6 40" stroke-width="6" stroke="${shade}"/>
      <path d="M508 ${beard ? 474 : 472}q40 34 78-4" stroke="${beard ? '#f3e3d8' : '#1d1722'}"/>
    </g>
    <g fill="#1d1722"><circle cx="494" cy="382" r="9"/><circle cx="602" cy="382" r="9"/></g>
    ${glasses ? `<g fill="none" stroke="${glasses}" stroke-width="8"><rect x="446" y="350" width="88" height="66" rx="30"/><rect x="560" y="350" width="88" height="66" rx="30"/><path d="M534 376q13-10 26 0"/></g>` : ''}
    ${phones ? `<path d="M396 390c-14-160 50-250 150-250s164 90 150 250" fill="none" stroke="${phones}" stroke-width="20"/><rect x="372" y="346" width="48" height="104" rx="22" fill="${phones}"/><rect x="672" y="346" width="48" height="104" rx="22" fill="${phones}"/>` : ''}`;
}

const ROOMS = {
  window: `
    <rect width="1280" height="720" fill="#23263f"/>
    <rect x="800" y="60" width="380" height="430" rx="8" fill="#141629"/>
    <circle cx="1040" cy="190" r="54" fill="#efe3c4"/><circle cx="1064" cy="176" r="50" fill="#141629"/>
    <path d="M800 420l110-70 90 60 100-90 80 70v100H800z" fill="#2b3157"/>
    <path d="M990 60v430M800 275h380" stroke="#343a63" stroke-width="12"/>
    <rect x="780" y="486" width="420" height="22" fill="#343a63"/>
    <path d="M150 720V470h120v250z" fill="#5c3f4d"/><path d="M210 470c-90-40-96-150-60-210 40 50 60 120 60 210zm0 0c80-20 118-110 98-180-60 40-96 100-98 180z" fill="#4f8a74"/>`,
  shelf: `
    <rect width="1280" height="720" fill="#4a2f3d"/>
    <rect x="60" y="230" width="1160" height="20" fill="#2f1c28"/>
    <rect x="60" y="470" width="1160" height="20" fill="#2f1c28"/>
    ${[
      ['#d98f5c', 90, 40, 130],
      ['#e4c27a', 136, 30, 110],
      ['#6f5bd8', 172, 48, 150],
      ['#c65f5f', 226, 28, 120],
      ['#ece2d0', 262, 36, 140],
      ['#d98f5c', 960, 44, 150],
      ['#7fa99b', 1010, 32, 120],
      ['#ece2d0', 1048, 50, 136],
      ['#c65f5f', 1104, 30, 112],
    ]
      .map(
        ([c, x, w, h]) => `<rect x="${x}" y="${230 - h}" width="${w}" height="${h}" fill="${c}"/>`,
      )
      .join('')}
    ${[
      ['#7fa99b', 100, 60, 90],
      ['#e4c27a', 170, 34, 130],
      ['#c65f5f', 960, 120, 40],
      ['#ece2d0', 972, 100, 34, 1],
    ]
      .map(
        ([c, x, w, h, up]) =>
          `<rect x="${x}" y="${470 - h - (up ? 40 : 0)}" width="${w}" height="${h}" fill="${c}"/>`,
      )
      .join('')}
    <path d="M1130 470v-70h60v70z" fill="#2f1c28"/><circle cx="1160" cy="380" r="40" fill="#f3cd8f"/>`,
  studio: `
    <rect width="1280" height="720" fill="#1f3b3d"/>
    <rect x="70" y="90" width="230" height="300" fill="#e9dcc3"/><circle cx="185" cy="220" r="74" fill="#d5674a"/><rect x="70" y="300" width="230" height="14" fill="#1f3b3d"/>
    <path d="M820 720V420h420v300z" fill="#122526"/>
    <rect x="860" y="360" width="340" height="80" rx="6" fill="#d9a657"/>
    <g fill="#122526">${Array.from({ length: 9 }, (_, i) => `<rect x="${878 + i * 35}" y="396" width="24" height="44"/>`).join('')}</g>
    <g fill="#d5674a">${Array.from({ length: 6 }, (_, i) => `<circle cx="${886 + i * 38}" cy="378" r="8"/>`).join('')}</g>
    <path d="M1130 360V140l-90-50" stroke="#e9dcc3" stroke-width="10" fill="none"/><path d="M990 120l80-60 30 70z" fill="#e9dcc3"/>`,
  evening: `
    <rect width="1280" height="720" fill="#c9785a"/>
    <path d="M0 0h1280v300C900 380 420 220 0 340z" fill="#dc9468"/>
    <rect x="860" y="80" width="300" height="220" fill="#3c2338"/><path d="M860 300l100-120 70 70 50-40 80 90z" fill="#8f5fae"/><circle cx="1090" cy="140" r="26" fill="#f3cd8f"/>
    <path d="M90 720c0-160 30-300 90-420 50 130 70 260 60 420z" fill="#4c5b3c"/><path d="M170 720c10-140 60-240 150-300 0 120-30 220-80 300z" fill="#66784c"/>`,
  night: `
    <rect width="1280" height="720" fill="#30234f"/>
    <path d="M0 520c260-80 420 40 700-20s420-60 580 0v220H0z" fill="#241a3d"/>
    <rect x="100" y="110" width="210" height="150" rx="6" fill="#aa9bf8"/><rect x="140" y="290" width="150" height="190" rx="6" fill="#f08a80"/>
    <circle cx="1030" cy="250" r="120" fill="#f3cd8f"/><circle cx="1074" cy="226" r="112" fill="#30234f"/>`,
  plain: `
    <rect width="1280" height="720" fill="#a9b8a4"/>
    <rect x="820" y="0" width="460" height="720" fill="#93a690"/>
    <path d="M110 720V380h190v340z" fill="#5b4a3f"/><rect x="130" y="250" width="150" height="130" fill="#e8dccb"/><circle cx="205" cy="315" r="36" fill="#4d6fa5"/>`,
};

export const CAST = {
  mira: {
    room: 'window',
    look: {
      skin: '#e8b595',
      shade: '#c98f70',
      hair: '#2a1c2b',
      style: 'bob',
      top: '#9583f5',
      collar: '#6f5bd8',
      phones: '#17161b',
    },
  },
  jonas: {
    room: 'shelf',
    look: {
      skin: '#f0c7a6',
      shade: '#d29f7b',
      hair: '#a4552f',
      style: 'short',
      beard: '#a4552f',
      top: '#33485c',
      collar: '#25374a',
    },
  },
  priya: {
    room: 'studio',
    look: {
      skin: '#a8704d',
      shade: '#85543a',
      hair: '#1c1418',
      style: 'long',
      top: '#e4b04e',
      collar: '#c08c32',
      phones: '#ece2d0',
    },
  },
  tomas: {
    room: 'night',
    look: {
      skin: '#7d5138',
      shade: '#5f3b28',
      hair: '#17110f',
      style: 'curls',
      top: '#d5674a',
      collar: '#ab4a32',
      glasses: '#f3e3d8',
    },
  },
  aylin: {
    room: 'evening',
    look: {
      skin: '#edc0a0',
      shade: '#cc9674',
      hair: '#5a2f20',
      style: 'bun',
      top: '#2d4a48',
      collar: '#1f3634',
      glasses: '#2a1c2b',
    },
  },
  henrik: {
    room: 'plain',
    look: {
      skin: '#f3d3b8',
      shade: '#d6ab8b',
      hair: '#d9b466',
      style: 'short',
      top: '#3b3a52',
      collar: '#2b2a40',
    },
  },
};

const svg = (box, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" style="display:block;width:100vw;height:100vh">${content}</svg>`;

/** What the camera sees, 16 to 9. */
export function camera(name) {
  const { room, look } = CAST[name];
  return svg('0 0 1280 720', `${ROOMS[room]}<g transform="translate(94 40)">${person(look)}</g>`);
}

/** The profile picture, square. */
export function portrait(name) {
  const { room, look } = CAST[name];
  const back = /fill="(#\w+)"/.exec(ROOMS[room])[1];
  return svg(
    '246 110 600 600',
    `<rect x="200" y="0" width="800" height="900" fill="${back}"/>${person(look)}`,
  );
}

/** Pictures of the servers. */
export const ICONS = {
  'Low Orbit': svg(
    '0 0 100 100',
    `<rect width="100" height="100" fill="#d5674a"/><circle cx="50" cy="50" r="22" fill="#f3e3d8"/><ellipse cx="50" cy="50" rx="40" ry="12" fill="none" stroke="#2a1c2b" stroke-width="6" transform="rotate(-24 50 50)"/>`,
  ),
  Patchbay: svg(
    '0 0 100 100',
    `<rect width="100" height="100" fill="#1f3b3d"/><g fill="#d9a657"><circle cx="32" cy="34" r="9"/><circle cx="68" cy="66" r="9"/></g><path d="M32 34c0 50 36-18 36 32" fill="none" stroke="#e9dcc3" stroke-width="7"/>`,
  ),
  'Field Notes': svg(
    '0 0 100 100',
    `<rect width="100" height="100" fill="#e4c27a"/><path d="M28 26h44v48H28z" fill="#2d4a48"/><path d="M38 42h24M38 54h16" stroke="#e4c27a" stroke-width="5"/>`,
  ),
};

/** A map that somebody has drawn for a game. Sent as a file, and shown as a shared screen. */
export const MAP = svg(
  '0 0 1600 1000',
  `
  <rect width="1600" height="1000" fill="#22203a"/>
  <g fill="none" stroke="#35325a" stroke-width="3">${Array.from({ length: 9 }, (_, i) => `<path d="M${-100 + i * 30} ${180 + i * 95}C300 ${60 + i * 110} 620 ${330 + i * 70} 900 ${190 + i * 85}S1420 ${40 + i * 120} 1720 ${200 + i * 80}"/>`).join('')}</g>
  <path d="M260 700C360 560 420 640 540 520S760 420 860 470s180-20 250-140 160-90 220-130" fill="none" stroke="#f3cd8f" stroke-width="9" stroke-dasharray="4 24" stroke-linecap="round"/>
  <g fill="#4a4580"><path d="M420 380l90-150 90 150z"/><path d="M500 390l70-110 80 110z" fill="#5a549b"/><path d="M1120 760l110-180 120 180z"/><path d="M1040 770l70-110 80 110z" fill="#5a549b"/></g>
  <path d="M640 760c120-70 260-40 300 30s-120 130-240 110-170-90-60-140z" fill="#2f5d73"/>
  <g stroke="#22203a" stroke-width="8"><circle cx="260" cy="700" r="30" fill="#9583f5"/><circle cx="540" cy="520" r="24" fill="#ebe9f1"/><circle cx="860" cy="470" r="24" fill="#ebe9f1"/><circle cx="1110" cy="330" r="24" fill="#ebe9f1"/><circle cx="1330" cy="200" r="36" fill="#f08a80"/></g>
  <g font-family="Noto Sans, DejaVu Sans, sans-serif" font-weight="600" font-size="34" fill="#ebe9f1"><text x="150" y="782">Landing site</text><text x="500" y="592">Relay</text><text x="790" y="420">Ice bridge</text><text x="1150" y="392">Mira holds here</text><text x="1160" y="170">Reactor</text></g>
  <text x="80" y="110" font-family="Noto Sans, DejaVu Sans, sans-serif" font-weight="700" font-size="54" fill="#ebe9f1">Route for Friday</text>`,
);
