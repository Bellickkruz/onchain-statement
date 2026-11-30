// Hand-drawn tier mascots, each in a 400 x 340 box. Flat, chunky, a little silly.
const eye = (x, y, r = 16, look = 4) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + look}" cy="${y + 2}" r="${r * 0.55}" fill="#0b1020"/><circle cx="${x + look + r * 0.22}" cy="${y - r * 0.18}" r="${r * 0.2}" fill="#fff"/>`;
const smile = (x, y, w = 22) => `<path d="M${x - w / 2} ${y} q${w / 2} ${w * 0.55} ${w} 0" stroke="#0b1020" stroke-width="5" fill="none" stroke-linecap="round"/>`;
const blush = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="13" ry="7" fill="#ff7ab6" opacity=".55"/>`;

export const CREATURES = {
  plankton: () => {
    let cilia = "";
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const x1 = 200 + Math.cos(a) * 112, y1 = 175 + Math.sin(a) * 96;
      const x2 = 200 + Math.cos(a) * 138, y2 = 175 + Math.sin(a) * 120;
      cilia += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#b8ff7a" stroke-width="6" stroke-linecap="round"/>`;
    }
    return `${cilia}<ellipse cx="200" cy="175" rx="115" ry="100" fill="#8ef05a"/><ellipse cx="200" cy="175" rx="115" ry="100" fill="none" stroke="#5fcf3a" stroke-width="8"/>
      <ellipse cx="160" cy="130" rx="34" ry="20" fill="#d6ffb8" opacity=".7"/><circle cx="245" cy="225" r="10" fill="#5fcf3a"/><circle cx="270" cy="200" r="6" fill="#5fcf3a"/><circle cx="140" cy="230" r="7" fill="#5fcf3a"/>
      ${eye(168, 170, 20)}${eye(232, 170, 20)}${smile(200, 205, 30)}${blush(140, 200)}${blush(260, 200)}`;
  },
  shrimp: () => {
    const segs = [[260, 120, 52], [228, 172, 50], [200, 218, 46], [160, 246, 40], [118, 252, 33], [82, 236, 26]];
    let body = segs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ff7f8f"/>`).join("");
    body += segs.slice(0, 5).map(([x, y, r]) => `<path d="M${x - r * 0.6} ${y + r * 0.7} q${r * 0.6} ${-r * 0.25} ${r * 1.2} 0" stroke="#e0566c" stroke-width="5" fill="none"/>`).join("");
    let legs = "";
    for (let i = 0; i < 5; i++) legs += `<line x1="${250 - i * 30}" y1="${170 + i * 16}" x2="${262 - i * 30}" y2="${214 + i * 14}" stroke="#ff9fae" stroke-width="7" stroke-linecap="round"/>`;
    return `${legs}<path d="M80 236 l-46 -34 l14 44 l-22 30 z" fill="#ff9fae"/><path d="M290 96 q70 -70 100 -40" stroke="#ff9fae" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M300 110 q80 -30 92 10" stroke="#ff9fae" stroke-width="6" fill="none" stroke-linecap="round"/>
      ${body}<path d="M300 112 l34 8 l-30 14 z" fill="#ff9fae"/>${eye(272, 106, 18, 5)}${smile(282, 140, 18)}`;
  },
  crab: () => {
    let legs = "";
    for (let i = 0; i < 3; i++) {
      legs += `<path d="M${130 - i * 6} ${215 + i * 18} q-50 ${10 + i * 6} -66 ${50 + i * 8}" stroke="#e8463a" stroke-width="12" fill="none" stroke-linecap="round"/>`;
      legs += `<path d="M${270 + i * 6} ${215 + i * 18} q50 ${10 + i * 6} 66 ${50 + i * 8}" stroke="#e8463a" stroke-width="12" fill="none" stroke-linecap="round"/>`;
    }
    const claw = (x, s) => {
      const cx = x - 46 * s, cy = 78;
      return `<path d="M${x} 175 q${-10 * s} -50 ${-46 * s} -80" stroke="#e8463a" stroke-width="18" fill="none" stroke-linecap="round"/>
      <g transform="translate(${cx} ${cy}) rotate(${-30 * s})">
        <ellipse cx="0" cy="-16" rx="40" ry="24" fill="#ff5a4e"/>
        <ellipse cx="${-6 * s}" cy="20" rx="30" ry="17" fill="#ff5a4e"/>
        <ellipse cx="${-10 * s}" cy="-22" rx="14" ry="7" fill="#ff8a80"/>
      </g>`;
    };
    return `${legs}${claw(112, 1)}${claw(288, -1)}
      <ellipse cx="200" cy="205" rx="130" ry="82" fill="#ff5a4e"/><ellipse cx="200" cy="225" rx="96" ry="44" fill="#ff7a6e"/>
      <line x1="170" y1="130" x2="164" y2="96" stroke="#e8463a" stroke-width="10"/><line x1="230" y1="130" x2="236" y2="96" stroke="#e8463a" stroke-width="10"/>
      ${eye(162, 88, 20)}${eye(238, 88, 20)}${smile(200, 196, 40)}${blush(150, 200)}${blush(250, 200)}`;
  },
  octopus: () => {
    let t = "";
    const xs = [98, 140, 182, 222, 262, 304];
    xs.forEach((x, i) => {
      const s = i % 2 ? 1 : -1;
      t += `<path d="M${x} 190 q${20 * s} 50 ${-6 * s} 90 q${-18 * s} 30 ${12 * s} 40" stroke="#9b55f0" stroke-width="30" fill="none" stroke-linecap="round"/>`;
      t += `<circle cx="${x - 4 * s}" cy="${270}" r="5" fill="#d9b8ff"/><circle cx="${x + 2 * s}" cy="${300}" r="4" fill="#d9b8ff"/>`;
    });
    return `${t}<path d="M70 200 q0 -170 130 -170 q130 0 130 170 q-130 26 -260 0 z" fill="#b06cff"/>
      <ellipse cx="150" cy="80" rx="30" ry="18" fill="#d9b8ff" opacity=".7"/>
      ${eye(160, 140, 24)}${eye(240, 140, 24)}${smile(200, 180, 30)}${blush(126, 172)}${blush(274, 172)}`;
  },
  fish: () => `<path d="M80 170 l-60 -70 q-10 70 0 140 z" fill="#ff8c1a"/>
      <path d="M190 70 q40 -50 90 -10 l-30 40 z" fill="#ff8c1a"/><path d="M200 270 q20 40 70 30 l-30 -40 z" fill="#ff8c1a"/>
      <ellipse cx="210" cy="170" rx="150" ry="105" fill="#ffa53a"/>
      <path d="M150 72 q-40 98 0 196" stroke="#fff" stroke-width="26" fill="none"/><path d="M150 72 q-40 98 0 196" stroke="#0b1020" stroke-width="30" fill="none" opacity=".15"/>
      <path d="M255 76 q-30 94 0 188" stroke="#fff" stroke-width="22" fill="none"/>
      <path d="M90 130 q-14 40 0 80" stroke="#fff" stroke-width="16" fill="none"/>
      ${eye(305, 140, 22, 5)}${smile(320, 200, 26)}`,
  dolphin: () => `<path d="M40 250 q-10 -40 30 -60 q-20 50 10 80 z" fill="#5e94d6"/><path d="M60 210 q-40 0 -50 40 q40 0 70 -20 z" fill="#5e94d6"/>
      <path d="M60 220 q60 -170 230 -140 q60 14 90 44 q14 14 -6 22 l-60 10 q-40 70 -150 86 q-70 10 -104 -22 z" fill="#7fb4ec"/>
      <path d="M90 230 q100 30 200 -60 l20 12 q-60 70 -150 84 q-50 6 -70 -36 z" fill="#d8ecff"/>
      <path d="M200 92 q30 -60 70 -70 q-20 40 -10 80 z" fill="#5e94d6"/><path d="M200 210 q-20 50 -60 64 q50 0 84 -40 z" fill="#5e94d6"/>
      ${eye(290, 120, 17, 4)}<path d="M330 148 q20 10 44 -2" stroke="#0b1020" stroke-width="5" fill="none" stroke-linecap="round"/>${blush(300, 150)}`,
  shark: () => `<path d="M40 150 l-30 -90 q50 40 70 100 q-40 60 -80 110 z" fill="#7d8ca3"/>
      <path d="M180 70 q20 -70 60 -70 q-20 50 -10 80 z" fill="#7d8ca3"/>
      <path d="M50 170 q70 -120 230 -100 q80 10 110 70 q10 40 -30 60 q-120 70 -250 30 q-40 -14 -60 -60 z" fill="#98a8bf"/>
      <path d="M80 210 q120 50 250 -10 q20 -10 30 -30 q-40 70 -140 80 q-90 6 -140 -40 z" fill="#eef3fb"/>
      <path d="M300 180 q40 6 70 -10 q-10 40 -60 44 z" fill="#2a0f1f"/>
      <path d="M306 182 l8 10 l8 -8 l8 10 l8 -10 l8 10 l8 -12" stroke="#fff" stroke-width="4" fill="#fff" stroke-linejoin="round"/>
      <path d="M180 190 q-10 50 -50 70 q60 0 90 -50 z" fill="#7d8ca3"/>
      <path d="M248 118 h92 q6 0 6 6 v8 q-2 26 -26 26 h-12 q-18 0 -22 -20 h-4 q-4 20 -22 20 h-10 q-22 0 -24 -26 v-8 q0 -6 6 -6 z" fill="#0b1020"/>
      <path d="M262 126 l14 10 M314 126 l12 10" stroke="#5ff2ff" stroke-width="4" stroke-linecap="round"/>`,
  whale: () => {
    const drops = [[250, 40, 12], [220, 20, 9], [282, 22, 9], [250, 6, 7]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#9fe7ff"/>`).join("");
    return `${drops}<path d="M250 70 q-8 -20 0 -40 q8 20 0 40" fill="#9fe7ff"/>
      <path d="M60 190 l-50 -80 q40 10 60 40 q20 -50 60 -60 q-10 60 -40 100 z" fill="#2f6fe8"/>
      <path d="M70 200 q30 -130 190 -130 q130 0 130 120 q0 100 -170 100 q-120 0 -150 -90 z" fill="#3f86ff"/>
      <path d="M120 250 q100 60 250 -30 q-20 74 -150 76 q-70 0 -100 -46 z" fill="#bfe1ff"/>
      ${[0, 1, 2, 3].map((i) => `<path d="M${170 + i * 40} ${262 - i * 6} q20 10 34 0" stroke="#8fc4ff" stroke-width="5" fill="none"/>`).join("")}
      <path d="M200 230 q-20 50 -70 60 q60 10 100 -40 z" fill="#2f6fe8"/>
      ${eye(300, 160, 18, 4)}${smile(330, 200, 30)}${blush(300, 196)}`;
  },
  humpback: () => {
    const sparkle = (x, y, s) => `<path d="M${x} ${y - s} q${s * 0.15} ${s * 0.85} ${s} ${s} q${-s * 0.85} ${s * 0.15} ${-s} ${s} q${-s * 0.15} ${-s * 0.85} ${-s} ${-s} q${s * 0.85} ${-s * 0.15} ${s} ${-s} z" fill="#ffd84a"/>`;
    return `${sparkle(60, 60, 18)}${sparkle(370, 250, 14)}${sparkle(110, 300, 10)}${sparkle(350, 40, 10)}
      <path d="M40 200 l-34 -90 q40 20 58 56 q24 -56 70 -60 q-14 64 -50 104 z" fill="#1d2b78"/>
      <path d="M56 200 q20 -120 190 -120 q150 0 150 110 q0 100 -190 100 q-130 0 -150 -90 z" fill="#2b3fa8"/>
      ${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${120 + i * 40} ${246 - i * 4} q24 6 40 0" stroke="#6f86e6" stroke-width="5" fill="none"/>`).join("")}
      <path d="M200 236 q-40 70 -120 80 q90 20 150 -64 z" fill="#1d2b78"/>
      <path d="M232 70 l12 -48 l26 30 l22 -40 l22 40 l26 -30 l12 48 z" fill="#ffd84a" stroke="#e0a800" stroke-width="5" stroke-linejoin="round"/>
      <circle cx="268" cy="54" r="6" fill="#ff4f8b"/><circle cx="292" cy="50" r="6" fill="#5ff2ff"/><circle cx="316" cy="54" r="6" fill="#7dff8a"/>
      ${eye(310, 150, 18, 4)}${smile(340, 192, 30)}${blush(312, 186)}`;
  },
};
