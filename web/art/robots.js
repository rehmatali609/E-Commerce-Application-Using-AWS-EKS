/*
 * Original product illustrations for Robot Shop.
 * Each robot is drawn as an SVG (400x400) from shared parts and gradients,
 * then rendered to a transparent 600x600 PNG in web/static/images/<SKU>.png.
 *
 *   node web/art/robots.js          (needs Playwright; writes SVG + PNG)
 */
const fs = require('fs');
const path = require('path');

const DEFS = `
<defs>
  <linearGradient id="white" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d5ddec"/></linearGradient>
  <linearGradient id="whiteSide" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#e9eef7"/><stop offset="1" stop-color="#c9d3e6"/></linearGradient>
  <linearGradient id="blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#78a6ff"/><stop offset=".55" stop-color="#2f65e6"/><stop offset="1" stop-color="#1a43ad"/></linearGradient>
  <linearGradient id="navy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4d78"/><stop offset="1" stop-color="#0f1d35"/></linearGradient>
  <linearGradient id="peri" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b3b8ff"/><stop offset="1" stop-color="#5d66e8"/></linearGradient>
  <linearGradient id="steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9aa6bd"/><stop offset=".35" stop-color="#f4f6fa"/><stop offset=".7" stop-color="#c3ccdc"/><stop offset="1" stop-color="#8793ab"/></linearGradient>
  <linearGradient id="amber" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd884"/><stop offset="1" stop-color="#f08c12"/></linearGradient>
  <linearGradient id="teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ef0e0"/><stop offset="1" stop-color="#0f9c92"/></linearGradient>
  <linearGradient id="flame" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#ffb23e"/><stop offset="1" stop-color="#ff6a3d" stop-opacity="0"/></linearGradient>
  <radialGradient id="sphere" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#cfe0ff"/><stop offset=".35" stop-color="#5d8ff5"/><stop offset="1" stop-color="#17389a"/></radialGradient>
  <radialGradient id="whiteSphere" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#e6ecf6"/><stop offset="1" stop-color="#b9c5da"/></radialGradient>
  <radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#d9fbff"/><stop offset=".45" stop-color="#7fe3ff"/><stop offset="1" stop-color="#7fe3ff" stop-opacity="0"/></radialGradient>
  <radialGradient id="glowAmber" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff7d6"/><stop offset=".45" stop-color="#ffc24d"/><stop offset="1" stop-color="#ffc24d" stop-opacity="0"/></radialGradient>
  <radialGradient id="shadow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#1b2a4a" stop-opacity=".28"/><stop offset="1" stop-color="#1b2a4a" stop-opacity="0"/></radialGradient>
  <radialGradient id="glass" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#3b4f7d"/><stop offset="1" stop-color="#0b1529"/></radialGradient>
</defs>`;

// ---------------------------------------------------------------- parts
const shadow = (cx = 200, w = 130, y = 372) => `<ellipse cx="${cx}" cy="${y}" rx="${w}" ry="${w * 0.13}" fill="url(#shadow)"/>`;
const eye = (x, y, r = 9) => `<circle cx="${x}" cy="${y}" r="${r * 2.1}" fill="url(#glow)" opacity=".75"/><circle cx="${x}" cy="${y}" r="${r}" fill="#9ff0ff"/><circle cx="${x - r * .3}" cy="${y - r * .35}" r="${r * .32}" fill="#fff"/>`;
const amberEye = (x, y, r = 9) => `<circle cx="${x}" cy="${y}" r="${r * 2.1}" fill="url(#glowAmber)" opacity=".8"/><circle cx="${x}" cy="${y}" r="${r}" fill="#ffd56b"/>`;
const shine = (x, y, w, h, r = 8) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#fff" opacity=".55"/>`;
const bolt = (x, y) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#b7c3da"/><circle cx="${x - .8}" cy="${y - .8}" r="1.2" fill="#fff"/>`;
const antenna = (x, y, h = 30, color = 'url(#blue)') => `<rect x="${x - 3}" y="${y - h}" width="6" height="${h}" rx="3" fill="url(#steel)"/><circle cx="${x}" cy="${y - h - 6}" r="16" fill="url(#glow)" opacity=".6"/><circle cx="${x}" cy="${y - h - 6}" r="8" fill="${color}"/><circle cx="${x - 2.5}" cy="${y - h - 8.5}" r="2.5" fill="#fff" opacity=".8"/>`;
const smile = (x, y, w = 18) => `<path d="M${x - w / 2} ${y} q${w / 2} ${w * .45} ${w} 0" stroke="#9ff0ff" stroke-width="4" fill="none" stroke-linecap="round"/>`;
const arm = (x1, y1, x2, y2, w = 16, fill = 'url(#steel)') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#7d8aa5" stroke-width="${w + 4}" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e8edf5" stroke-width="${w}" stroke-linecap="round"/>`;
const joint = (x, y, r = 12, fill = 'url(#blue)') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/><circle cx="${x - r * .3}" cy="${y - r * .3}" r="${r * .35}" fill="#fff" opacity=".45"/>`;
const hand = (x, y, r = 14) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#navy)"/><circle cx="${x - r * .3}" cy="${y - r * .35}" r="${r * .3}" fill="#fff" opacity=".3"/>`;

// ---------------------------------------------------------------- robots
const robots = {};

// Watson: floating AI core with orbit rings (AI)
robots.Watson = () => `
  ${shadow(200, 90, 376)}
  <ellipse cx="200" cy="205" rx="160" ry="52" fill="none" stroke="url(#peri)" stroke-width="7" opacity=".9" transform="rotate(-18 200 205)"/>
  <circle cx="200" cy="200" r="150" fill="url(#glow)" opacity=".25"/>
  <circle cx="200" cy="200" r="104" fill="url(#sphere)"/>
  <ellipse cx="166" cy="150" rx="40" ry="24" fill="#fff" opacity=".35" transform="rotate(-25 166 150)"/>
  <rect x="118" y="178" width="164" height="58" rx="29" fill="url(#glass)"/>
  ${eye(165, 207, 11)}${eye(235, 207, 11)}
  <path d="M188 222 q12 8 24 0" stroke="#9ff0ff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <path d="M40 205 A160 52 0 0 0 360 205" fill="none" stroke="url(#peri)" stroke-width="7" transform="rotate(-18 200 205)"/>
  <ellipse cx="200" cy="200" rx="172" ry="40" fill="none" stroke="#7fb6ff" stroke-width="4" stroke-dasharray="2 14" stroke-linecap="round" transform="rotate(14 200 200)"/>
  <circle cx="352" cy="150" r="13" fill="url(#whiteSphere)"/><circle cx="58" cy="262" r="10" fill="url(#peri)"/><circle cx="318" cy="292" r="7" fill="#2f65e6"/>
  ${antenna(200, 98, 22)}`;

// Ewooid: sentient assistant, sleek humanoid bust (AI)
robots.Ewooid = () => `
  ${shadow(200, 120)}
  <path d="M86 372 q4 -96 70 -112 h88 q66 16 70 112 z" fill="url(#white)"/>
  <path d="M86 372 q4 -96 70 -112 h20 q-40 30 -44 112 z" fill="#fff" opacity=".6"/>
  <circle cx="200" cy="318" r="22" fill="url(#glow)" opacity=".9"/><circle cx="200" cy="318" r="10" fill="#9ff0ff"/>
  <rect x="180" y="232" width="40" height="34" rx="10" fill="url(#steel)"/>
  <rect x="112" y="74" width="176" height="170" rx="84" fill="url(#whiteSphere)"/>
  <rect x="132" y="116" width="136" height="88" rx="44" fill="url(#glass)"/>
  <path d="M150 158 q15 -16 30 0" stroke="#9ff0ff" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M220 158 q15 -16 30 0" stroke="#9ff0ff" stroke-width="6" fill="none" stroke-linecap="round"/>
  ${smile(200, 182, 22)}
  <circle cx="108" cy="160" r="20" fill="url(#blue)"/><circle cx="292" cy="160" r="20" fill="url(#blue)"/>
  <circle cx="104" cy="154" r="6" fill="#fff" opacity=".5"/><circle cx="288" cy="154" r="6" fill="#fff" opacity=".5"/>
  ${shine(150, 88, 60, 12, 6)}`;

// HPTD: high-powered travel droid with jet pack
robots.HPTD = () => `
  ${shadow(200, 110)}
  <path d="M138 300 l12 50 h-28 z" fill="url(#flame)"/><path d="M262 300 l12 50 h-28 z" fill="url(#flame)" transform="translate(-24 0)"/>
  <rect x="110" y="168" width="44" height="132" rx="22" fill="url(#blue)"/><rect x="246" y="168" width="44" height="132" rx="22" fill="url(#blue)"/>
  <path d="M120 300 l12 56 l12 -56 z" fill="url(#flame)"/><path d="M256 300 l12 56 l12 -56 z" fill="url(#flame)"/>
  ${arm(140, 196, 96, 262)}${hand(94, 266)}
  ${arm(260, 196, 304, 150)}${hand(306, 146)}
  <rect x="146" y="162" width="108" height="140" rx="44" fill="url(#whiteSide)"/>
  <rect x="166" y="198" width="68" height="56" rx="18" fill="url(#navy)"/>
  <rect x="176" y="210" width="20" height="8" rx="4" fill="#7fe3ff"/><rect x="176" y="224" width="36" height="8" rx="4" fill="#2f65e6"/><rect x="176" y="238" width="26" height="8" rx="4" fill="#b3b8ff"/>
  ${shine(156, 172, 14, 70, 7)}
  <rect x="164" y="296" width="26" height="50" rx="12" fill="url(#steel)"/><rect x="210" y="296" width="26" height="50" rx="12" fill="url(#steel)"/>
  <rect x="156" y="338" width="40" height="20" rx="10" fill="url(#navy)"/><rect x="204" y="338" width="40" height="20" rx="10" fill="url(#navy)"/>
  <rect x="140" y="70" width="120" height="100" rx="40" fill="url(#whiteSphere)"/>
  <rect x="154" y="98" width="92" height="44" rx="22" fill="url(#glass)"/>
  ${eye(180, 120, 9)}${eye(220, 120, 9)}
  <rect x="126" y="104" width="16" height="34" rx="8" fill="url(#blue)"/><rect x="258" y="104" width="16" height="34" rx="8" fill="url(#blue)"/>
  ${antenna(200, 72, 18)}`;

// UHJ: ultimate harvesting juggernaut, tracked harvester with claws
robots.UHJ = () => `
  ${shadow(200, 160, 368)}
  <rect x="58" y="300" width="284" height="64" rx="32" fill="url(#navy)"/>
  ${[90, 140, 190, 240, 290].map(x => `<circle cx="${x + 10}" cy="332" r="19" fill="url(#steel)"/><circle cx="${x + 10}" cy="332" r="7" fill="#33456b"/>`).join('')}
  <rect x="70" y="296" width="260" height="10" rx="5" fill="#53648a"/>
  <rect x="88" y="184" width="224" height="118" rx="30" fill="url(#whiteSide)"/>
  <rect x="104" y="232" width="192" height="14" rx="7" fill="url(#amber)"/>
  ${bolt(108, 200)}${bolt(292, 200)}${bolt(108, 282)}${bolt(292, 282)}
  ${shine(100, 194, 120, 12, 6)}
  <rect x="128" y="96" width="144" height="96" rx="34" fill="url(#blue)"/>
  <rect x="146" y="116" width="108" height="50" rx="25" fill="url(#glass)"/>
  ${eye(176, 141, 10)}${eye(224, 141, 10)}
  ${shine(140, 104, 50, 10, 5)}
  ${arm(96, 226, 44, 196, 18)}${joint(96, 226)}
  <path d="M44 196 l-22 -26 M44 196 l-30 6" stroke="url(#amber)" stroke-width="12" stroke-linecap="round"/>
  ${arm(304, 226, 352, 188, 18)}${joint(304, 226)}
  <path d="M352 188 l24 -22 M352 188 l26 10" stroke="url(#amber)" stroke-width="12" stroke-linecap="round"/>
  <path d="M378 150 q-24 -6 -30 -30 q26 2 30 30 z" fill="url(#teal)"/><path d="M362 156 q8 -18 26 -24" stroke="#0f9c92" stroke-width="3" fill="none"/>
  ${antenna(234, 98, 20, 'url(#amber)')}`;

// EPE: extreme probe emulator, spider-legged probe with data plug
robots.EPE = () => `
  ${shadow(200, 150, 366)}
  ${[[150, 250, 80, 300, 56, 360], [250, 250, 320, 300, 344, 360], [170, 262, 136, 320, 128, 364], [230, 262, 264, 320, 272, 364]].map(([a, b, c, d, e, f]) =>
    `<polyline points="${a},${b} ${c},${d} ${e},${f}" fill="none" stroke="#0f1d35" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${a},${b} ${c},${d} ${e},${f}" fill="none" stroke="#3a4d78" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>${joint(c, d, 9)}`).join('')}
  <ellipse cx="200" cy="232" rx="104" ry="64" fill="url(#whiteSide)"/>
  <ellipse cx="200" cy="244" rx="92" ry="14" fill="none" stroke="url(#blue)" stroke-width="8"/>
  <path d="M118 214 a82 82 0 0 1 164 0 z" fill="url(#sphere)"/>
  <ellipse cx="170" cy="168" rx="26" ry="12" fill="#fff" opacity=".35" transform="rotate(-20 170 168)"/>
  <rect x="150" y="190" width="100" height="30" rx="15" fill="url(#glass)"/>
  ${eye(178, 205, 7)}${eye(200, 205, 7)}${eye(222, 205, 7)}
  <rect x="274" y="128" width="6" height="56" rx="3" fill="url(#steel)" transform="rotate(20 277 184)"/>
  <path d="M286 102 a30 30 0 0 1 36 30 z" fill="url(#white)" stroke="#9aa6bd" stroke-width="2"/>
  <circle cx="306" cy="122" r="4" fill="#2f65e6"/>
  ${arm(122, 238, 64, 214, 12)}
  <rect x="34" y="200" width="34" height="28" rx="6" fill="url(#amber)"/><rect x="22" y="206" width="14" height="5" rx="2" fill="#7d8aa5"/><rect x="22" y="217" width="14" height="5" rx="2" fill="#7d8aa5"/>`;

// EMM: exceptional medical machine
robots.EMM = () => `
  ${shadow(200, 110)}
  <ellipse cx="200" cy="350" rx="74" ry="14" fill="url(#glow)" opacity=".8"/>
  <path d="M146 340 q-6 -10 6 -14 h96 q12 4 6 14 z" fill="url(#steel)"/>
  ${arm(146, 210, 92, 246)}${hand(90, 248, 12)}
  <rect x="64" y="244" width="22" height="10" rx="5" fill="url(#teal)" transform="rotate(30 75 249)"/>
  ${arm(254, 210, 312, 180)}${hand(314, 178, 12)}
  <circle cx="334" cy="166" r="16" fill="url(#glow)"/><circle cx="334" cy="166" r="7" fill="#9ff0ff"/>
  <rect x="138" y="170" width="124" height="160" rx="56" fill="url(#whiteSide)"/>
  <rect x="180" y="212" width="40" height="76" rx="10" fill="url(#teal)"/><rect x="162" y="230" width="76" height="40" rx="10" fill="url(#teal)"/>
  <rect x="186" y="218" width="28" height="64" rx="7" fill="#fff" opacity=".25"/>
  ${shine(150, 184, 14, 80, 7)}
  <ellipse cx="200" cy="122" rx="78" ry="64" fill="url(#whiteSphere)"/>
  <rect x="144" y="100" width="112" height="50" rx="25" fill="url(#glass)"/>
  ${eye(176, 125, 9)}${eye(224, 125, 9)}
  <rect x="190" y="56" width="20" height="16" rx="6" fill="url(#teal)"/>
  <rect x="116" y="112" width="12" height="28" rx="6" fill="url(#teal)"/><rect x="272" y="112" width="12" height="28" rx="6" fill="url(#teal)"/>`;

// SHCE: strategic human control emulator, diplomatic protocol assistant
robots.SHCE = () => `
  ${shadow(200, 100)}
  <rect x="164" y="280" width="28" height="74" rx="13" fill="url(#navy)"/><rect x="208" y="280" width="28" height="74" rx="13" fill="url(#navy)"/>
  <rect x="152" y="344" width="44" height="18" rx="9" fill="#0f1d35"/><rect x="204" y="344" width="44" height="18" rx="9" fill="#0f1d35"/>
  ${arm(152, 182, 124, 276, 18)}${hand(124, 282, 15)}
  <rect x="94" y="276" width="44" height="34" rx="6" fill="url(#amber)"/><rect x="108" y="268" width="16" height="10" rx="4" fill="none" stroke="#f08c12" stroke-width="4"/>
  ${arm(248, 182, 300, 116, 18)}${hand(304, 108, 16)}
  <path d="M146 166 h108 q14 0 14 18 l-8 104 h-120 l-8 -104 q0 -18 14 -18 z" fill="url(#navy)"/>
  <path d="M182 166 l18 40 l18 -40 z" fill="url(#white)"/>
  <path d="M200 182 l9 12 l-9 62 l-9 -62 z" fill="url(#blue)"/>
  <circle cx="240" cy="202" r="7" fill="url(#amber)"/>
  ${shine(150, 178, 10, 70, 5)}
  <rect x="186" y="140" width="28" height="30" rx="8" fill="url(#steel)"/>
  <ellipse cx="200" cy="96" rx="54" ry="60" fill="url(#whiteSphere)"/>
  <rect x="160" y="78" width="80" height="36" rx="18" fill="url(#glass)"/>
  ${eye(184, 96, 8)}${eye(216, 96, 8)}
  ${smile(200, 128, 16).replace('#9ff0ff', '#9aa6bd')}`;

// RED: responsive enforcer droid, armored security
robots.RED = () => `
  ${shadow(200, 130)}
  <rect x="140" y="270" width="46" height="84" rx="16" fill="url(#steel)"/><rect x="214" y="270" width="46" height="84" rx="16" fill="url(#steel)"/>
  <rect x="128" y="336" width="66" height="26" rx="12" fill="url(#navy)"/><rect x="206" y="336" width="66" height="26" rx="12" fill="url(#navy)"/>
  ${arm(118, 178, 92, 260, 26)}${hand(92, 270, 20)}
  <path d="M248 200 l68 -16 v70 q0 44 -34 62 q-34 -18 -34 -62 z" fill="url(#blue)" transform="translate(26 6)"/>
  <path d="M308 230 l6 14 h15 l-12 9 l5 15 l-14 -9 l-13 9 l5 -15 l-12 -9 h15 z" fill="#fff" opacity=".9" transform="translate(0 0)"/>
  <path d="M110 150 h180 q18 0 18 22 v60 q0 50 -50 50 h-116 q-50 0 -50 -50 v-60 q0 -22 18 -22 z" fill="url(#navy)"/>
  <path d="M134 168 h132 q10 0 10 12 v52 q0 30 -30 30 h-92 q-30 0 -30 -30 v-52 q0 -12 10 -12 z" fill="url(#whiteSide)"/>
  <rect x="176" y="190" width="48" height="48" rx="14" fill="url(#navy)"/><circle cx="200" cy="214" r="12" fill="url(#glowAmber)"/><circle cx="200" cy="214" r="6" fill="#ffd56b"/>
  ${bolt(146, 182)}${bolt(254, 182)}
  <rect x="140" y="64" width="120" height="92" rx="34" fill="url(#navy)"/>
  <rect x="152" y="98" width="96" height="22" rx="11" fill="#0b1529"/>
  <rect x="158" y="104" width="84" height="10" rx="5" fill="#ffc24d"/><rect x="152" y="94" width="96" height="30" rx="15" fill="url(#glowAmber)" opacity=".45"/>
  ${shine(152, 72, 54, 10, 5)}`;

// RMC: robotic mining cyborg with headlamp and drill
robots.RMC = () => `
  ${shadow(200, 130)}
  <path d="M70 352 l20 -30 l24 18 l-10 22 z" fill="url(#peri)"/><path d="M90 322 l24 18 l-6 -26 z" fill="#d8dbff"/>
  <rect x="150" y="280" width="36" height="66" rx="12" fill="url(#navy)"/><rect x="214" y="280" width="36" height="66" rx="12" fill="url(#navy)"/>
  <rect x="140" y="338" width="56" height="24" rx="10" fill="url(#amber)"/><rect x="204" y="338" width="56" height="24" rx="10" fill="url(#amber)"/>
  ${arm(140, 196, 98, 262, 20)}${hand(96, 268, 16)}
  ${arm(260, 196, 300, 236, 20)}${joint(300, 236, 16, 'url(#navy)')}
  <path d="M308 222 l70 26 l-70 26 z" fill="url(#steel)"/>
  <path d="M322 228 l-4 40 M338 234 l-4 28 M354 240 l-3 16" stroke="#7d8aa5" stroke-width="3"/>
  <rect x="136" y="166" width="128" height="124" rx="30" fill="url(#whiteSide)"/>
  ${[0, 1, 2, 3, 4].map(i => `<path d="M${144 + i * 24} 262 l16 -16 h10 l-16 16 z" fill="${i % 2 ? '#0f1d35' : '#f6a623'}"/>`).join('')}
  <rect x="168" y="190" width="64" height="40" rx="12" fill="url(#navy)"/><rect x="178" y="202" width="44" height="6" rx="3" fill="#ffc24d"/><rect x="178" y="214" width="30" height="6" rx="3" fill="#7fe3ff"/>
  <rect x="146" y="82" width="108" height="88" rx="30" fill="url(#whiteSphere)"/>
  <rect x="158" y="108" width="84" height="40" rx="20" fill="url(#glass)"/>
  ${eye(184, 128, 8)}${eye(216, 128, 8)}
  <path d="M136 98 q64 -64 128 0 v8 h-128 z" fill="url(#amber)"/>
  <rect x="188" y="62" width="24" height="18" rx="6" fill="url(#navy)"/>
  <circle cx="200" cy="58" r="30" fill="url(#glowAmber)" opacity=".8"/><circle cx="200" cy="66" r="7" fill="#fff6cf"/>`;

// STAN-1: Stan, observability guru with a chart screen and magnifier
robots['STAN-1'] = () => `
  ${shadow(200, 110)}
  <rect x="160" y="300" width="30" height="50" rx="12" fill="url(#steel)"/><rect x="210" y="300" width="30" height="50" rx="12" fill="url(#steel)"/>
  <ellipse cx="175" cy="354" rx="26" ry="11" fill="url(#navy)"/><ellipse cx="225" cy="354" rx="26" ry="11" fill="url(#navy)"/>
  ${arm(136, 234, 96, 272, 16)}${hand(94, 276, 14)}
  ${arm(264, 230, 300, 196, 16)}${hand(302, 192, 14)}
  <circle cx="322" cy="168" r="24" fill="#dff4ff" opacity=".7" stroke="url(#navy)" stroke-width="7"/><ellipse cx="314" cy="160" rx="8" ry="5" fill="#fff" transform="rotate(-30 314 160)"/>
  <ellipse cx="200" cy="254" rx="72" ry="64" fill="url(#whiteSphere)"/>
  <circle cx="200" cy="258" r="20" fill="url(#blue)"/><text x="200" y="265" font-family="Arial, sans-serif" font-weight="700" font-size="20" fill="#fff" text-anchor="middle">S</text>
  <rect x="112" y="72" width="176" height="128" rx="44" fill="url(#whiteSphere)"/>
  <rect x="128" y="88" width="144" height="96" rx="30" fill="url(#glass)"/>
  <polyline points="142,160 166,146 186,152 208,122 228,132 252,108" fill="none" stroke="#7fe3ff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="252" cy="108" r="6" fill="#ffd56b"/>
  <path d="M140 170 h120" stroke="#3a4d78" stroke-width="2"/>
  ${shine(124, 80, 70, 8, 4)}
  ${antenna(200, 74, 16)}`;

// CNA: cybernated neutralization android, a hovering air-freshener bot
robots.CNA = () => `
  ${shadow(200, 80, 368)}
  <ellipse cx="200" cy="318" rx="62" ry="12" fill="url(#glow)" opacity=".7"/>
  <rect x="194" y="74" width="12" height="40" rx="6" fill="url(#steel)"/>
  <ellipse cx="200" cy="72" rx="90" ry="12" fill="url(#peri)" opacity=".9"/>
  <ellipse cx="200" cy="72" rx="16" ry="10" fill="url(#navy)"/>
  <circle cx="200" cy="208" r="102" fill="url(#whiteSphere)"/>
  <ellipse cx="160" cy="150" rx="34" ry="18" fill="#fff" opacity=".7" transform="rotate(-25 160 150)"/>
  <path d="M106 236 a96 96 0 0 0 188 0 z" fill="url(#teal)" opacity=".9"/>
  <rect x="138" y="164" width="124" height="54" rx="27" fill="url(#glass)"/>
  <path d="M158 194 q12 -14 24 0" stroke="#9ff0ff" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M218 194 q12 -14 24 0" stroke="#9ff0ff" stroke-width="5" fill="none" stroke-linecap="round"/>
  <rect x="290" y="208" width="34" height="18" rx="8" fill="url(#steel)"/>
  ${[[346, 200, 6], [360, 222, 5], [342, 236, 4], [372, 196, 3.5], [378, 236, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#7ef0e0"/>`).join('')}
  <path d="M352 168 q-18 -4 -22 -22 q20 2 22 22 z" fill="url(#teal)"/><path d="M372 260 q-16 0 -22 -16 q18 -2 22 16 z" fill="url(#teal)"/>`;

// placeholder for unknown SKUs
robots.placeholder = () => `
  ${shadow(200, 100)}
  <rect x="130" y="120" width="140" height="120" rx="40" fill="url(#whiteSphere)" opacity=".9"/>
  <rect x="150" y="150" width="100" height="44" rx="22" fill="#c7d1e3"/>
  <rect x="150" y="236" width="100" height="110" rx="36" fill="url(#white)" opacity=".9"/>
  <text x="200" y="182" font-family="Arial, sans-serif" font-weight="700" font-size="28" fill="#fff" text-anchor="middle">?</text>`;

// ---------------------------------------------------------------- render
async function main() {
    const outDir = path.join(__dirname, '..', 'static', 'images');
    const svgDir = path.join(__dirname, 'svg');
    fs.mkdirSync(svgDir, { recursive: true });
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
    for (const [sku, draw] of Object.entries(robots)) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="600" height="600">${DEFS}${draw()}</svg>`;
        fs.writeFileSync(path.join(svgDir, sku + '.svg'), svg);
        await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
        await page.screenshot({ path: path.join(outDir, sku + '.png'), omitBackground: true, clip: { x: 0, y: 0, width: 600, height: 600 } });
        console.log('drew', sku);
    }
    await browser.close();
}

if (require.main === module) { main().catch(e => { console.error(e); process.exit(1); }); }
module.exports = { robots, DEFS };
