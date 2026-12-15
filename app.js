const CARD_W = 1080;
const CARD_H = 1920;
const STORAGE_KEY = 'eme_card_studio_settings_v1';

const canvas = document.getElementById('cardCanvas');
const ctx = canvas.getContext('2d');

// DOM Elements
const els = {
  studentPhotoInput: document.getElementById('studentPhotoInput'),
  studentDropzone: document.getElementById('studentDropzone'),
  studentDropContent: document.getElementById('studentDropContent'),
  studentThumbWrap: document.getElementById('studentThumbWrap'),
  studentThumbImg: document.getElementById('studentThumbImg'),
  studentFileName: document.getElementById('studentFileName'),
  bgStatusBox: document.getElementById('bgStatusBox'),
  bgSpinner: document.getElementById('bgSpinner'),
  bgStatusText: document.getElementById('bgStatusText'),
  bgProgressFill: document.getElementById('bgProgressFill'),
  photoQuickActions: document.getElementById('photoQuickActions'),
  toggleOrigBtn: document.getElementById('toggleOrigBtn'),
  resetPosBtn: document.getElementById('resetPosBtn'),

  companyLogoInput: document.getElementById('companyLogoInput'),
  companyDropzone: document.getElementById('companyDropzone'),
  companyDropContent: document.getElementById('companyDropContent'),
  companyThumbWrap: document.getElementById('companyThumbWrap'),
  companyThumbImg: document.getElementById('companyThumbImg'),
  companyFileName: document.getElementById('companyFileName'),
  companyFallbackText: document.getElementById('companyFallbackText'),

  studentNameInput: document.getElementById('studentNameInput'),
  courseNameInput: document.getElementById('courseNameInput'),
  prefixStudentOf: document.getElementById('prefixStudentOf'),

  photoScale: document.getElementById('photoScale'),
  photoX: document.getElementById('photoX'),
  photoY: document.getElementById('photoY'),
  fadeStrength: document.getElementById('fadeStrength'),
  photoScaleVal: document.getElementById('photoScaleVal'),
  photoXVal: document.getElementById('photoXVal'),
  photoYVal: document.getElementById('photoYVal'),
  fadeStrengthVal: document.getElementById('fadeStrengthVal'),

  badgeTextInput: document.getElementById('badgeTextInput'),
  bgWordInput: document.getElementById('bgWordInput'),
  instituteNameInput: document.getElementById('instituteNameInput'),
  tagline1Input: document.getElementById('tagline1Input'),
  tagline2Input: document.getElementById('tagline2Input'),
  phone1Input: document.getElementById('phone1Input'),
  phone2Input: document.getElementById('phone2Input'),

  downloadPngBtn: document.getElementById('downloadPngBtn'),
  downloadJpgBtn: document.getElementById('downloadJpgBtn'),
};

// App State
const state = {
  studentOrigImg: null,
  studentCutoutImg: null,
  studentTrimBox: null,
  useOriginalPhoto: false,
  companyLogoImg: null,
  bgRemoveModule: null,
  isProcessingBg: false,
};

// Offscreen canvas for masked student photo
const photoLayerCanvas = document.createElement('canvas');
photoLayerCanvas.width = CARD_W;
photoLayerCanvas.height = CARD_H;
const photoLayerCtx = photoLayerCanvas.getContext('2d');

// Load saved institute settings
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    const keys = [
      'badgeTextInput',
      'bgWordInput',
      'instituteNameInput',
      'tagline1Input',
      'tagline2Input',
      'phone1Input',
      'phone2Input',
    ];
    for (const k of keys) {
      if (typeof saved[k] === 'string' && els[k]) {
        els[k].value = saved[k];
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function saveSettings() {
  try {
    const data = {
      badgeTextInput: els.badgeTextInput.value,
      bgWordInput: els.bgWordInput.value,
      instituteNameInput: els.instituteNameInput.value,
      tagline1Input: els.tagline1Input.value,
      tagline2Input: els.tagline2Input.value,
      phone1Input: els.phone1Input.value,
      phone2Input: els.phone2Input.value,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

// Helpers
function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function computeTrimBox(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  octx.drawImage(img, 0, 0);
  const { data } = octx.getImageData(0, 0, w, h);

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  // Sample every 2nd pixel for speed
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const alpha = data[(y * w + x) * 4 + 3];
      if (alpha > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) {
    return { x: 0, y: 0, w, h };
  }

  return {
    x: Math.max(0, minX - 2),
    y: Math.max(0, minY - 2),
    w: Math.min(w, maxX - minX + 4),
    h: Math.min(h, maxY - minY + 4),
  };
}

async function getBgRemovalFn() {
  if (state.bgRemoveModule) return state.bgRemoveModule;

  const cdns = [
    'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.8/+esm',
    'https://esm.sh/@imgly/background-removal@1.5.8',
  ];

  let lastErr = null;
  for (const url of cdns) {
    try {
      const mod = await import(url);
      const fn = mod.removeBackground || mod.default;
      if (typeof fn === 'function') {
        state.bgRemoveModule = fn;
        return fn;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Could not load background removal library');
}

function setBgStatus(text, progressPct = 0, isError = false, done = false) {
  els.bgStatusBox.classList.remove('hidden', 'error');
  if (isError) {
    els.bgStatusBox.classList.add('error');
    els.bgSpinner.classList.add('hidden');
  } else if (done) {
    els.bgSpinner.classList.add('hidden');
  } else {
    els.bgSpinner.classList.remove('hidden');
  }
  els.bgStatusText.textContent = text;
  els.bgProgressFill.style.width = `${Math.max(0, Math.min(100, progressPct))}%`;
}

// Handle Student Photo Upload + Auto BG Removal
async function handleStudentFile(file) {
  if (!file || !file.type.startsWith('image/')) return;

  const origUrl = URL.createObjectURL(file);
  const origImg = await loadImageFromUrl(origUrl);
  state.studentOrigImg = origImg;
  state.studentCutoutImg = null;
  state.studentTrimBox = null;
  state.useOriginalPhoto = false;

  els.studentDropContent.classList.add('hidden');
  els.studentThumbWrap.classList.remove('hidden');
  els.studentThumbImg.src = origUrl;
  els.studentFileName.textContent = file.name;
  els.photoQuickActions.classList.remove('hidden');
  els.toggleOrigBtn.textContent = 'Use Original (No BG Remove)';

  // Render immediately with original while AI BG removal runs
  renderCard();

  state.isProcessingBg = true;
  setBgStatus('Loading AI background remover...', 8);

  try {
    const removeBackground = await getBgRemovalFn();
    const blob = await removeBackground(file, {
      progress: (key, current, total) => {
        if (!total) return;
        const pct = Math.round((current / total) * 100);
        if (key.includes('fetch')) {
          setBgStatus(`Downloading AI model (first time)... ${pct}%`, Math.max(10, pct * 0.65));
        } else {
          setBgStatus(`Removing background... ${pct}%`, 65 + pct * 0.35);
        }
      },
    });

    const cutoutUrl = URL.createObjectURL(blob);
    const cutoutImg = await loadImageFromUrl(cutoutUrl);
    state.studentCutoutImg = cutoutImg;
    state.studentTrimBox = computeTrimBox(cutoutImg);
    els.studentThumbImg.src = cutoutUrl;

    setBgStatus('Background removed automatically!', 100, false, true);
    setTimeout(() => {
      if (!state.isProcessingBg) {
        els.bgStatusBox.classList.add('hidden');
      }
    }, 2200);
  } catch (err) {
    console.error('BG removal failed:', err);
    setBgStatus(
      'Auto BG removal failed (check internet or click "Use Original").',
      0,
      true,
      true
    );
  } finally {
    state.isProcessingBg = false;
    renderCard();
  }
}

// Handle Company Logo Upload
async function handleCompanyFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const img = await loadImageFromUrl(url);
  state.companyLogoImg = img;

  els.companyDropContent.classList.add('hidden');
  els.companyThumbWrap.classList.remove('hidden');
  els.companyThumbImg.src = url;
  els.companyFileName.textContent = file.name;
  renderCard();
}

// Drag & Drop helper
function wireDropzone(dropzoneEl, onFile) {
  ['dragenter', 'dragover'].forEach((evt) => {
    dropzoneEl.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzoneEl.classList.add('drag-over');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropzoneEl.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzoneEl.classList.remove('drag-over');
    });
  });
  dropzoneEl.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) onFile(file);
  });
}

// ==================== CANVAS RENDERER ====================

function drawBackground() {
  // Base vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  grad.addColorStop(0.0, '#051538');
  grad.addColorStop(0.22, '#092B6E');
  grad.addColorStop(0.55, '#0F74CC');
  grad.addColorStop(0.82, '#1FA3E6');
  grad.addColorStop(1.0, '#38BDF8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Soft radial cyan glow behind the person
  const glow = ctx.createRadialGradient(CARD_W * 0.5, CARD_H * 0.56, 40, CARD_W * 0.5, CARD_H * 0.56, 620);
  glow.addColorStop(0, 'rgba(103, 232, 249, 0.34)');
  glow.addColorStop(0.6, 'rgba(56, 189, 248, 0.12)');
  glow.addColorStop(1, 'rgba(14, 116, 204, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Flowing sine-wave mesh lines in mid-background
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.14)';
  ctx.lineWidth = 2;
  const lineCount = 22;
  for (let i = 0; i < lineCount; i++) {
    ctx.beginPath();
    const offset = i * 11;
    for (let x = -40; x <= CARD_W + 40; x += 24) {
      const t = x / CARD_W;
      const y =
        910 +
        Math.sin(t * Math.PI * 2.4 + i * 0.09) * (95 + i * 2.5) +
        Math.cos(t * Math.PI * 1.2 - i * 0.05) * 45 +
        offset * 0.55;
      if (x === -40) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Subtle green/cyan accent streaks on sides
  ctx.save();
  ctx.translate(1030, 415);
  ctx.rotate(-0.35);
  const streakGrad = ctx.createLinearGradient(-80, 0, 80, 0);
  streakGrad.addColorStop(0, 'rgba(52, 211, 153, 0)');
  streakGrad.addColorStop(0.5, 'rgba(52, 211, 153, 0.55)');
  streakGrad.addColorStop(1, 'rgba(52, 211, 153, 0)');
  ctx.fillStyle = streakGrad;
  ctx.fillRect(-90, -14, 180, 28);
  ctx.restore();

  // Halftone dot pattern at bottom corners
  ctx.save();
  const spacing = 22;
  for (let y = CARD_H - 460; y < CARD_H; y += spacing) {
    const vProgress = (y - (CARD_H - 460)) / 460;
    for (let x = 14; x < CARD_W; x += spacing) {
      const edgeDist = Math.min(x, CARD_W - x);
      const hFade = Math.max(0, 1 - edgeDist / 260);
      const intensity = vProgress * hFade;
      if (intensity > 0.08) {
        ctx.fillStyle = `rgba(6, 55, 115, ${Math.min(0.32, intensity * 0.36)})`;
        ctx.beginPath();
        ctx.arc(x, y, 2 + intensity * 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawEmeLogo(x, y, scale = 1, showTagline = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Graduation cap + book emblem
  ctx.fillStyle = '#FFFFFF';
  // Cap diamond
  ctx.beginPath();
  ctx.moveTo(46, 0);
  ctx.lineTo(92, 20);
  ctx.lineTo(46, 40);
  ctx.lineTo(0, 20);
  ctx.closePath();
  ctx.fill();

  // Tassel
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(84, 22);
  ctx.lineTo(84, 44);
  ctx.stroke();

  // Open book / base below cap
  ctx.beginPath();
  ctx.moveTo(18, 32);
  ctx.lineTo(46, 45);
  ctx.lineTo(74, 32);
  ctx.lineTo(74, 52);
  ctx.quadraticCurveTo(60, 62, 46, 56);
  ctx.quadraticCurveTo(32, 62, 18, 52);
  ctx.closePath();
  ctx.fill();

  const instName = (els.instituteNameInput.value || 'EME ACADEMY').trim().toUpperCase();

  if (!showTagline) {
    // Top-left stacked style: EME / ACADEMY
    const parts = instName.split(/\s+/);
    const line1 = parts[0] || 'EME';
    const line2 = parts.slice(1).join(' ') || 'ACADEMY';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 38px "Montserrat", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(line1, 104, 2);

    ctx.font = '600 18px "Montserrat", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(line2, 105, 42);
  } else {
    // Bottom-left inline style with tagline
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 32px "Montserrat", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(instName, 102, 0);

    const t1 = (els.tagline1Input.value || '').trim().toUpperCase();
    const t2 = (els.tagline2Input.value || '').trim().toUpperCase();
    ctx.font = '600 15.5px "Montserrat", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    if (t1) ctx.fillText(t1, 103, 36);
    if (t2) ctx.fillText(t2, 103, 55);
  }

  ctx.restore();
}

function drawHeaderAndPlacedText() {
  // Top-left EME Academy logo
  drawEmeLogo(78, 86, 1.05, false);

  // Stacked "PLACED" typography
  const word = (els.bgWordInput.value || 'PLACED').trim().toUpperCase();
  const opacities = [0.96, 0.62, 0.36, 0.16];
  const startY = 360;
  const stepY = 185;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 228px "Montserrat", sans-serif';

  // Auto-fit if word is longer than 6 chars
  const measured = ctx.measureText(word).width;
  const maxWidth = CARD_W - 110;
  const fontScale = measured > maxWidth ? maxWidth / measured : 1;

  for (let i = 0; i < opacities.length; i++) {
    ctx.save();
    ctx.translate(CARD_W / 2, startY + i * stepY);
    ctx.scale(fontScale, fontScale);
    ctx.fillStyle = `rgba(255, 255, 255, ${opacities[i]})`;
    ctx.fillText(word, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // Tilted green "Congratulations" badge
  const badgeText = (els.badgeTextInput.value || 'Congratulations').trim();
  if (badgeText) {
    ctx.save();
    ctx.translate(CARD_W / 2 + 12, 232);
    ctx.rotate(-0.085); // ~ -4.9 deg
    ctx.font = '800 50px "Montserrat", sans-serif';
    const textW = ctx.measureText(badgeText).width;
    const padX = 36;
    const boxW = Math.max(320, textW + padX * 2);
    const boxH = 82;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;

    ctx.fillStyle = '#7AC142';
    ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, 0, 2);
    ctx.restore();
  }
}

function drawStudentPhoto() {
  const img =
    !state.useOriginalPhoto && state.studentCutoutImg
      ? state.studentCutoutImg
      : state.studentOrigImg;

  if (!img) {
    // Draw subtle placeholder silhouette prompt
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.roundRect(240, 440, 600, 780, 36);
    ctx.fill();
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = '700 34px "Montserrat", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('UPLOAD STUDENT PHOTO', CARD_W / 2, 815);
    ctx.font = '500 24px "Inter", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillText('Background will be removed automatically', CARD_W / 2, 862);
    ctx.restore();
    return;
  }

  const trim =
    !state.useOriginalPhoto && state.studentTrimBox
      ? state.studentTrimBox
      : { x: 0, y: 0, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height };

  const userScale = Number(els.photoScale.value) / 100;
  const offsetX = Number(els.photoX.value);
  const offsetY = Number(els.photoY.value);
  const fadePct = Number(els.fadeStrength.value) / 100;

  // Target area: from y=340 down to y=1740, centered horizontally
  const targetH = 1360;
  const targetW = 980;
  const baseScale = Math.min(targetW / trim.w, targetH / trim.h);
  // Make sure portrait fills nicely
  const drawW = trim.w * baseScale * userScale;
  const drawH = trim.h * baseScale * userScale;

  const drawX = (CARD_W - drawW) / 2 + offsetX;
  const drawY = 345 + offsetY;

  // Render onto offscreen layer so we can apply clean bottom alpha fade
  photoLayerCtx.clearRect(0, 0, CARD_W, CARD_H);
  photoLayerCtx.save();
  photoLayerCtx.drawImage(
    img,
    trim.x,
    trim.y,
    trim.w,
    trim.h,
    drawX,
    drawY,
    drawW,
    drawH
  );

  // Soft bottom fade mask so torso blends into the blue background
  if (fadePct > 0.01) {
    const photoBottom = Math.min(CARD_H - 140, drawY + drawH);
    const fadeStart = photoBottom - drawH * fadePct;
    photoLayerCtx.globalCompositeOperation = 'destination-in';
    const maskGrad = photoLayerCtx.createLinearGradient(0, fadeStart, 0, photoBottom);
    maskGrad.addColorStop(0, 'rgba(0, 0, 0, 1)');
    maskGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.55)');
    maskGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    photoLayerCtx.fillStyle = maskGrad;
    photoLayerCtx.fillRect(0, 0, CARD_W, CARD_H);
  }
  photoLayerCtx.restore();

  ctx.drawImage(photoLayerCanvas, 0, 0);
}

function drawStudentTextAndCompany() {
  const studentName = (els.studentNameInput.value || '').trim().toUpperCase();
  const rawCourse = (els.courseNameInput.value || '').trim().toUpperCase();
  const courseLine =
    rawCourse && els.prefixStudentOf.checked && !rawCourse.startsWith('STUDENT OF ')
      ? `STUDENT OF ${rawCourse}`
      : rawCourse;

  // Subtle bottom readability gradient behind text
  const readGrad = ctx.createLinearGradient(0, 1260, 0, 1650);
  readGrad.addColorStop(0, 'rgba(6, 38, 92, 0)');
  readGrad.addColorStop(0.45, 'rgba(10, 82, 160, 0.35)');
  readGrad.addColorStop(1, 'rgba(15, 116, 204, 0)');
  ctx.fillStyle = readGrad;
  ctx.fillRect(0, 1260, CARD_W, 390);

  // Student Name
  if (studentName) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fontSize = 66;
    ctx.font = `900 ${fontSize}px "Montserrat", sans-serif`;
    while (ctx.measureText(studentName).width > CARD_W - 120 && fontSize > 34) {
      fontSize -= 2;
      ctx.font = `900 ${fontSize}px "Montserrat", sans-serif`;
    }
    ctx.shadowColor = 'rgba(4, 20, 56, 0.65)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(studentName, CARD_W / 2, 1398);
    ctx.restore();
  }

  // Course Line
  if (courseLine) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fontSize = 36;
    ctx.font = `600 ${fontSize}px "Montserrat", sans-serif`;
    while (ctx.measureText(courseLine).width > CARD_W - 140 && fontSize > 22) {
      fontSize -= 1;
      ctx.font = `600 ${fontSize}px "Montserrat", sans-serif`;
    }
    ctx.shadowColor = 'rgba(4, 20, 56, 0.65)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.fillText(courseLine, CARD_W / 2, 1462);
    ctx.restore();
  }

  // White Rounded Company Logo Card
  const boxW = 370;
  const boxH = 148;
  const boxX = (CARD_W - boxW) / 2;
  const boxY = 1525;

  ctx.save();
  ctx.shadowColor = 'rgba(3, 24, 66, 0.35)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 24);
  ctx.fill();
  ctx.restore();

  if (state.companyLogoImg) {
    const padX = 28;
    const padY = 18;
    const availW = boxW - padX * 2;
    const availH = boxH - padY * 2;
    const iw = state.companyLogoImg.naturalWidth || state.companyLogoImg.width;
    const ih = state.companyLogoImg.naturalHeight || state.companyLogoImg.height;
    const s = Math.min(availW / iw, availH / ih);
    const dw = iw * s;
    const dh = ih * s;
    ctx.drawImage(
      state.companyLogoImg,
      boxX + (boxW - dw) / 2,
      boxY + (boxH - dh) / 2,
      dw,
      dh
    );
  } else {
    const fallback = (els.companyFallbackText.value || 'COMPANY LOGO').trim();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = els.companyFallbackText.value ? '#0F172A' : '#94A3B8';
    ctx.font = els.companyFallbackText.value
      ? '800 28px "Montserrat", sans-serif'
      : '600 24px "Inter", sans-serif';
    ctx.fillText(fallback, CARD_W / 2, boxY + boxH / 2, boxW - 40);
    ctx.restore();
  }
}

function drawPhoneIcon(cx, cy, r) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Simple phone handset inside circle
  ctx.fillStyle = '#FFFFFF';
  ctx.translate(cx, cy);
  ctx.rotate(-0.35);
  ctx.beginPath();
  ctx.roundRect(-7, -9, 5, 18, 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-7, -9, 10, 5, 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-7, 4, 10, 5, 2);
  ctx.fill();
  ctx.restore();
}

function drawFooter() {
  // Bottom-left EME Academy + Tagline
  drawEmeLogo(52, 1776, 0.88, true);

  // Bottom-right Phone numbers
  const p1 = (els.phone1Input.value || '').trim();
  const p2 = (els.phone2Input.value || '').trim();
  const rightX = CARD_W - 52;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 28px "Montserrat", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  if (p1) {
    const w1 = ctx.measureText(p1).width;
    drawPhoneIcon(rightX - w1 - 30, 1796, 17);
    ctx.fillText(p1, rightX, 1797);
  }
  if (p2) {
    const w2 = ctx.measureText(p2).width;
    drawPhoneIcon(rightX - w2 - 30, 1844, 17);
    ctx.fillText(p2, rightX, 1845);
  }
  ctx.restore();
}

function renderCard() {
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  drawBackground();
  drawHeaderAndPlacedText();
  drawStudentPhoto();
  drawStudentTextAndCompany();
  drawFooter();
}

// Export Download
function downloadCard(format = 'png') {
  const rawName = (els.studentNameInput.value || 'STUDENT')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-');
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const dataUrl = canvas.toDataURL(mime, 0.96);

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `EME-PLACED-${rawName || 'CARD'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// Wire Events
els.studentPhotoInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) handleStudentFile(file);
});

els.companyLogoInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) handleCompanyFile(file);
});

wireDropzone(els.studentDropzone, handleStudentFile);
wireDropzone(els.companyDropzone, handleCompanyFile);

els.toggleOrigBtn.addEventListener('click', () => {
  state.useOriginalPhoto = !state.useOriginalPhoto;
  els.toggleOrigBtn.textContent = state.useOriginalPhoto
    ? 'Use AI Cutout (BG Removed)'
    : 'Use Original (No BG Remove)';
  renderCard();
});

els.resetPosBtn.addEventListener('click', () => {
  els.photoScale.value = 100;
  els.photoX.value = 0;
  els.photoY.value = 0;
  els.fadeStrength.value = 32;
  syncSliderLabels();
  renderCard();
});

function syncSliderLabels() {
  els.photoScaleVal.textContent = `${els.photoScale.value}%`;
  els.photoXVal.textContent = els.photoX.value;
  els.photoYVal.textContent = els.photoY.value;
  els.fadeStrengthVal.textContent = `${els.fadeStrength.value}%`;
}

[
  els.studentNameInput,
  els.courseNameInput,
  els.prefixStudentOf,
  els.companyFallbackText,
  els.photoScale,
  els.photoX,
  els.photoY,
  els.fadeStrength,
  els.badgeTextInput,
  els.bgWordInput,
  els.instituteNameInput,
  els.tagline1Input,
  els.tagline2Input,
  els.phone1Input,
  els.phone2Input,
].forEach((input) => {
  input.addEventListener('input', () => {
    syncSliderLabels();
    saveSettings();
    renderCard();
  });
  input.addEventListener('change', () => {
    syncSliderLabels();
    saveSettings();
    renderCard();
  });
});

els.downloadPngBtn.addEventListener('click', () => downloadCard('png'));
els.downloadJpgBtn.addEventListener('click', () => downloadCard('jpeg'));

// Init
loadSettings();
syncSliderLabels();
document.fonts.ready.then(() => {
  renderCard();
});
renderCard();
