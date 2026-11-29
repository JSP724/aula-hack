// Procedural "code monster" avatars, deterministic from a numeric seed.
(function () {
  function rng(seed) {
    let a = Number(seed) >>> 0 || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const COLORS = ['#7c5cff', '#22b07d', '#ff7a59', '#4fc3f7', '#f5a623', '#ef5a8f', '#3dc7b4', '#9b6bff', '#5c7cff', '#ffb02e', '#8bc34a', '#ff6f91'];
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(v + amt))));
    return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  }

  function avatarSVG(seed) {
    const r = rng(seed);
    const body = pick(r, COLORS), dark = shade(body, -45), light = shade(body, 60);
    const shape = Math.floor(r() * 3);
    const eyes = 1 + Math.floor(r() * 3);
    const top = Math.floor(r() * 4);
    const mouth = Math.floor(r() * 4);
    const belly = r() > 0.5;
    let s = '';

    // top decoration (behind body)
    if (top === 1) s += `<path d="M30 30 L22 6 L42 24 Z M70 30 L78 6 L58 24 Z" fill="${dark}"/>`;
    if (top === 2) s += `<line x1="38" y1="26" x2="30" y2="6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/><circle cx="30" cy="6" r="5" fill="${light}"/>
                         <line x1="62" y1="26" x2="70" y2="6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/><circle cx="70" cy="6" r="5" fill="${light}"/>`;
    if (top === 3) s += `<circle cx="24" cy="30" r="12" fill="${dark}"/><circle cx="76" cy="30" r="12" fill="${dark}"/>`;

    // body
    if (shape === 0) s += `<ellipse cx="50" cy="58" rx="38" ry="38" fill="${body}"/>`;
    if (shape === 1) s += `<rect x="13" y="20" width="74" height="76" rx="26" fill="${body}"/>`;
    if (shape === 2) s += `<path d="M50 16 C80 16 90 46 90 70 C90 92 72 96 50 96 C28 96 10 92 10 70 C10 46 20 16 50 16 Z" fill="${body}"/>`;
    if (belly) s += `<ellipse cx="50" cy="80" rx="22" ry="14" fill="${light}" opacity=".55"/>`;

    // eyes
    const eyeY = 50;
    const eyeXs = eyes === 1 ? [50] : eyes === 2 ? [36, 64] : [30, 50, 70];
    const er = eyes === 1 ? 14 : eyes === 2 ? 10 : 8;
    for (const x of eyeXs) {
      const y = eyes === 3 && x === 50 ? eyeY - 8 : eyeY;
      s += `<circle cx="${x}" cy="${y}" r="${er}" fill="white"/><circle cx="${x + er * 0.25}" cy="${y + er * 0.15}" r="${er * 0.5}" fill="#2b2540"/><circle cx="${x + er * 0.4}" cy="${y - er * 0.1}" r="${er * 0.17}" fill="white"/>`;
    }

    // mouth
    const my = 72;
    if (mouth === 0) s += `<path d="M38 ${my} Q50 ${my + 12} 62 ${my}" stroke="#2b2540" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    if (mouth === 1) s += `<path d="M36 ${my - 2} Q50 ${my + 16} 64 ${my - 2} Z" fill="#2b2540"/><rect x="45" y="${my - 2}" width="5" height="5" fill="white"/><rect x="51" y="${my - 2}" width="5" height="5" fill="white"/>`;
    if (mouth === 2) s += `<circle cx="50" cy="${my + 2}" r="6" fill="#2b2540"/>`;
    if (mouth === 3) s += `<path d="M38 ${my} Q44 ${my + 6} 50 ${my} Q56 ${my + 6} 62 ${my}" stroke="#2b2540" stroke-width="4" fill="none" stroke-linecap="round"/>`;

    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
  }

  window.avatarHTML = function (seed, size = 64) {
    return `<span class="avatar" style="width:${size}px;height:${size}px">${avatarSVG(seed)}</span>`;
  };
})();
