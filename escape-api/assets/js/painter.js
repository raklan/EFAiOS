// painter.js
//
// Drawing overlay for the map. Strokes are stored in SVG coordinates and the
// canvas is redrawn from that list whenever the viewBox changes, so drawings
// zoom and pan with the map. The canvas itself never receives pointer events;
// the SVG's gesture handler calls beginStroke/extendStroke/cancelStroke.

var canvas, ctx, mapSvg;
var w = 0, h = 0;

let isPainting = false;

var selectedColor = "green",
    strokeWidth = 2;

const strokes = []; // { color, erase, width (SVG units), points: [{x, y}] in SVG coords }
let currentStroke = null;
let redrawQueued = false;

function initializeCanvas() {
    console.log('initializing canvas');
    canvas = document.getElementById('can');
    ctx = canvas.getContext("2d");
    mapSvg = document.getElementById('polycontainer');

    resizeCanvasToDisplaySize(canvas, document.getElementById("gridParent"));
    canvas.style.pointerEvents = 'none';   //the SVG handles all input
    redraw();
}

// Call whenever the window resizes
function handleCanvasResize() {
    resizeCanvasToDisplaySize(canvas, document.getElementById("gridParent"));
    redraw();   // setting canvas.width clears the bitmap, so repaint from strokes
}

// #region Controls
function color(obj) {
    selectedColor = obj.getAttribute('color-value');
    document.querySelectorAll('.color-picker.selected').forEach(el => el.classList.remove('selected'));
    obj.classList.add('selected');
}

function updateStrokeWidth(control) {
    strokeWidth = control.value;
}

function colorPicker(control) {
    control.setAttribute('color-value', control.value);
    control.style.setProperty('--color-input-bg', control.value);
    color(control);
}

function eraseCanvas() {
    strokes.length = 0;
    currentStroke = null;
    redraw();
}

function togglePaint() {
    isPainting = !isPainting;
    let paintControls = document.getElementById('paint-controls');
    let pencilIcon = document.getElementById('paint-toggle-pencil');
    let closeIcon = document.getElementById('paint-toggle-close');
    let paintToggle = document.getElementById('paint-toggle');

    if (isPainting) {
        paintToggle.title = 'Close Paint Tray';
        pencilIcon.style.display = 'none';
        closeIcon.style.display = '';
        paintControls.classList.add('displayed');
    } else {
        cancelStroke();   // don't leave a half-drawn stroke if the tray closes mid-drag
        paintToggle.title = 'Open Paint Tray';
        pencilIcon.style.display = '';
        closeIcon.style.display = 'none';
        paintControls.classList.remove('displayed');
    }
}

// #region Strokes
function clientToSvg(x, y) {
    return new DOMPoint(x, y).matrixTransform(mapSvg.getScreenCTM().inverse());
}

function beginStroke(clientX, clientY) {
    const m = mapSvg.getScreenCTM();
    currentStroke = {
        color: selectedColor,
        erase: selectedColor === 'eraser',
        width: Number(strokeWidth) / m.a,   // stored in SVG units, so it scales with the map
        points: [clientToSvg(clientX, clientY)],
    };
    strokes.push(currentStroke);
    scheduleRedraw();
}

function extendStroke(clientX, clientY) {
    if (!currentStroke) return;
    currentStroke.points.push(clientToSvg(clientX, clientY));
    scheduleRedraw();
}

function cancelStroke() {
    if (!currentStroke) return;
    const i = strokes.indexOf(currentStroke);
    if (i !== -1) strokes.splice(i, 1);
    currentStroke = null;
    scheduleRedraw();
}

function endStroke() {
    currentStroke = null;
}

// #region Rendering
function scheduleRedraw() {
    if (redrawQueued) return;
    redrawQueued = true;
    requestAnimationFrame(() => {
        redrawQueued = false;
        redraw();
    });
}

function redraw() {
    if (!ctx || !mapSvg) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const m = mapSvg.getScreenCTM();
    if (!m) return;
    const r = canvas.getBoundingClientRect();
    const toCanvas = (p) => ({
        x: p.x * m.a + m.e - r.left,
        y: p.y * m.d + m.f - r.top,
    });

    for (const s of strokes) {
        ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        ctx.strokeStyle = s.erase ? '#000' : s.color;
        ctx.fillStyle = s.erase ? '#000' : s.color;
        ctx.lineWidth = s.width * m.a;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const pts = s.points.map(toCanvas);
        ctx.beginPath();
        if (pts.length === 1) {      // a tap: draw a dot
            ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
        }
    }
    ctx.globalCompositeOperation = 'source-over';
}

function resizeCanvasToDisplaySize(canvas, sizeTo) {
    // look up the size the canvas is being displayed
    const width = sizeTo.clientWidth;
    const height = sizeTo.clientHeight;

    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    // If its resolution does not match, change it
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        w = width;
        h = height;
        return true;
    }

    return false;
}