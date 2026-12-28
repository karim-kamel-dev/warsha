import * as THREE from 'three';
import { OrbitControls } from './OrbitControls.js';
import { GLTFLoader } from './GLTFLoader.js';
import { RoomEnvironment } from './RoomEnvironment.js';
import { MeshoptDecoder } from './meshopt_decoder.module.js';
window.addEventListener('error', e => { document.title = 'ERR ' + (e.message || '') + ' @' + (e.filename||'').split('/').pop() + ':' + e.lineno; });
window.addEventListener('unhandledrejection', e => { document.title = 'REJ ' + (e.reason && (e.reason.message || e.reason)); });
import { LESSONS } from './lessons.js';

const $ = (s) => document.querySelector(s);
const rad = (d) => d * Math.PI / 180;
const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
const norm = (s) => String(s).replace(/[^A-Za-z0-9]+/g, '_').toLowerCase().replace(/^_+|_+$/g, '');
const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };

const STROKE_AR = { power: 'اشتعال ودفع', exhaust: 'عادم', intake: 'سحب', compression: 'ضغط' };
const VIEW_DIRS = {
  fi: [-1, 0.55, 1], fe: [-1, 0.55, -1], ri: [1, 0.55, 1], re: [1, 0.55, -1],
  front: [-1, 0.22, 0.18], rear: [1, 0.22, 0.18], intake: [0.18, 0.3, 1], exhaust: [0.18, 0.3, -1],
  top_i: [0.2, 1, 0.55], top_e: [0.2, 1, -0.55], low_i: [0.2, -0.55, 1], iso: [-1, 0.7, 1]
};

const S = {
  machine: null, rig: null, parts: [], byId: new Map(), systems: [],
  system: null, selected: null, isolated: false, point: null, running: false, theta: 0, rpm: 1,
  explodeTarget: 0, explodeNow: 0, explodeTween: null,
  sectionOn: false, sectionAxis: 'x', sectionValue: 0,
  records: [], byMesh: new Map(), unitRecords: new Map(),
  ready: false, fly: null
};

/* ---------------- three setup ---------------- */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0e13);

const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 40);
camera.position.set(-0.9, 0.55, 0.85);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.09;
controls.rotateSpeed = 0.85;
controls.zoomSpeed = 0.9;
controls.panSpeed = 0.7;
controls.minDistance = 0.18;
controls.maxDistance = 4.5;
controls.target.set(0, 0.1, 0);
controls.addEventListener('start', () => { S.userMoved = true; });

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const key = new THREE.DirectionalLight(0xffffff, 2.1); key.position.set(-1.6, 2.4, 1.8); scene.add(key);
const fill = new THREE.DirectionalLight(0x9ec8ff, 0.9); fill.position.set(2.2, 0.9, -1.4); scene.add(fill);
const rim = new THREE.DirectionalLight(0x66ffd0, 0.5); rim.position.set(0.4, -1.6, -2.0); scene.add(rim);
scene.add(new THREE.HemisphereLight(0xdfefff, 0x101820, 0.55));

const root = new THREE.Group();
scene.add(root);

const clipPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);

/* ---------------- data helpers ---------------- */
function fmt(str) { return str || ''; }

async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(url + ' → ' + r.status);
  return r.json();
}

/* ---------------- home ---------------- */
const SOON = [
  { name_ar: 'ناقل حركة', name_en: 'Transmission', icon: '⚙️' },
  { name_ar: 'فرامل', name_en: 'Brakes', icon: '🛑' },
  { name_ar: 'تعليق', name_en: 'Suspension', icon: '🪛' },
  { name_ar: 'توجيه', name_en: 'Steering', icon: '🎯' },
  { name_ar: 'موتور كهربا وبطارية', name_en: 'EV motor & battery', icon: '⚡' },
  { name_ar: 'مقاتلة F-35', name_en: 'F-35', icon: '✈️' }
];

async function buildHome() {
  const wrap = $('#machineList');
  let list = [];
  try { list = await getJSON('./index.json'); } catch (e) { console.warn(e); }
  wrap.innerHTML = '';
  for (const m of list) {
    const b = document.createElement('button');
    b.className = 'mcard ready';
    b.innerHTML = `<span class="mi">🛠️</span>
      <span class="mt"><b>${m.name_ar}</b><span>${m.parts} قطعة · ${m.systems} أنظمة · موديل حقيقي تدوس على أي قطعة</span></span>
      <span class="go">افتح</span>`;
    b.onclick = () => openMachine(m);
    wrap.appendChild(b);
  }
  for (const s of SOON) {
    if (list.some(m => (m.name_ar || '').includes(s.name_ar) || (s.name_ar || '').includes(m.name_ar))) continue;
    const d = document.createElement('div');
    d.className = 'mcard soon';
    d.innerHTML = `<span class="mi">${s.icon}</span>
      <span class="mt"><b>${s.name_ar}</b><span>${s.name_en} — لسه</span></span>
      <span class="go" style="color:var(--dim2)">قريبًا</span>`;
    wrap.appendChild(d);
  }
}

/* ---------------- open a machine ---------------- */
async function openMachine(entry) {
  $('#home').classList.add('hidden');
  $('#machineView').classList.remove('hidden');
  $('#loading').classList.remove('hidden');
  $('#loadBar').style.width = '4%';
  $('#loadingText').textContent = 'بحمّل بيانات الماكينة…';
  try {
    const machineUrl = entry.machine || 'machine.json';
    S.baseDir = machineUrl.includes('/') ? machineUrl.slice(0, machineUrl.lastIndexOf('/') + 1) : '';
    const machine = await getJSON('./' + machineUrl);
    S.machine = machine;
    S.parts = machine.parts.slice().sort((a, b) => a.order - b.order);
    S.byId = new Map(S.parts.map(p => [p.id, p]));
    S.systems = machine.systems;
    $('#mTitle').textContent = machine.title_ar;
    $('#mSub').textContent = `${machine.parts.length} قطعة · ${machine.systems.length} أنظمة`;
    /* لو الحزمة مش معلّمة غلاف: نعتبر الهاوسنج والأغطية غلاف عشان تنشف وانت بتفكك */
    if (machine.parts && !machine.parts.some(x => x.shell)) {
      for (const pt of machine.parts) {
        if ((pt.layer || 0) <= 1 && /(housing|cover|casing|case|bell)/i.test(pt.id)) pt.shell = true;
      }
    }
    S.rig = null;
    if (entry.rig) {
      try { S.rig = await getJSON('./' + entry.rig); }
      catch (e) { console.warn('مفيش ريج للماكينة دي:', e.message); S.rig = null; }
    }
    const canRun = !!(S.rig && S.rig.kin);
    const runBtnEl = document.querySelector('[data-tool="run"]');
    if (runBtnEl) runBtnEl.classList.toggle('hidden', !canRun);
    buildSystemsRail();
    buildPartsList();
    buildLessons();
    $('#loadingText').textContent = 'بحمّل الموديل ثلاثي الأبعاد…';
    await loadModel('./' + (S.baseDir || '') + (machine.model || 'engine.glb'));
    $('#loadBar').style.width = '100%';
    S.ready = true;
    $('#loading').classList.add('hidden');
    resize();
    fitView('iso', true);
    render3dHome();
    startLoop();

  } catch (e) {
    console.error(e);
    $('#loadingText').textContent = 'حصلت مشكلة في التحميل: ' + e.message;
  }
}

/* ---------------- model ---------------- */
function loadModel(url) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(url, (gltf) => {
      try { buildRecords(gltf.scene); resolve(); }
      catch (err) { console.error('فشل تجهيز الموديل:', err); reject(err); }
    }, (ev) => {
      if (ev.total) $('#loadBar').style.width = Math.round(10 + 85 * ev.loaded / ev.total) + '%';
    }, reject);
  });
}

function buildRecords(gltfScene) {
  const boneById = new Map((S.rig?.bones || []).map(b => [b.id, b]));
  const unitByMesh = new Map();
  for (const p of S.parts) for (const m of p.mesh) { unitByMesh.set(norm(m), p.id); unitByMesh.set(m, p.id); }
  const palette = S.rig?.palette || {};
  const nodes = [];
  const hideList = (S.machine && S.machine.hide) || [];
  gltfScene.traverse(o => { if (o.isMesh) nodes.push(o); });
  for (const mesh of nodes) {
    const name = mesh.name;
    if (hideList.some(h => norm(h) === norm(name))) { mesh.visible = false; mesh.userData.hidden = true; continue; }
    let unitId = unitByMesh.get(name) || unitByMesh.get(norm(name)) || null;
    if (!unitId) {
      /* النود ممكن يكون فيه أكتر من بريميتيف بأسماء مختلفة: نطلع لفوق لحد ما نلاقي اسم قطعة */
      let o = mesh.parent;
      while (o && !unitId) { unitId = unitByMesh.get(o.name) || unitByMesh.get(norm(o.name)) || null; o = o.parent; }
    }
    let bone = boneById.get(name);
    if (!bone) {
      // nodes without rig data: keep them still, borrow their unit's first move set
      const sib = (S.rig?.bones || []).find(b => b.unit === unitId);
      bone = { id: name, unit: unitId, layer: 0, mat: sib ? sib.mat : 'cast_alu', ex: sib ? sib.ex : [], kin: null, run: false };
    }
    let mat;
    if (S.rig && S.rig.useModelMaterials && mesh.material) {
      mat = mesh.material.clone();
      mat.side = THREE.DoubleSide;
      mat.clippingPlanes = [];
      const seeThrough = mesh.material.transparent || mesh.material.opacity < 1;
      mat.transparent = seeThrough;
      mat.depthWrite = !seeThrough;
    } else {
      const pal = palette[bone.mat] || palette.cast_alu || { c: 0x9aa7b4, r: 0.6, m: 0.4 };
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(pal.c), roughness: pal.r, metalness: pal.m,
        side: THREE.DoubleSide, clippingPlanes: [], clipShadows: false
      });
    }
    const ghosts = (S.machine && S.machine.ghost) || [];
    if (ghosts.includes(name)) {
      mat.transparent = true;
      mat.opacity = 0.22;
      mat.depthWrite = false;
    }
    mesh.material = mat;
    mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.userData.unit = unitId;
    mesh.userData.baseColor = mat.color.clone();
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    mesh.parent.add(holder);
    holder.add(mesh);
    const rec = {
      mesh, holder, unit: unitId, ex: bone.ex || [], kin: bone.kin || null,
      mat, baseColor: mat.color.clone(), id: name, offset: new THREE.Vector3(),
      center0: null
    };
    S.records.push(rec);
    S.byMesh.set(mesh, rec);
    if (!S.unitRecords.has(unitId)) S.unitRecords.set(unitId, []);
    S.unitRecords.get(unitId).push(rec);
  }
  root.add(gltfScene);
  /* الموديلات بتيجي بمقاسات مختلفة (المحرك ٠.٦ وحدة، الفتيس ~٤٥٠): نوحّد المقاس عشان الكاميرا والإضاءة تشتغل لكل ماكينة */
  gltfScene.updateMatrixWorld(true);
  const preBox = new THREE.Box3().setFromObject(gltfScene);
  const preSize = preBox.getSize(new THREE.Vector3());
  const maxDim = Math.max(preSize.x, preSize.y, preSize.z) || 1;
  if (maxDim > 5 || maxDim < 0.1) {
    gltfScene.scale.multiplyScalar(1 / maxDim);
    gltfScene.updateMatrixWorld(true);
  }
  const sc = gltfScene.getWorldScale(new THREE.Vector3());
  S.sceneScale = sc.x || 1;
  const whole = new THREE.Box3();
  for (const rec of S.records) {
    if (!rec.mesh.geometry.boundingBox) rec.mesh.geometry.computeBoundingBox();
    whole.union(rec.mesh.geometry.boundingBox.clone().applyMatrix4(rec.mesh.matrixWorld));
  }
  const wc = whole.getCenter(new THREE.Vector3());
  const wr = Math.max(whole.getSize(new THREE.Vector3()).length(), 0.2);
  for (const rec of S.records) {
    if (rec.ex && rec.ex.length) continue;
    const part = S.byId.get(rec.unit);
    const shell = part && part.shell;
    const packEx = part && part.explode;
    let dir;
    if (packEx && packEx.dir) {
      dir = new THREE.Vector3(packEx.dir[0] || 0, packEx.dir[1] || 0, packEx.dir[2] || 0);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      dir.normalize().multiplyScalar(wr * (shell ? 0.55 : 0.30));
      const stage = Math.max(1, Math.min(3, packEx.stage || 1));
      rec.ex = [[stage, dir.x, dir.y, dir.z]];
    } else {
      const c = rec.mesh.geometry.boundingBox.clone().applyMatrix4(rec.mesh.matrixWorld).getCenter(new THREE.Vector3());
      dir = c.clone().sub(wc);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      dir.normalize().multiplyScalar(wr * (shell ? 0.55 : 0.14));
      rec.ex = shell
        ? [[1, dir.x, dir.y, dir.z], [2, dir.x * 0.6, dir.y * 0.6, dir.z * 0.6]]
        : [[1, dir.x * 0.35, dir.y * 0.35, dir.z * 0.35], [2, dir.x * 0.65, dir.y * 0.65, dir.z * 0.65]];
    }
  }
  console.log('DBG records', S.records.length, 'withEx', S.records.filter(r => r.ex.length).length, 'shells', S.records.filter(r => S.byId.get(r.unit)?.shell).length, 'hide', JSON.stringify(hideList), 'last', JSON.stringify(S.records.slice(-2).map(r=>r.id)));
  // bounds per unit
  for (const [uid, recs] of S.unitRecords) {
    const box = new THREE.Box3();
    for (const r of recs) { r.mesh.geometry.computeBoundingBox(); box.union(r.mesh.geometry.boundingBox.clone().applyMatrix4(r.mesh.matrixWorld)); }
    S.byId.get(uid) && (S.byId.get(uid).box = box);
  }
}

/* ---------------- kinematics (ported from Engine-Atlas, MIT) ---------------- */
const mRot = new THREE.Matrix4(), mA = new THREE.Matrix4();
function rotAbout(out, y, z, ang) {
  return out.makeTranslation(0, y, z).multiply(mRot.makeRotationX(ang)).multiply(mA.makeTranslation(0, -y, -z));
}
function pinY(K, cyl, th) {
  const a = rad(th + K.phase[cyl]);
  return K.cr * Math.cos(a) + Math.sqrt(K.rod * K.rod - Math.pow(K.cr * Math.sin(a), 2));
}
function cyclePos(K, cyl, th) { return (((th - K.fireAt[cyl]) % 720) + 720) % 720; }
function valveLift(K, kind, cyl, th) {
  const [a, b] = kind === 'in' ? K.inOpen : K.exOpen;
  const p = cyclePos(K, cyl, th);
  for (const q of [p, p + 720, p - 720]) if (q >= a && q <= b) return K.lift * Math.pow(Math.sin(Math.PI * (q - a) / (b - a)), 2);
  return 0;
}
const STROKES = ['power', 'exhaust', 'intake', 'compression'];
function strokeOf(K, cyl, th) { return STROKES[Math.floor(cyclePos(K, cyl, th) / 180) % 4]; }

function kinMatrix(K, rec, th, out) {
  const k = rec.kin;
  if (!k || th === 0) return out.identity();
  switch (k.t) {
    case 'crank': return out.makeRotationX(rad(th));
    case 'cam': return rotAbout(out, K.camY, k.kind === 'in' ? K.camZ : -K.camZ, rad(th / 2));
    case 'piston': return out.makeTranslation(0, pinY(K, k.cyl, th) - pinY(K, k.cyl, 0), 0);
    case 'rod': {
      const a = rad(th + K.phase[k.cyl]), yp = pinY(K, k.cyl, th);
      const phi = Math.atan2(K.cr * Math.sin(a), K.cr * Math.cos(a) - yp) - Math.PI;
      return out.makeTranslation(0, yp, 0).multiply(mRot.makeRotationX(phi)).multiply(mA.makeTranslation(0, -pinY(K, k.cyl, 0), 0));
    }
    case 'valve': {
      const dl = valveLift(K, k.kind, k.cyl, th) - valveLift(K, k.kind, k.cyl, 0), d = K.axis[k.kind];
      return out.makeTranslation(0, -d[1] * dl, -d[2] * dl);
    }
    case 'spring': {
      const d = K.axis[k.kind];
      const s = (k.free - valveLift(K, k.kind, k.cyl, th)) / (k.free - valveLift(K, k.kind, k.cyl, 0)) - 1;
      const dot = d[0] * k.seat[0] + d[1] * k.seat[1] + d[2] * k.seat[2];
      return out.set(
        1 + s * d[0] * d[0], s * d[0] * d[1], s * d[0] * d[2], -s * d[0] * dot,
        s * d[1] * d[0], 1 + s * d[1] * d[1], s * d[1] * d[2], -s * d[1] * dot,
        s * d[2] * d[0], s * d[2] * d[1], 1 + s * d[2] * d[2], -s * d[2] * dot,
        0, 0, 0, 1);
    }
  }
  return out.identity();
}

const mK = new THREE.Matrix4(), mT = new THREE.Matrix4();
function explodeOffset(rec, E, out) {
  out.set(0, 0, 0);
  for (const m of rec.ex) {
    const stage = m[0], vx = m[1], vy = m[2], vz = m[3];
    const k = smooth(E - (stage - 1));
    if (k > 0) out.x += vx * k, out.y += vy * k, out.z += vz * k;
  }
  return out;
}

let dbgG = false;
function updateTransforms() {
  if (!dbgG && S.explodeNow > 2.9) {
    dbgG = true;
    const pick = S.records.filter(r => /housing|cover|Gear_oil|Input/i.test(r.id)).map(r => ({ id: r.id, unit: r.unit, shell: !!(S.byId.get(r.unit) || {}).shell, ex: r.ex, off: r.offset.toArray().map(v => +v.toFixed(3)) }));
    console.log('DBGG', JSON.stringify({ n: S.records.length, ex: S.explodeNow, pick }));
  }
  const K = S.rig?.kin;
  for (const rec of S.records) {
    explodeOffset(rec, S.explodeNow, rec.offset);
    const inv = 1; /* الإزاحات محسوبة في نفس مساحة المشهد بعد توحيد المقاس */
    const kin = K ? kinMatrix(K, rec, S.theta, mK) : mK.identity();
    rec.holder.matrix.makeTranslation(rec.offset.x * inv, rec.offset.y * inv, rec.offset.z * inv).multiply(kin);
    rec.holder.matrixWorldNeedsUpdate = true;
    if (rec.kin && rec.kin.t === 'spin' && S.running) {
      rec.mesh.rotation.x = rad(S.theta * rec.kin.ratio);
    }
  }
  if (!window.__dbgEnd) {
    const h = S.records.find(r => /Gearbox_housing/i.test(r.id));
    if (h) { window.__dbgEnd = 1; console.log('DBGEND', JSON.stringify({ off: h.offset.toArray().map(v=>+v.toFixed(3)), m: Array.from(h.holder.matrix.elements).slice(12,15).map(v=>+v.toFixed(3)), auto: h.holder.matrixAutoUpdate, vis: h.mesh.visible })); }
  }
}

/* ---------------- loop ---------------- */
let lastT = 0;
function startLoop() {
  if (S.raf) return;
  const tick = (t) => {
    S.raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
    if (S.explodeTween) {
      const tw = S.explodeTween;
      const k = clamp01((t - tw.t0) / tw.dur);
      S.explodeNow = tw.from + (tw.to - tw.from) * smooth(k);
      if (k >= 1) {
        S.explodeNow = tw.to; S.explodeTween = null;
        if (!S.selected && !S.userMoved) fitView(S.currentView || 'iso', false);
        else if (S.selected) focusUnit(S.selected);
      }
    }
    if (S.running) S.theta = (S.theta + dt * 120) % 720;  // 120°/s ≈ محرك بطيء تقدر تشوفه
    if (S.running && S.selected) {
      const g = 0.55 + 0.32 * (0.5 + 0.5 * Math.sin(S.theta * 0.12));
      for (const rec of S.records) if (rec.unit === S.selected) rec.mat.emissiveIntensity = g;
    }
    if (S.fly) {
      const f = S.fly, k = clamp01((t - f.t0) / f.dur), e = smooth(k);
      camera.position.lerpVectors(f.fromP, f.toP, e);
      controls.target.lerpVectors(f.fromT, f.toT, e);
      if (k >= 1) S.fly = null;
    }
    updateTransforms();
    if (Math.abs(S.explodeNow - (S.exApplied ?? -1)) > 0.02) { S.exApplied = S.explodeNow; applyHighlight(); }
    if (S.running) updateStrokeBadge();
    controls.update();
    renderer.render(scene, camera);
    perfTick(t);
  };
  S.raf = requestAnimationFrame(tick);
}

let perfFrames = 0, perfT0 = 0, perfChecked = 0;
function perfTick(t) {
  if (!perfT0) { perfT0 = t; return; }
  perfFrames++;
  const dt = t - perfT0;
  if (dt > 2500) {
    const fps = Math.round(perfFrames * 1000 / dt);
    const pr = renderer.getPixelRatio();
    console.log('PERF', JSON.stringify({ fps, pixelRatio: pr, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ex: +S.explodeNow.toFixed(2), exT: S.explodeTarget }));
    if (fps < 28 && pr > 1 && perfChecked < 2) { renderer.setPixelRatio(1); perfChecked++; resize(); }
    perfFrames = 0; perfT0 = t;
  }
}

function updateStrokeBadge() {
  const K = S.rig?.kin; if (!K) return;
  const st = strokeOf(K, 0, S.theta);
  const badge = $('#statusBadge');
  badge.classList.remove('hidden');
  badge.innerHTML = `الأسطوانة ١: <b>${STROKE_AR[st]}</b>`;
}

/* ---------------- camera ---------------- */
function resize() {
  const stage = $('#stage');
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!S.userMoved && S.ready && !S.selected) fitView(S.currentView || 'iso', true);
}

function modelBox() {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const rec of S.records) {
    if (!rec.mesh.geometry.boundingBox) rec.mesh.geometry.computeBoundingBox();
    box.union(rec.mesh.geometry.boundingBox.clone().applyMatrix4(rec.mesh.matrixWorld));
  }
  return box;
}

// distance that makes a box fill the view along dir, using the real frustum
function fitDistance(box, dir, margin = 1.06) {
  const c = box.getCenter(new THREE.Vector3());
  const d = dir.clone().normalize();
  let up = new THREE.Vector3(0, 1, 0);
  if (Math.abs(d.dot(up)) > 0.95) up = new THREE.Vector3(0, 0, 1);
  const right = new THREE.Vector3().crossVectors(up, d).normalize();
  const trueUp = new THREE.Vector3().crossVectors(d, right).normalize();
  const vfov = rad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(camera.aspect, 0.2));
  let need = 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c);
    const z = v.dot(d);
    need = Math.max(need,
      Math.abs(v.dot(right)) / Math.tan(hfov / 2) + z,
      Math.abs(v.dot(trueUp)) / Math.tan(vfov / 2) + z);
  }
  return need * margin;
}

function fitView(name = 'iso', instant = false) {
  const box = modelBox();
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(...(VIEW_DIRS[name] || VIEW_DIRS.iso)).normalize();
  const dist = fitDistance(box, dir, 0.86);
  S.currentView = name;
  const toP = c.clone().add(dir.multiplyScalar(dist));
  controls.minDistance = dist * 0.1;
  controls.maxDistance = dist * 3.2;
  if (instant) {
    camera.position.copy(toP); controls.target.copy(c); controls.update();
  } else {
    flyTo(toP, c, 520);
  }
}

function flyTo(pos, target, dur = 520) {
  S.fly = { fromP: camera.position.clone(), toP: pos.clone(), fromT: controls.target.clone(), toT: target.clone(), t0: performance.now(), dur };
}

function unitBox(uid) {
  root.updateMatrixWorld(true);
  const recs = S.unitRecords.get(uid) || [];
  const box = new THREE.Box3();
  for (const r of recs) {
    if (!r.mesh.geometry.boundingBox) r.mesh.geometry.computeBoundingBox();
    box.union(r.mesh.geometry.boundingBox.clone().applyMatrix4(r.mesh.matrixWorld));
  }
  return box;
}

function focusUnit(uid) {
  const p = S.byId.get(uid);
  if (!p) return;
  const box = unitBox(uid);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(...(VIEW_DIRS[p.view] || VIEW_DIRS.iso)).normalize();
  const dist = Math.max(fitDistance(box, dir, 2.6), 0.34);
  flyTo(c.clone().add(dir.multiplyScalar(dist)), c, 480);
}

/* ---------------- selection + highlight ---------------- */
function select(uid, opts = {}) {
  if (uid !== S.selected) S.point = null;
  S.selected = uid;
  if (uid && opts.expose !== false) {
    const p = S.byId.get(uid);
    const want = !p ? 0 : p.layer === 0 ? 0 : p.layer >= 3 ? 3 : 2;
    if (want > S.explodeTarget) setExplode(want);
  }
  applyHighlight();
  if (uid) {
    renderPartCard(uid);
    if (opts.focus !== false) setTimeout(() => focusUnit(uid), opts.expose === false ? 0 : 700);
    if (opts.tab) setTab('3d');
  }
  document.querySelectorAll('.prow').forEach(r => r.classList.toggle('on', r.dataset.uid === uid));
}

function applyHighlight() {
  const sel = S.selected, sys = S.system;
  for (const rec of S.records) {
    const inSel = sel && rec.unit === sel;
    const inSys = sys && rec.unit && S.byId.get(rec.unit)?.system === sys;
    const dim = (sel && !inSel) || (!sel && sys && !inSys);
    if (S.isolated && sel) {
      rec.mesh.visible = !!inSel;
    } else {
      rec.mesh.visible = true;
    }
    if (inSel) {
      rec.mat.color.copy(rec.baseColor);
      rec.mat.emissive = new THREE.Color(0x1d8f6a);
      rec.mat.emissiveIntensity = 0.55;
      rec.mat.opacity = 1; rec.mat.transparent = false;
    } else if (dim) {
      rec.mat.color.copy(rec.baseColor).multiplyScalar(0.58);
      rec.mat.emissive = new THREE.Color(0x000000);
      rec.mat.emissiveIntensity = 0;
    } else {
      rec.mat.color.copy(rec.baseColor);
      rec.mat.emissive = new THREE.Color(0x000000);
      rec.mat.emissiveIntensity = 0;
    }
    rec.mat.needsUpdate = true;
  }
  for (const rec of S.records) {
    const part = S.byId.get(rec.unit);
    if (!part || !part.shell) continue;
    const f = 1 - 0.86 * smooth(S.explodeNow);
    const wantTransparent = f < 0.985;
    if (rec.mat.transparent !== wantTransparent) { rec.mat.transparent = wantTransparent; rec.mat.depthWrite = !wantTransparent; }
    rec.mat.opacity = f;
    rec.mat.needsUpdate = true;
  }
}

/* ---------------- part card ---------------- */
function machineLessons() {
  const id = S.machine?.id || 'engine';
  return LESSONS.map((l, i) => ({ l, i })).filter(x => (x.l.machine || 'engine') === id);
}

function render3dHome() {
  const card = $('#partCard');
  const total = S.parts.length;
  card.innerHTML = `
    <div class="hint">
      <b>اضغط على أي قطعة في الموديل</b>
      <span>تطلع لك باسمها ووظيفتها، أو اختار نظام من الشريط فوق وابدأ من قائمة القطع.</span>
    </div>
    <div class="quicklessons" id="quickLessons"></div>
    <div class="sysgrid" id="sysGrid"></div>`;
  const ql = $('#quickLessons');
  if (!machineLessons().length) ql.remove();
  machineLessons().slice(0, 3).forEach(({ l, i }) => {
    const b = document.createElement('button');
    b.className = 'qchip';
    b.innerHTML = `<span>${i + 1}</span>${l.title}`;
    b.onclick = () => { setTab('lessons'); openLesson(i); };
    ql.appendChild(b);
  });
  const sg = $('#sysGrid');
  for (const sy of S.systems) {
    const n = S.parts.filter(p => p.system === sy.id).length;
    const b = document.createElement('button');
    b.className = 'syscard';
    b.innerHTML = `<b>${sy.name_ar}</b><span>${n} قطعة</span>`;
    b.onclick = () => { setSystem(sy.id); setTab('parts'); };
    sg.appendChild(b);
  }
}

/* lightbox: tap a part image to see it big */
function openLightbox(src) {
  const ov = document.createElement('div');
  ov.className = 'lb';
  ov.innerHTML = `<img src="${src}" alt="">`;
  ov.onclick = () => ov.remove();
  document.body.appendChild(ov);
  return ov;
}
document.addEventListener('click', (e) => {
  const img = e.target.closest('.pimg img');
  if (img) { e.preventDefault(); openLightbox(img.getAttribute('src')); }
});

function partImages(p) {
  const im = p.images || {};
  const LBL = { iso: 'القطعة لوحدها', inplace: 'مكانها في الماكينة', cut: 'مقطع بغلاف الماكينة', section: 'مقطع' };
  const have = ['iso', 'inplace', 'cut', 'section'].filter(k => im[k]);
  if (!have.length) return '';
  const base = './' + (S.baseDir || '');
  return `<div class="pimgs${have.length > 3 ? ' wrap' : ''}">${have.map(k => `
    <figure class="pimg">
      <img src="${base}${im[k]}" alt="${p.name_ar} — ${LBL[k]}" loading="lazy">
      <figcaption>${LBL[k]}</figcaption>
    </figure>`).join('')}</div>`;
}

function renderPartCard(uid) {
  const p = S.byId.get(uid);
  if (!p) return;
  const sys = S.systems.find(s => s.id === p.system);
  const card = $('#partCard');
  const pts = Array.isArray(p.points) ? p.points.filter(pt => pt && pt.text_ar) : [];
  const head = `
    <h2>${fmt(p.name_ar)}</h2>
    <span class="en">${fmt(p.name_en)}</span>
    <div class="chips">
      <span class="chip sys">${sys ? sys.name_ar : ''}</span>
      <span class="chip">الطبقة ${p.layer}</span>
    </div>`;
  const acts = `
    <div class="acts">
      <button id="isolateBtn">${S.isolated ? 'رجّع باقي القطع' : 'اعزل القطعة دي'}</button>
      <button id="prevPart">القطعة اللي قبل</button>
      <button id="nextPart">القطعة اللي بعد</button>
    </div>`;

  if (pts.length) {
    /* كارت بالنقاط: صورة كبيرة + أرقام على الصورة + سطر واحد لكل رقم */
    const base = './' + (S.baseDir || '');
    const iso = (p.images && (p.images.iso || p.images.section)) || '';
    card.innerHTML = `${head}
      <div class="hotwrap">
        <img class="hotimg" src="${base}${iso}" alt="${fmt(p.name_ar)}">
        ${(S.rig && S.rig.kin) ? `<button class="hotrun${S.running ? ' on' : ''}" id="runBtn">${S.running ? '⏸ وقّف' : '▶ شغّل'}</button>` : ''}
        ${pts.map(pt => `<button class="hot" data-n="${pt.n}" style="left:${(pt.x * 100).toFixed(2)}%;top:${(pt.y * 100).toFixed(2)}%" aria-label="نقطة ${pt.n}">${pt.n}</button>`).join('')}
      </div>
      <div class="hotlist">
        ${pts.map(pt => `<button class="hotrow" data-n="${pt.n}"><b>${pt.n}</b><span>${fmt(pt.text_ar)}</span></button>`).join('')}
      </div>
      ${acts}`;
    const pickPoint = (n) => {
      S.point = n || null;
      card.querySelectorAll('.hot').forEach(b => {
        const on = !!n && b.dataset.n === String(n);
        b.classList.toggle('on', on);
        b.classList.toggle('dim', !!n && !on);
      });
      card.querySelectorAll('.hotrow').forEach(b => b.classList.toggle('on', !!n && b.dataset.n === String(n)));
    };
    card.querySelectorAll('.hot').forEach(b => {
      b.onclick = () => pickPoint(b.dataset.n === String(S.point) ? null : b.dataset.n);
    });
    card.querySelectorAll('.hotrow').forEach(b => {
      b.onclick = () => pickPoint(b.dataset.n === String(S.point) ? null : b.dataset.n);
    });
    pickPoint(S.point);
  } else {
    card.innerHTML = `${head}
      ${partImages(p)}
      ${p.function ? `<div class="blk"><h3>وظيفته</h3><p>${p.function}</p></div>` : ''}
      ${p.failure ? `<div class="blk"><h3>لما يبوظ</h3><p>${p.failure}</p></div>` : ''}
      ${(p.recognize || p.location) ? `<div class="blk"><h3>مكانه وإزاي تعرفه</h3><p>${p.recognize || p.location}</p></div>` : ''}
      ${acts}`;
  }

  const rb = $('#runBtn');
  if (rb) rb.onclick = () => { setRun(!S.running); renderPartCard(uid); };
  $('#isolateBtn').onclick = () => { S.isolated = !S.isolated; applyHighlight(); renderPartCard(uid); };
  $('#prevPart').onclick = () => stepPart(-1);
  $('#nextPart').onclick = () => stepPart(1);
  card.scrollIntoView({ block: 'nearest' });
}

function stepPart(d) {
  const list = S.parts.filter(p => !S.system || p.system === S.system);
  const i = list.findIndex(p => p.id === S.selected);
  const next = list[(i + d + list.length) % list.length];
  if (next) select(next.id);
}

/* ---------------- systems rail ---------------- */
function buildSystemsRail() {
  const rail = $('#systemsRail');
  rail.innerHTML = '';
  const all = document.createElement('button');
  all.textContent = 'كل الأنظمة';
  all.className = 'on';
  all.onclick = () => setSystem(null);
  rail.appendChild(all);
  for (const s of S.systems) {
    const b = document.createElement('button');
    b.textContent = s.name_ar;
    b.dataset.sys = s.id;
    b.onclick = () => setSystem(s.id === S.system ? null : s.id);
    rail.appendChild(b);
  }
}

function setSystem(id) {
  S.system = id;
  document.querySelectorAll('#systemsRail button').forEach(b => {
    b.classList.toggle('on', id ? b.dataset.sys === id : !b.dataset.sys);
  });
  applyHighlight();
  renderPartsList();
  if (id) {
    const s = S.systems.find(x => x.id === id);
    if (s && s.tip) toast(s.tip);
  }
}

/* ---------------- parts list ---------------- */
function buildPartsList() { renderPartsList(); }

function renderPartsList() {
  const q = ($('#partSearch')?.value || '').trim().toLowerCase();
  const wrap = $('#partsList');
  wrap.innerHTML = '';
  for (const s of S.systems) {
    if (S.system && s.id !== S.system) continue;
    const items = S.parts.filter(p => p.system === s.id)
      .filter(p => !q || ((p.name_ar || '') + ' ' + (p.name_en || '') + ' ' + (p.name_en_tech || '') + ' ' + ((p.synonyms_ar || []).join(' '))).toLowerCase().includes(q));
    if (!items.length) continue;
    const g = document.createElement('div');
    g.className = 'sysgroup';
    g.innerHTML = `<h3>${s.name_ar} · ${items.length}</h3>`;
    for (const p of items) {
      const b = document.createElement('button');
      b.className = 'prow' + (p.id === S.selected ? ' on' : '');
      b.dataset.uid = p.id;
      b.innerHTML = `<span class="pn"><b>${p.name_ar}</b><span>${p.name_en_tech}</span></span><span class="pl">${p.order + 1}</span>`;
      b.onclick = () => { setTab('3d'); select(p.id); };
      g.appendChild(b);
    }
    wrap.appendChild(g);
  }
  if (!wrap.children.length) wrap.innerHTML = `<div class="hint"><b>مفيش نتيجة</b><span>جرّب كلمة تانية.</span></div>`;
}

/* ---------------- lessons ---------------- */
function buildLessons() {
  const wrap = $('#lessonList');
  wrap.innerHTML = '';
  const mine = machineLessons();
  if (!mine.length) {
    wrap.innerHTML = '<div class="hint"><b>دروس الماكينة دي لسه بتتكتب</b><span>القطع والموديل شغالين دلوقتي؛ الدروس بتوصل مع حزمة المحتوى.</span></div>';
    return;
  }
  mine.forEach(({ l, i }) => {
    const b = document.createElement('button');
    b.className = 'lcard';
    b.innerHTML = `<span class="lnum">${i + 1}</span><span class="lt"><b>${l.title}</b><span>${l.sub || ''}</span></span>`;
    b.onclick = () => openLesson(i);
    wrap.appendChild(b);
  });
}

function openLesson(i) {
  const l = LESSONS[i];
  $('#lessonList').classList.add('hidden');
  const v = $('#lessonView');
  v.classList.remove('hidden');
  v.innerHTML = `
    <button class="lback" id="lessonBack">→ كل الدروس</button>
    <h2>${i + 1}. ${l.title}</h2>
    <div class="lsub">${l.sub || ''}</div>
    ${l.body.map(p => `<p>${p}</p>`).join('')}
    ${l.note ? `<div class="callout">${l.note}</div>` : ''}
    <div class="lparts">
      <button id="showPartsBtn" class="primary" style="background:rgba(46,230,168,.15);border-color:#2ee6a8;color:#c9ffe9">شوف القطع دي على الموديل</button>
      ${(l.parts || []).map(id => {
        const p = S.byId.get(id);
        return p ? `<button data-uid="${id}">${p.name_ar_short}</button>` : '';
      }).join('')}
    </div>`;
  $('#lessonBack').onclick = () => { v.classList.add('hidden'); $('#lessonList').classList.remove('hidden'); };
  v.querySelectorAll('button[data-uid]').forEach(b => b.onclick = () => { setTab('3d'); select(b.dataset.uid); });
  $('#showPartsBtn').onclick = () => {
    setTab('3d');
    if (l.parts && l.parts.length) select(l.parts[0]);
    if (l.system) setSystem(l.system);
    if (l.view) fitView(l.view);
    if (l.run) setRun(true);
  };
}

/* ---------------- tools ---------------- */
function setExplode(level) {
  level = Math.max(0, Math.min(3, level));
  S.explodeTarget = level;
  S.explodeTween = { from: S.explodeNow, to: level, t0: performance.now(), dur: 520 + 420 * Math.abs(level - S.explodeNow) };
  document.querySelectorAll('#explodeLevels button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === level));
}

function setSection(on) {
  S.sectionOn = on;
  updateSection();
}

function updateSection() {
  if (!S.sectionOn) {
    clipPlane.constant = 1000;
    for (const rec of S.records) { rec.mat.clippingPlanes = []; rec.mat.needsUpdate = true; }
    return;
  }
  const box = modelBox();
  const c = box.getCenter(new THREE.Vector3());
  const n = new THREE.Vector3(S.sectionAxis === 'x' ? 1 : 0, S.sectionAxis === 'y' ? 1 : 0, S.sectionAxis === 'z' ? 1 : 0);
  clipPlane.normal.copy(n);
  const half = box.getSize(new THREE.Vector3())[S.sectionAxis] * 0.5;
  clipPlane.constant = -n.dot(c) + half * (S.sectionValue / 100);
  for (const rec of S.records) { rec.mat.clippingPlanes = [clipPlane]; rec.mat.needsUpdate = true; }
}

function setRun(on) {
  S.running = on;
  if (!on) { S.theta = 0; $('#statusBadge').classList.add('hidden'); }
  document.querySelector('[data-tool="run"]').setAttribute('aria-pressed', String(on));
  document.querySelector('[data-tool="run"]').textContent = on ? 'إيقاف' : 'تشغيل';
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 3600);
}

/* ---------------- picking ---------------- */
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;

canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const dt = performance.now() - down.t;
  down = null;
  if (moved > 8 || dt > 650) return;
  const rect = canvas.getBoundingClientRect();
  ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  ray.setFromCamera(ndc, camera);
  const meshes = S.records.filter(r => r.mesh.visible).map(r => r.mesh);
  const hits = ray.intersectObjects(meshes, false);
  for (const h of hits) {
    const rec = S.byMesh.get(h.object);
    if (rec && rec.unit) { select(rec.unit); return; }
  }
});

/* ---------------- UI wiring ---------------- */
function setTab(name) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('#pane3d').classList.toggle('hidden', name !== '3d');
  $('#paneParts').classList.toggle('hidden', name !== 'parts');
  $('#paneLessons').classList.toggle('hidden', name !== 'lessons');
}

document.querySelectorAll('.tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
$('#backBtn').onclick = () => {
  $('#machineView').classList.add('hidden');
  $('#home').classList.remove('hidden');
};
$('#aboutBtn').onclick = () => {
  const m = S.machine;
  if (m) toast(m.summary_ar || '');
};

document.querySelectorAll('.tool').forEach(btn => {
  btn.onclick = () => {
    const tool = btn.dataset.tool;
    const panels = { explode: '#panelExplode', section: '#panelSection', views: '#panelViews' };
    if (tool === 'run') { setRun(!S.running); return; }
    const panel = $(panels[tool]);
    const willOpen = panel.classList.contains('hidden');
    Object.values(panels).forEach(sel => $(sel).classList.add('hidden'));
    document.querySelectorAll('.tool').forEach(b => b.setAttribute('aria-pressed', 'false'));
    if (willOpen) {
      panel.classList.remove('hidden');
      btn.setAttribute('aria-pressed', 'true');
      if (tool === 'section' && !S.sectionOn) { setSection(true); }
    } else if (tool === 'section') {
      setSection(false);
    }
  };
});

$('#explodeLevels').onclick = (e) => {
  const b = e.target.closest('button[data-v]');
  if (b) setExplode(Number(b.dataset.v));
};
$('#sectionRange').oninput = (e) => { S.sectionValue = Number(e.target.value); updateSection(); };
$('#sectionAxis').onclick = (e) => {
  const b = e.target.closest('button[data-ax]');
  if (!b) return;
  S.sectionAxis = b.dataset.ax;
  document.querySelectorAll('#sectionAxis button').forEach(x => x.classList.toggle('on', x.dataset.ax === S.sectionAxis));
  updateSection();
};
$('#viewBtns').onclick = (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) fitView(b.dataset.view);
};
$('#partSearch').oninput = () => renderPartsList();

new ResizeObserver(() => { resize(); }).observe($('#stage'));
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

/* start */
buildHome();

/* deep-link / test hooks: ?open=1&sel=pistons&run=1&explode=2&section=1&tab=lessons */
(function deepLink(){
  const q = new URLSearchParams(location.search);
  if (!q.has('open')) return;
  const start = async () => {
    const list = await getJSON('./index.json').catch(() => []);
    if (!list.length) return;
    const pick = q.get('mid');
    await openMachine(list.find(m => m.id === pick) || list[0]);
    if (q.get('run') === '1') setRun(true);
    if (q.has('explode')) { setExplode(Number(q.get('explode'))); if (q.get('instant') === '1') { S.explodeNow = Number(q.get('explode')); S.explodeTween = null; } }
    if (q.get('pt')) {
      setTimeout(() => {
        const r = document.querySelector('#partCard .hotrow[data-n="' + q.get('pt') + '"]');
        if (r) r.click();
      }, 900);
    }
    if (q.get('lb')) {
      setTimeout(() => {
        const im = document.querySelectorAll('#partCard .pimg img');
        const n = Number(q.get('lb'));
        if (im[n]) openLightbox(im[n].getAttribute('src'));
      }, 800);
    }
    if (q.get('section') === '1') { S.sectionOn = true; updateSection(); document.querySelector('[data-tool="section"]').setAttribute('aria-pressed','true'); }
    if (q.get('tab')) setTab(q.get('tab'));
    if (q.get('sys')) setSystem(q.get('sys'));
    if (q.get('sel')) select(q.get('sel'));
  };
  setTimeout(start, 60);
})();
window.__workshop = S;
