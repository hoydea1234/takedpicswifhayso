const templates = {
  blue: {
    name: "玉桂手打狗",
    src: "./assets/blue-template.png",
    width: 725,
    height: 2170,
    tolerance: 70,
    windows: [
      { x: 103, y: 198, w: 531, h: 357, seed: [270, 350] },
      { x: 103, y: 645, w: 531, h: 353, seed: [270, 800] },
      { x: 103, y: 1090, w: 531, h: 353, seed: [270, 1250] },
      { x: 103, y: 1535, w: 531, h: 353, seed: [270, 1700] },
    ],
  },
  red: {
    name: "他媽媽",
    src: "./assets/red-template.png",
    width: 724,
    height: 2172,
    tolerance: 47,
    windows: [
      { x: 73, y: 132, w: 580, h: 418, seed: [150, 250] },
      { x: 73, y: 630, w: 580, h: 428, seed: [540, 700] },
      { x: 83, y: 1150, w: 560, h: 453, seed: [362, 1360] },
      { x: 73, y: 1628, w: 580, h: 430, seed: [150, 1700] },
    ],
  },
};

const $ = (selector) => document.querySelector(selector);
const state = {
  template: "blue",
  images: [],
  stream: null,
  session: 0,
  render: 0,
  overlays: {},
  step: 1,
};

function setStatus(message) {
  $("#status").textContent = message;
}

function showStep(step) {
  state.step = step;
  ["Template", "Timer", "Camera", "Result"].forEach((name, index) => {
    $(`#step${name}`).hidden = index + 1 !== step;
  });
  document.querySelectorAll("[data-progress]").forEach((item) => {
    const number = Number(item.dataset.progress);
    if (number === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
    item.classList.toggle("is-done", number < step);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("圖片無法載入"));
    image.src = src;
  });
}

// Only the colour connected to each blank photo area is removed. The supplied
// character artwork, frame, clouds and decorations stay in front of the photos.
function clearBlankArea(pixels, width, height, area, tolerance) {
  const data = pixels.data;
  const seen = new Uint8Array(width * height);
  const [seedX, seedY] = area.seed;
  const seedIndex = (seedY * width + seedX) * 4;
  const colour = [data[seedIndex], data[seedIndex + 1], data[seedIndex + 2]];
  const stack = [seedY * width + seedX];
  const minX = area.x;
  const maxX = Math.min(width, area.x + area.w);
  const minY = area.y;
  const maxY = Math.min(height, area.y + area.h);

  while (stack.length) {
    const point = stack.pop();
    if (seen[point]) continue;
    seen[point] = 1;
    const x = point % width;
    const y = Math.floor(point / width);
    if (x < minX || x >= maxX || y < minY || y >= maxY) continue;
    const i = point * 4;
    if (
      Math.abs(data[i] - colour[0]) > tolerance ||
      Math.abs(data[i + 1] - colour[1]) > tolerance ||
      Math.abs(data[i + 2] - colour[2]) > tolerance
    ) continue;
    data[i + 3] = 0;
    if (x > minX) stack.push(point - 1);
    if (x + 1 < maxX) stack.push(point + 1);
    if (y > minY) stack.push(point - width);
    if (y + 1 < maxY) stack.push(point + width);
  }
}

async function prepareOverlay(template) {
  const image = await loadImage(template.src);
  const canvas = document.createElement("canvas");
  canvas.width = template.width;
  canvas.height = template.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  template.windows.forEach((area) => clearBlankArea(pixels, canvas.width, canvas.height, area, template.tolerance));
  context.putImageData(pixels, 0, 0);
  return canvas;
}

function drawPhoto(context, image, area) {
  const imageRatio = image.width / image.height;
  const areaRatio = area.w / area.h;
  let sx = 0;
  let sy = 0;
  let sw = image.width;
  let sh = image.height;
  if (imageRatio > areaRatio) {
    sw = image.height * areaRatio;
    sx = (image.width - sw) / 2;
  } else {
    sh = image.width / areaRatio;
    sy = (image.height - sh) / 2;
  }
  context.drawImage(image, sx, sy, sw, sh, area.x, area.y, area.w, area.h);
}

async function renderStrip() {
  if (state.images.length !== 4) return;
  const renderId = ++state.render;
  const template = templates[state.template];
  const photos = await Promise.all(state.images.map(loadImage));
  if (renderId !== state.render) return;
  const scale = 3;
  const canvas = $("#outputCanvas");
  canvas.width = template.width * scale;
  canvas.height = template.height * scale;
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  photos.forEach((photo, index) => drawPhoto(context, photo, template.windows[index]));
  context.drawImage(state.overlays[state.template], 0, 0);
  $("#stripResult").src = canvas.toDataURL("image/png");
  showStep(4);
  setStatus(`已合成「${template.name}」。下載會使用目前選擇的相框。`);
}

function stopCamera() {
  state.session += 1;
  if (state.stream) state.stream.getTracks().forEach((track) => track.stop());
  state.stream = null;
  $("#cameraVideo").srcObject = null;
  $("#countdown").hidden = true;
  $("#startCapture").disabled = false;
}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("這個瀏覽器無法開啟相機。請使用 HTTPS 網址，或上傳四張照片。");
    return;
  }
  try {
    stopCamera();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    state.stream = stream;
    $("#cameraVideo").srcObject = stream;
    await $("#cameraVideo").play();
    $("#shotProgress").textContent = "準備拍攝 4 張照片";
    $("#cameraEmpty").hidden = true;
    $("#cameraStage").hidden = false;
    showStep(3);
    setStatus("鏡頭已開啟。每張照片拍攝前都會倒數。");
  } catch {
    stopCamera();
    setStatus("無法開啟相機。請檢查相機權限，或改為上傳四張照片。");
  }
}

function captureFrame() {
  const video = $("#cameraVideo");
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 900;
  const context = canvas.getContext("2d");
  const sourceRatio = video.videoWidth / video.videoHeight;
  const targetRatio = 4 / 3;
  let sx = 0;
  let sy = 0;
  let sw = video.videoWidth;
  let sh = video.videoHeight;
  if (sourceRatio > targetRatio) {
    sw = video.videoHeight * targetRatio;
    sx = (video.videoWidth - sw) / 2;
  } else {
    sh = video.videoWidth / targetRatio;
    sy = (video.videoHeight - sh) / 2;
  }
  context.translate(canvas.width, 0);
  context.scale(-1, 1);
  context.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", .93);
}

function waitOneSecond() {
  return new Promise((resolve) => setTimeout(resolve, 1000));
}

async function startCapture() {
  if (!state.stream) return;
  const session = state.session;
  const seconds = Number(document.querySelector('input[name="timer"]:checked').value);
  const button = $("#startCapture");
  const countdown = $("#countdown");
  button.disabled = true;
  state.images = [];
  for (let shot = 0; shot < 4; shot += 1) {
    $("#shotProgress").textContent = `第 ${shot + 1} / 4 張`;
    for (let number = seconds; number > 0; number -= 1) {
      if (session !== state.session) return;
      countdown.textContent = number;
      countdown.hidden = false;
      await waitOneSecond();
    }
    if (session !== state.session) return;
    countdown.hidden = true;
    state.images.push(captureFrame());
    const flash = $("#flash");
    flash.classList.remove("is-active");
    void flash.offsetWidth;
    flash.classList.add("is-active");
  }
  stopCamera();
  await renderStrip();
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("照片讀取失敗"));
    reader.readAsDataURL(file);
  });
}

async function uploadPhotos(event) {
  const files = Array.from(event.target.files);
  event.target.value = "";
  if (!files.length) return;
  if (files.length !== 4) {
    setStatus("請一次選擇剛好四張照片。");
    return;
  }
  try {
    const images = await Promise.all(files.map(readFile));
    stopCamera();
    state.images = images;
    await renderStrip();
  } catch {
    setStatus("照片讀取失敗，請重新選擇四張圖片。");
  }
}

function selectTemplate(name) {
  state.template = name;
  document.querySelectorAll("[data-template]").forEach((button) => {
    const selected = button.dataset.template === name;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  if (state.images.length === 4 && !state.stream) renderStrip().catch(() => setStatus("相片條製作失敗，請重新拍照。"));
}

function downloadStrip() {
  const canvas = $("#outputCanvas");
  canvas.toBlob((blob) => {
    if (!blob) {
      setStatus("PNG 下載失敗，請再試一次。");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `photo-strip-${state.template}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }, "image/png");
}

async function main() {
  try {
    const prepared = await Promise.all(Object.entries(templates).map(async ([name, template]) => [name, await prepareOverlay(template)]));
    state.overlays = Object.fromEntries(prepared);
  } catch {
    setStatus("相框載入失敗，請重新整理頁面。");
    return;
  }
  document.querySelectorAll("[data-template]").forEach((button) => {
    button.addEventListener("click", () => selectTemplate(button.dataset.template));
  });
  $("#nextToTimer").addEventListener("click", () => showStep(2));
  $("#backToTemplate").addEventListener("click", () => showStep(1));
  $("#nextToCamera").addEventListener("click", () => showStep(3));
  $("#backToTimer").addEventListener("click", () => {
    stopCamera();
    $("#cameraStage").hidden = true;
    $("#cameraEmpty").hidden = false;
    showStep(2);
  });
  $("#openCamera").addEventListener("click", openCamera);
  $("#closeCamera").addEventListener("click", () => {
    stopCamera();
    $("#cameraStage").hidden = true;
    $("#cameraEmpty").hidden = false;
    setStatus("相機已關閉。");
  });
  $("#startCapture").addEventListener("click", () => startCapture().catch(() => {
    stopCamera();
    $("#cameraStage").hidden = true;
    $("#cameraEmpty").hidden = false;
    setStatus("拍照失敗，請重新開啟相機。");
  }));
  $("#photoUpload").addEventListener("change", uploadPhotos);
  $("#retake").addEventListener("click", () => {
    state.images = [];
    showStep(3);
    $("#cameraStage").hidden = true;
    $("#cameraEmpty").hidden = false;
    setStatus("可以重新開啟相機，或上傳四張新照片。");
  });
  $("#downloadStrip").addEventListener("click", downloadStrip);
  window.addEventListener("pagehide", stopCamera);
}

main();
