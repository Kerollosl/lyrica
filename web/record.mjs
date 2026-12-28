// The record on the home screen. Its label carries the language songs are read
// in: changing the language turns the record over to its other side. It can be
// spun by hand, and a good spin shakes a few notes loose.
//
// It is decoration: hidden from assistive technology, loaded after the page is
// usable, and drawn only while something moves. Without WebGL, or before it
// loads, the flat record in style.css stays in its place.

const INK = "#17110f";
const LABELS = ["#ff4f7b", "#35c2ff"];
const NOTES = ["#ff4f7b", "#17110f", "#ffffff"];
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let scene; // Built once and moved between renders of the page.

/** Show the record in `host`, reading `name`. Safe to call on every render. */
export async function showRecord(host, name) {
  if (scene === null) return;
  try {
    scene ??= build(await import("./vendor/three/three.mjs"));
    const record = await scene;
    if (!host.isConnected) return;
    record.show(host, name);
  } catch {
    scene = null; // No WebGL here: the flat record stays.
  }
}

function grooves(THREE) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext("2d");
  c.translate(512, 512);
  c.fillStyle = INK;
  c.fillRect(-512, -512, 1024, 1024);
  for (let r = 190; r < 505; r += 3.5) {
    // Wider gaps between the songs on the side.
    const gap = [270, 352, 430].some((at) => Math.abs(r - at) < 3);
    c.strokeStyle = gap ? "#0a0706" : "#ffffff17";
    c.lineWidth = gap ? 5 : 1;
    c.beginPath();
    c.arc(0, 0, r, 0, 7);
    c.stroke();
  }
  // Light catches a record in two opposite fans.
  const sheen = c.createConicGradient(-0.9, 0, 0);
  for (const [at, alpha] of [[0, 0], [0.06, 0.3], [0.13, 0], [0.5, 0], [0.57, 0.24], [0.64, 0], [1, 0]])
    sheen.addColorStop(at, `rgba(255,255,255,${alpha})`);
  c.fillStyle = sheen;
  c.beginPath();
  c.arc(0, 0, 505, 0, 7);
  c.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function paintLabel(canvas, name, color) {
  const c = canvas.getContext("2d");
  const size = canvas.width;
  const mid = size / 2;
  c.fillStyle = color;
  c.fillRect(0, 0, size, size);
  c.strokeStyle = INK;
  c.lineWidth = 5;
  c.beginPath();
  c.arc(mid, mid, mid * 0.9, 0, 7);
  c.stroke();
  c.fillStyle = INK;
  c.textAlign = "center";
  c.textBaseline = "middle";
  let px = 104;
  do c.font = `800 ${(px -= 4)}px Rubik, system-ui, sans-serif`;
  while (c.measureText(name).width > size * 0.72 && px > 28);
  c.fillText(name, mid, mid * 0.62);
  c.font = "600 38px Rubik, system-ui, sans-serif";
  c.fillText("Lyrica", mid, mid * 1.42);
  c.beginPath();
  c.arc(mid, mid, 17, 0, 7);
  c.fill();
}

async function build(THREE) {
  await document.fonts?.load("800 40px Rubik").catch(() => {});
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  camera.position.set(0, 0, 5.1);

  const flat = (options) => new THREE.MeshBasicMaterial(options);
  const stand = new THREE.Group(); // Leans with the pointer.
  const turner = new THREE.Group(); // Turns over between sides.
  world.add(stand);
  stand.add(turner);

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.035, 128, 1, true),
    flat({ color: "#3a302d" }),
  );
  rim.rotation.x = Math.PI / 2;
  turner.add(rim);

  const vinyl = flat({ map: grooves(THREE) });
  const sides = [0, 1].map((side) => {
    const face = new THREE.Group();
    face.rotation.y = side * Math.PI;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 128), vinyl);
    disc.position.z = 0.018;
    const art = document.createElement("canvas");
    art.width = art.height = 512;
    const texture = new THREE.CanvasTexture(art);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const label = new THREE.Mesh(new THREE.CircleGeometry(0.37, 96), flat({ map: texture }));
    label.position.z = 0.022;
    face.add(disc, label);
    turner.add(face);
    return { art, texture, label };
  });

  // An eighth note, cut from card.
  const outline = new THREE.Shape();
  outline.absellipse(0, 0, 0.1, 0.075, 0, Math.PI * 2, false, 0.35);
  const stem = new THREE.Shape();
  stem.moveTo(0.062, 0.02);
  stem.lineTo(0.062, 0.42);
  stem.quadraticCurveTo(0.2, 0.36, 0.22, 0.2);
  stem.quadraticCurveTo(0.16, 0.28, 0.096, 0.28);
  stem.lineTo(0.096, 0.02);
  const noteShape = new THREE.ExtrudeGeometry([outline, stem], { depth: 0.04, bevelEnabled: false });
  const notes = Array.from({ length: 9 }, (_, index) => {
    const note = new THREE.Mesh(noteShape, flat({ color: NOTES[index % 3], transparent: true, side: THREE.DoubleSide }));
    note.visible = false;
    world.add(note);
    return { note, life: 0, vx: 0, vy: 0, turn: 0 };
  });

  let host = null;
  let name = "";
  let side = 0; // The side facing up.
  let flip = 0; // Where the turn is, and where it is heading.
  let flipTo = 0;
  let spin = 0; // How far the label is from upright, and how fast it turns.
  let speed = 0;
  let lean = { x: -0.34, y: 0 };
  let leanTo = { x: -0.34, y: 0 };
  let held = null;
  let nextNote = 0;
  let frame = 0;
  let last = 0;

  function paint(which, text) {
    paintLabel(sides[which].art, text, LABELS[which]);
    sides[which].texture.needsUpdate = true;
  }
  function loosen() {
    const free = notes.find((item) => item.life <= 0);
    if (!free) return;
    const angle = Math.random() * Math.PI * 2;
    free.life = 1;
    free.note.position.set(Math.cos(angle) * 0.85, Math.sin(angle) * 0.6, 0.3);
    free.vx = Math.cos(angle) * 0.35;
    free.vy = 0.75 + Math.random() * 0.4;
    free.turn = (Math.random() - 0.5) * 3;
    free.note.rotation.set(0, 0, free.turn * 0.1);
  }
  function step(now) {
    frame = 0;
    const dt = Math.min(0.04, (now - last) / 1000 || 0.016);
    last = now;
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    if (!held) {
      spin += speed * dt;
      speed *= Math.exp(-0.9 * dt);
      if (Math.abs(speed) < 2.2) {
        // Nearly stopped: settle with the label upright, the short way round.
        const rest = Math.round(spin / (Math.PI * 2)) * Math.PI * 2;
        speed += ((rest - spin) * 7 - speed * 3.2) * dt;
      }
    }
    flip += (flipTo - flip) * ease(5);
    lean.x += (leanTo.x - lean.x) * ease(6);
    lean.y += (leanTo.y - lean.y) * ease(6);
    if (Math.abs(speed) > 7 && now > nextNote) {
      nextNote = now + 150;
      loosen();
    }
    let floating = false;
    for (const item of notes) {
      if (item.life <= 0) continue;
      floating = true;
      item.life -= dt * 0.7;
      item.note.visible = item.life > 0;
      item.note.position.x += item.vx * dt;
      item.note.position.y += item.vy * dt;
      item.note.rotation.z += item.turn * dt * 0.4;
      item.note.rotation.y += item.turn * dt;
      item.note.material.opacity = Math.min(1, item.life * 2.5);
      item.note.scale.setScalar(Math.min(1, (1 - item.life) * 7) * 0.9);
    }
    draw();
    const moving =
      held || floating ||
      Math.abs(speed) > 0.01 ||
      Math.abs(spin - Math.round(spin / (Math.PI * 2)) * Math.PI * 2) > 0.003 ||
      Math.abs(flipTo - flip) > 0.002 ||
      Math.abs(leanTo.x - lean.x) + Math.abs(leanTo.y - lean.y) > 0.002;
    if (moving) wake();
  }
  function wake() {
    if (!frame && host?.isConnected && !document.hidden) frame = requestAnimationFrame(step);
  }
  function draw() {
    stand.rotation.set(lean.x, lean.y, 0);
    turner.rotation.y = flip;
    // A turning record rises off the platter.
    turner.position.z = Math.abs(Math.sin(flip)) * 0.25;
    for (const [index, { label }] of sides.entries()) label.rotation.z = index ? -spin : spin;
    renderer.render(world, camera);
  }
  const resize = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  });
  resize.observe(canvas);

  /* Spinning it by hand. Vertical swipes still scroll the page. */
  const angleAt = (event) => {
    const box = canvas.getBoundingClientRect();
    return Math.atan2(box.top + box.height / 2 - event.clientY, event.clientX - box.left - box.width / 2);
  };
  canvas.addEventListener("pointerdown", (event) => {
    held = { angle: angleAt(event), time: event.timeStamp, id: event.pointerId };
    speed = 0;
    canvas.setPointerCapture(event.pointerId);
    wake();
  });
  canvas.addEventListener("pointermove", (event) => {
    const box = canvas.getBoundingClientRect();
    if (!calm.matches && event.pointerType === "mouse")
      leanTo = {
        x: -0.34 + ((event.clientY - box.top) / box.height - 0.5) * 0.3,
        y: ((event.clientX - box.left) / box.width - 0.5) * 0.5,
      };
    if (held?.id === event.pointerId) {
      const angle = angleAt(event);
      const moved = Math.atan2(Math.sin(angle - held.angle), Math.cos(angle - held.angle));
      const dt = Math.max(1, event.timeStamp - held.time) / 1000;
      spin += moved;
      speed = Math.max(-28, Math.min(28, speed * 0.6 + (moved / dt) * 0.4));
      held.angle = angle;
      held.time = event.timeStamp;
    }
    wake();
  });
  const release = (event) => {
    if (held?.id !== event.pointerId) return;
    // Held still before letting go: no fling.
    if (event.timeStamp - held.time > 90 || calm.matches) speed = 0;
    held = null;
    wake();
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", () => {
    leanTo = { x: -0.34, y: 0 };
    wake();
  });
  canvas.addEventListener("dblclick", (event) => event.preventDefault());
  document.addEventListener("visibilitychange", wake);

  return {
    show(place, text) {
      host = place;
      if (canvas.parentElement !== place) {
        place.append(canvas);
        place.dataset.live = "";
      }
      if (!name) {
        paint(0, text);
        // It arrives spinning, like a record just put on.
        if (!calm.matches) spin = -(speed = 9) * 0.9;
      } else if (name !== text) {
        side = 1 - side;
        paint(side, text);
        flipTo += Math.PI;
        if (calm.matches) flip = flipTo;
      }
      name = text;
      last = performance.now();
      draw();
      wake();
    },
  };
}
