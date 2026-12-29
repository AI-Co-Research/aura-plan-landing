// AURA-Plan 히어로 3D — "Schedule in 3D"
// 기계 5대(CAM·선반·MCT·연마·검사)의 작업 블록이 3D 간트처럼 놓여 있다가,
// 아우라가 순서를 다시 짜면 늦은(주황) 작업이 줄어든다. 9초마다 반복.
// 외부 모델 파일 없이 코드로 만든 도형만 쓴다. 작업 블록은 InstancedMesh 하나.
//
// 실패하면(WebGL2 없음, CDN 실패 등) 아무것도 바꾸지 않아 기존 정적 히어로가 그대로 남는다.
// 움직임 줄이기를 켠 사람에게는 결과 장면 한 장만 그린다. 화면 밖이거나 탭이 숨으면 멈춘다.

const hero = document.querySelector('.hero');
const stage = hero && hero.querySelector('.stage');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function hasWebGL2() {
  try { const c = document.createElement('canvas'); return !!c.getContext('webgl2'); } catch (e) { return false; }
}

if (hero && stage && hasWebGL2()) {
  start().catch((e) => { console.warn('[hero3d] 정적 히어로로 둡니다:', e); cleanup(); });
}

let root = null;
function cleanup() {
  hero.classList.remove('has-3d');
  if (root) root.remove();
}

async function start() {
  const THREE = await import('three');
  const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');

  // ── 데이터: 기계별 작업 길이와 처음 순서의 대기 시간 ──
  // 다시 짠 순서는 아래에서 만든다: 늦지 않던 작업을 먼저(짧은 것부터), 늦던 작업을 뒤에.
  // 그래서 다시 짠 뒤 새로 늦어지는 작업은 없다. 늦은 작업 8건 → 5건(−37.5%)으로, 실제 결과 −36.7%와 비슷한 비율.
  const DUE = 7.8;           // 납기선(시간축 위치)
  const GAP_B = 0.3;         // 다시 짠 뒤 작업 사이 간격
  const LANES = [
    { n: 'CAM',  d: [1.2, 0.9, 1.6, 1.0, 1.4, 0.8], gA: [0, 0.5, 0.3, 0.9, 0.4, 0.6] },
    { n: '선반', d: [1.8, 1.1, 0.9, 1.5, 1.2],      gA: [0.3, 0.8, 0.4, 0.9, 0.7] },
    { n: 'MCT',  d: [1.5, 2.0, 1.0, 1.3, 1.1, 0.9], gA: [0.2, 0.6, 0.5, 0.7, 0.6, 0.4] },
    { n: '연마', d: [1.0, 1.4, 1.7, 0.8, 1.2],      gA: [0.8, 0.6, 0.9, 0.5, 0.4] },
    { n: '검사', d: [0.8, 1.1, 0.9, 1.3, 1.0, 1.2], gA: [1.2, 0.4, 0.6, 0.5, 0.8, 0.5] },
  ];
  const T = 9;               // 한 바퀴(초)
  const LANE_LEN = 11.2, LANE_GAP = 1.35, JOB_H = 0.46, JOB_D = 0.72;

  const small = () => innerWidth < 860;
  const css = getComputedStyle(document.documentElement);
  const cv = (name, fb) => (css.getPropertyValue(name).trim() || fb);
  const C = {
    acc: new THREE.Color(cv('--job', cv('--acc', '#2457d6'))),
    acc2: new THREE.Color(cv('--job2', cv('--acc2', '#9db4ee'))),
    hot: new THREE.Color(cv('--hot', '#f26a1b')),
    fix: new THREE.Color(cv('--fix', '#1e9e66')),
    late: new THREE.Color(cv('--late', '#b34700')),
    lane: new THREE.Color(cv('--lane', '#eef1f5')),
    body: new THREE.Color(cv('--body', '#e4e9f2')),
    glass: new THREE.Color('#3d6fe3'),
  };

  // 작업 목록 만들기
  const jobs = [];
  LANES.forEach((l, li) => {
    let x = 0; const endA = l.d.map((d, i) => (x += l.gA[i] + d));
    const la = endA.map((e) => e > DUE + 1e-6);
    const oB = l.d.map((_, i) => i).sort((a, b) => (la[a] - la[b]) || (l.d[a] - l.d[b]));
    x = 0.15; const endB = {}; oB.forEach((j, k) => { x += l.d[j]; endB[j] = { e: x, k }; x += GAP_B; });
    l.d.forEach((d, i) => {
      const lateA = endA[i] > DUE + 1e-6, lateB = endB[i].e > DUE + 1e-6;
      const calm = (li + i) % 3 === 0 ? C.acc2 : C.acc;
      jobs.push({
        lane: li, w: d, xa: endA[i] - d / 2, xb: endB[i].e - d / 2, orderB: endB[i].k,
        colA: lateA ? C.hot : calm,
        colB: lateB ? C.hot : (lateA ? C.fix : calm),
        seed: (li * 7 + i * 13) % 10 / 10,
      });
    });
  });

  // ── DOM ──
  root = document.createElement('div');
  root.className = 's3d';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML =
    '<canvas></canvas>' +
    LANES.map((l) => `<span class="s3d-l">${l.n}</span>`).join('') +
    '<span class="s3d-l s3d-due">납기</span>' +
    '<div class="s3d-kpi"><small>지연 합계</small><b><span class="s3d-n">13,656</span><i>시간</i></b>' +
    '<em class="s3d-d">−36.7%</em></div>';
  stage.prepend(root);
  const canvas = root.querySelector('canvas');
  const labels = [...root.querySelectorAll('.s3d-l')];
  const kpiN = root.querySelector('.s3d-n');
  const kpi = root.querySelector('.s3d-kpi');
  const bubble = stage.querySelector('.bubble');
  const bImg = bubble && bubble.querySelector('img');
  const bTxt = bubble && bubble.querySelector('span');
  const faces = { idle: 'assets/idle-still.webp', work: 'assets/work-still.webp', happy: 'assets/happy-still.webp' };
  Object.values(faces).forEach((s) => { const i = new Image(); i.src = s; });

  // ── 렌더러 ──
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const useShadow = !small();
  renderer.shadowMap.enabled = useShadow;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const world = new THREE.Group();          // 천천히 흔들리는 축(장면 가운데)
  const g = new THREE.Group();              // 레일 시작이 x=0인 좌표계
  scene.add(world); world.add(g);
  const cx = LANE_LEN / 2 - 0.9;           // 장면 가운데
  g.position.x = -cx;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe5ee, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-4, 12, 7);
  if (useShadow) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 30 });
    sun.shadow.radius = 4;
    sun.shadow.bias = -0.0008;
  }
  scene.add(sun);

  // 그림자만 받는 바닥
  if (useShadow) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 20), new THREE.ShadowMaterial({ opacity: 0.07 }));
    floor.rotation.x = -Math.PI / 2; floor.position.x = cx; floor.receiveShadow = true;
    g.add(floor);
  }

  const laneZ = (li) => (li - 2) * LANE_GAP;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);

  // 레일 5개 (InstancedMesh 1)
  const lanes = new THREE.InstancedMesh(
    new RoundedBoxGeometry(LANE_LEN + 1.9, 0.12, 1.02, 2, 0.06),
    new THREE.MeshStandardMaterial({ color: C.lane, roughness: 0.9 }), 5);
  LANES.forEach((_, li) => lanes.setMatrixAt(li, M.makeTranslation(LANE_LEN / 2 - 1.05, 0.06, laneZ(li))));
  lanes.receiveShadow = true;
  g.add(lanes);

  // 기계 몸체·창·램프 (각각 InstancedMesh 1)
  const MX = -1.05;
  const bodies = new THREE.InstancedMesh(new RoundedBoxGeometry(1.05, 1.0, 0.92, 3, 0.18),
    new THREE.MeshStandardMaterial({ color: C.body, roughness: 0.45 }), 5);
  const glass = new THREE.InstancedMesh(new RoundedBoxGeometry(0.06, 0.4, 0.62, 2, 0.03),
    new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.2 }), 5);
  const lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, emissive: 0x000000 }), 5);
  LANES.forEach((_, li) => {
    bodies.setMatrixAt(li, M.makeTranslation(MX, 0.12 + 0.5, laneZ(li)));
    glass.setMatrixAt(li, M.makeTranslation(MX + 0.52, 0.66, laneZ(li)));
    lamps.setMatrixAt(li, M.makeTranslation(MX - 0.15, 0.12 + 1.0 + 0.04, laneZ(li)));
    lamps.setColorAt(li, C.acc);
  });
  bodies.castShadow = useShadow;
  g.add(bodies, glass, lamps);

  // 납기선
  const due = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, LANE_GAP * 4 + 1.4),
    new THREE.MeshBasicMaterial({ color: C.late, transparent: true, opacity: 0.55 }));
  due.position.set(DUE, 0.13, 0);
  g.add(due);

  // 훑어보기 띠 (아우라가 일정을 살펴보는 순간)
  const scan = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, LANE_GAP * 4 + 1.2),
    new THREE.MeshBasicMaterial({ color: C.acc, transparent: true, opacity: 0, depthWrite: false }));
  scan.position.y = 0.14;
  g.add(scan);

  // 작업 블록 (InstancedMesh 1)
  const jobMesh = new THREE.InstancedMesh(new RoundedBoxGeometry(1, JOB_H, JOB_D, 2, 0.1),
    new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.0 }), jobs.length);
  jobMesh.castShadow = useShadow;
  jobMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  jobs.forEach((j, i) => jobMesh.setColorAt(i, j.colA));
  g.add(jobMesh);

  // ── 카메라: 부드러운 아이소메트릭 직교 카메라 ──
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const camDir = new THREE.Vector3(0.62, 0.9, 1.0).normalize();
  camera.position.copy(camDir.multiplyScalar(40));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  // 장면 상자를 캔버스 안의 원하는 영역에 맞춘다
  const corners = [];
  for (const x of [MX - 0.6 - cx, LANE_LEN + 0.2 - cx]) for (const y of [0, 1.4]) for (const z of [-2 * LANE_GAP - 0.6, 2 * LANE_GAP + 0.6]) corners.push(new THREE.Vector3(x, y, z));
  function fit(w, h) {
    const inv = camera.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of corners) { const v = c.clone().applyMatrix4(inv); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    // 장면이 들어갈 영역(캔버스 비율 0~1)
    let R;
    if (small()) R = { l: 0.08, r: 0.97, t: 0.2, b: 0.8 };
    else R = { l: 0.04, r: 0.98, t: 0.2, b: 0.9 };
    const bw = x1 - x0, bh = y1 - y0;
    const scale = Math.max(bw / ((R.r - R.l) * w), bh / ((R.b - R.t) * h)); // 월드 단위/픽셀
    const fw = w * scale, fh = h * scale;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const rcx = (R.l + R.r) / 2, rcy = (R.t + R.b) / 2;
    camera.left = mx - rcx * fw; camera.right = camera.left + fw;
    camera.top = my + rcy * fh; camera.bottom = camera.top - fh;
    camera.updateProjectionMatrix();
  }

  let W = 0, H = 0;
  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    renderer.setSize(W, H, false);
    fit(W, H);
  }

  // ── 시간에 따른 장면 ──
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const easeOutBack = (p) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
  const col = new THREE.Color(), WHITE = new THREE.Color(0xffffff);
  const anchors = [...LANES.map((_, li) => new THREE.Vector3(MX - 0.1, 0.05, laneZ(li) + 0.75)), new THREE.Vector3(DUE, 0.1, 2 * LANE_GAP + 0.9)];
  const tmp = new THREE.Vector3();
  let phase = '';

  function setPhase(p) {
    if (p === phase || !bubble) { phase = p; return; }
    phase = p;
    const m = { look: ['idle', '순서를 살펴보는 중'], move: ['work', '순서를 다시 짜는 중'], done: ['happy', '지연이 36.7% 줄었어요'] }[p];
    bImg.src = faces[m[0]]; bTxt.textContent = m[1];
  }

  function frame(t, wall) {
    t = ((t % T) + T) % T;
    world.rotation.y = reduce ? 0 : Math.sin(wall * 0.3) * 0.03;

    const laneDone = [0, 0, 0, 0, 0], laneCnt = [0, 0, 0, 0, 0];
    jobs.forEach((j, i) => {
      // 등장(0~1.3s) · 다시 짜기(2.6~5.2s) · 퇴장(8.1~9s)
      const pin = easeOutBack(clamp01((t - (j.xa / LANE_LEN) * 0.55 - j.lane * 0.05) / 0.6));
      const pr = ease(clamp01((t - 2.6 - j.lane * 0.14 - j.orderB * 0.09) / 1.05));
      const pout = clamp01((t - 8.1 - (j.xb / LANE_LEN) * 0.35) / 0.45);
      const s = Math.max(0.001, Math.min(pin, 1 - ease(pout)));
      // 오른쪽으로 가는 블록은 높이, 왼쪽으로 가는 블록은 낮게 옆으로 비켜 지나가 서로 겹치지 않게
      const arc = Math.sin(Math.PI * pr), dir = j.xb >= j.xa ? 1 : -1;
      const lift = arc * (dir > 0 ? 0.95 : 0.3);
      const x = j.xa + (j.xb - j.xa) * pr;
      const bob = reduce ? 0 : Math.sin(wall * 1.4 + j.seed * 6.28) * 0.015;
      P.set(x, 0.12 + (JOB_H / 2) * s + lift + bob, laneZ(j.lane) - dir * arc * 0.3);
      S.set(j.w - 0.08, s, 1);
      jobMesh.setMatrixAt(i, M.compose(P, Q, S));
      // 주황→초록을 곧장 섞으면 탁한 올리브색이 나와서, 가운데에서 잠깐 밝게 지나가게 한다
      const k = clamp01((pr - 0.4) / 0.4);
      col.copy(j.colA).lerp(j.colB, k);
      if (!j.colA.equals(j.colB)) col.lerp(WHITE, Math.sin(Math.PI * k) * 0.6);
      jobMesh.setColorAt(i, col);
      laneDone[j.lane] += pr; laneCnt[j.lane]++;
    });
    jobMesh.instanceMatrix.needsUpdate = true;
    jobMesh.instanceColor.needsUpdate = true;

    LANES.forEach((_, li) => {
      const p = laneDone[li] / laneCnt[li];
      lamps.setColorAt(li, col.copy(C.hot).lerp(C.fix, p));
    });
    lamps.instanceColor.needsUpdate = true;

    const sp = clamp01((t - 1.3) / 1.3);
    scan.position.x = -0.6 + sp * (LANE_LEN + 0.4);
    scan.material.opacity = Math.sin(Math.PI * sp) * 0.16;

    // 숫자 카드: 13,656 → 8,643시간
    const pk = ease(clamp01((t - 2.8) / 2.4));
    const vis = 1 - ease(clamp01((t - 8.2) / 0.6));
    kpiN.textContent = Math.round(13656 + (8643 - 13656) * pk).toLocaleString('ko-KR');
    kpi.classList.toggle('on', pk > 0.98 && vis > 0.5);
    kpi.style.opacity = String(Math.min(clamp01(t / 0.6), vis) * 0.999 + 0.001);
    setPhase(t < 2.6 ? 'look' : t < 5.2 ? 'move' : 'done');

    renderer.render(scene, camera);

    // HTML 이름표를 3D 위치에 맞춘다
    anchors.forEach((a, i) => {
      tmp.copy(a).applyMatrix4(g.matrixWorld).project(camera);
      labels[i].style.transform = `translate(${((tmp.x + 1) / 2) * W}px, ${((1 - tmp.y) / 2) * H}px) translate(-50%, -50%)`;
    });
  }

  // ── 켜기 ──
  const STILL_T = 6.4;                      // 움직임 줄이기: 다시 짠 결과 장면
  let running = false, t = 0, last = 0, onScreen = true;
  hero.classList.add('has-3d');
  resize();
  new ResizeObserver(() => { resize(); if (!running) frame(reduce ? STILL_T : t, t); }).observe(canvas);

  const loop = (now) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now; t += dt;
    frame(t, t);
  };
  function update() {
    const want = !reduce && onScreen && !document.hidden;
    if (want === running) return;
    running = want; last = 0;
    renderer.setAnimationLoop(want ? loop : null);
  }
  if (reduce) frame(STILL_T, 0);
  new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; update(); }).observe(canvas);
  document.addEventListener('visibilitychange', update);
  update();
}
