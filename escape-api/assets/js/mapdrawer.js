//Heavily inspired by https://github.com/gojko/hexgridwidget, but altered to not require JQuery and to support my use case better

var MAP = null;
var cssClass = 'hexfield'; //If you change this, change it in hexClick() too
var tooltipid = '';
let svgBounds = null;
let lastViewboxSettings = null;
const pointers = new Map();
let anchor = null;            // SVG point that should stay under the gesture center
let startDist = 0, startW = 0, startH = 0;
const DRAG_THRESHOLD = 8;   // px of movement before a single pointer counts as a drag

const SpaceTypes = {
    Wall: 0,
    Safe: 1,
    Dangerous: 2,
    Pod: 3,
    UsedPod: 4,
    HumanStart: 5,
    AlienStart: 6,
    Evacuation: 7,
    BlockedPod: 8
};

function createGrid(rows, columns, container, withText = true) {
    let radius = Math.min(container.clientWidth * 0.6 / columns, container.clientHeight * 0.5 / rows)
    var grid = container;
    let tooltip = document.createElement('div')
    tooltip.id = `spaceHoverTooltip-${container.id}`
    tooltip.classList.add('spaceHoverTooltip')
    tooltipid = tooltip.id;
    tooltip.style.textWrap = 'nowrap'
    grid.appendChild(tooltip)

    var createSVG = function (tag) {
        var newElement = document.createElementNS('http://www.w3.org/2000/svg', tag || 'svg');
        if(tag !== 'svg' && withText) //Only add to the polygons
            newElement.addEventListener('click', hexClick);
            newElement.addEventListener('dblclick', null);
        return newElement;
    };
    var toPoint = function (dx, dy) {
        return Math.round(dx + center.x) + ',' + Math.round(dy + center.y);
    };

    svgParent = createSVG('svg');
    svgParent.setAttribute('tabindex', 1);
    svgParent.setAttribute('id', 'polycontainer');

    svgParent.addEventListener('wheel', (event) => handleScroll(event));
    svgParent.addEventListener('pointerdown', (event) => startPointer(event));
    svgParent.addEventListener('pointermove', (event) => handlePointerMove(event));
    svgParent.addEventListener('pointerup', (event) => endPointer(event));
    svgParent.addEventListener('pointercancel', (event) => endPointer(event));
    
    var height = Math.sqrt(3) / 2 * radius;
    svgWidth = (1.5 * columns + 0.5) * radius;
    svgHeight = (2 * rows + 1) * height;

    svgParent.style.width = `${svgWidth}px`;
    svgParent.style.height = `${svgHeight}px`;

    if(svgBounds !== null && lastViewboxSettings !== null){
        svgParent.setAttribute('viewBox', `${lastViewboxSettings.x} ${lastViewboxSettings.y} ${lastViewboxSettings.width} ${lastViewboxSettings.height}`)
    }else{        
        svgParent.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
        const initial = svgParent.viewBox.baseVal;
        svgBounds = { x: initial.x, y: initial.y, width: initial.width, height: initial.height };
    }

    grid.appendChild(svgParent);

    for (row = 0; row < rows; row++) {
        for (column = 0; column < columns; column++) {
            center = { x: Math.round((1 + 1.5 * column) * radius), y: Math.round(height * (1 + row * 2 + (column % 2))) };
            let poly = createSVG('polygon');
            poly.setAttribute('points', [
                    toPoint(-1 * radius / 2, -1 * height),
                    toPoint(radius / 2, -1 * height),
                    toPoint(radius, 0),
                    toPoint(radius / 2, height),
                    toPoint(-1 * radius / 2, height),
                    toPoint(-1 * radius, 0)
                ].join(' '));
            poly.setAttribute('class', [cssClass, 'dangerous'].join(' '));
            poly.setAttribute('tabindex', 1);
            poly.setAttribute('hex-row', row+1);
            poly.setAttribute('hex-column', numberToLetter(column));
            poly.setAttribute('hex-type', SpaceTypes.Dangerous);
            poly.setAttribute('id', `hex-${numberToLetter(column)}-${row+1}`)
            svgParent.appendChild(poly);

            if(withText){
                var polyText = document.createElementNS("http://www.w3.org/2000/svg", "text")
                polyText.setAttribute('x', `${center.x}`)
                polyText.setAttribute('y', `${center.y}`)
                polyText.setAttribute('fill', 'black');
                polyText.setAttribute('text-anchor', 'middle');
                polyText.setAttribute('font-size', `${radius/2.25}px`);
                //polyText.setAttribute('textLength', `${radius/2.25}px`)
                polyText.innerHTML = `[${numberToLetter(column)}-${row+1}]`
                polyText.style.pointerEvents = 'none';
                polyText.style.userSelect = 'none';
                svgParent.appendChild(polyText)
            }
        }
    }
}

function clearGrid(removeOldViewBox = false) {
    var polycontainer = document.getElementById("polycontainer")
    polycontainer?.remove();
    if(removeOldViewBox){
        svgBounds = null;
    }
}

function drawMapOnPage() {
    if (!MAP) {
        return;
    }

    Object.values(MAP.spaces).forEach(space => {
        var el = document.getElementById(`hex-${space.col}-${space.row}`)
        if (el) {
            var spaceClass = 'safe'
            var tooltipText = ''
            switch (space.type) {
                case SpaceTypes.Wall:
                    spaceClass = 'wall';
                    tooltipText = '';
                    break;
                case SpaceTypes.Safe:
                    spaceClass = 'safe';
                    tooltipText = ''
                    break;
                case SpaceTypes.Pod:
                    spaceClass = 'pod';
                    tooltipText = 'Escape Pod';
                    break;
                case SpaceTypes.UsedPod:
                    spaceClass = 'pod-used';
                    tooltipText = 'Used Escape Pod';
                    break;
                case SpaceTypes.Dangerous:
                    spaceClass = 'dangerous';
                    tooltipText = '';
                    break;
                case SpaceTypes.HumanStart:
                    spaceClass = 'humanstart';
                    tooltipText = 'Human Start Sector';
                    break;
                case SpaceTypes.AlienStart:
                    spaceClass = 'alienstart';
                    tooltipText = 'Alien Start Sector'
                    break;
                case SpaceTypes.Evacuation:
                    spaceClass = 'evacuation';
                    tooltipText = 'Evacuation Zone';
                    break;
                case SpaceTypes.BlockedPod:
                    spaceClass = 'pod-blocked';
                    tooltipText = 'Blocked Escape Pod';
                    break;                    
            }

            el.classList = [cssClass, spaceClass].join(' ');
            el.setAttribute('hex-type', space.type);
            el.setAttribute('tooltip-text', tooltipText)
            el.setAttribute('tooltip-color', `var(--space-${spaceClass})`)
            if (tooltipText.length > 0) {
                el.onmousemove = (event) => showSpaceTooltip(event)
                el.onmouseleave = (event) => hideSpaceTooltip(event)
            }
        }
    });
}

function showSpaceTooltip(event){
    let tooltip = document.getElementById(tooltipid)
    tooltip.style.display = 'block'
    tooltip.style.left = event.layerX + 10 + 'px'
    tooltip.style.top = event.layerY + 10 + 'px'
    tooltip.innerHTML = event.target.getAttribute('tooltip-text')
    tooltip.style.setProperty('--tooltip-color', event.target.getAttribute('tooltip-color') )
}

function hideSpaceTooltip(event){
    let tooltip = document.getElementById(tooltipid)
    tooltip.style.display = 'none'
}

// #region Zoom/Pan
let isPanning = false;
let startClientX, startClientY, startVbX, startVbY, pixelsPerUnit;

function handleScroll(event){
    event.preventDefault();

    const svg = document.getElementById('polycontainer');
    const vb = svg.viewBox.baseVal;

    const zoomSpeed = 0.001;
    const minWidth = svgBounds.width * 0.02;   // max zoom-in: 2% of full width, adjust to taste

    // Clamp the new width to [minWidth, svgBounds.width], then derive the height
    // from the same ratio so the aspect ratio never drifts
    let scale = Math.exp(event.deltaY * zoomSpeed);
    let newWidth = Math.min(Math.max(vb.width * scale, minWidth), svgBounds.width);
    scale = newWidth / vb.width;
    const newHeight = vb.height * scale;

    // Mouse position in SVG coordinates (before zoom)
    const pt = new DOMPoint(event.clientX, event.clientY)
        .matrixTransform(svg.getScreenCTM().inverse());
    const fx = (pt.x - vb.x) / vb.width;
    const fy = (pt.y - vb.y) / vb.height;

    vb.x = pt.x - fx * newWidth;
    vb.y = pt.y - fy * newHeight;
    vb.width = newWidth;
    vb.height = newHeight;

    clampViewBox(vb);
}

function startPointer(event){
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (pointers.size >= 2) return;

    const svg = document.getElementById('polycontainer');

    pointers.set(event.pointerId, {
        x: event.clientX, y: event.clientY,
        startX: event.clientX, startY: event.clientY,
        captured: false,
    });

    if ((typeof isPainting !== 'undefined') && isPainting && pointers.size === 1) {
        svg.setPointerCapture(event.pointerId);
        pointers.get(event.pointerId).captured = true;
        beginStroke(event.clientX, event.clientY);
    }
    if (pointers.size === 2) {
        // A second finger is unambiguously a pinch, so capture both right away
        cancelStroke();
        if (pointers.size === 2) {
            for (const [id, p] of pointers) {
                if (!p.captured) { svg.setPointerCapture(id); p.captured = true; }
            }
        }
        startGesture();
    }
}

function handlePointerMove(event){
    const p = pointers.get(event.pointerId);
    const svg = document.getElementById('polycontainer');
    if (!p) return;
    p.x = event.clientX;
    p.y = event.clientY;

    if ((typeof currentStroke !== 'undefined') && currentStroke && pointers.size === 1) {
        extendStroke(event.clientX, event.clientY);
        return;
    }

    // Single pointer: wait until it has moved far enough to be a drag
    if (!p.captured) {
        if (Math.hypot(p.x - p.startX, p.y - p.startY) < DRAG_THRESHOLD) return;
        svg.setPointerCapture(event.pointerId);
        p.captured = true;
        startGesture();   // re-anchor here so the view doesn't jump when the drag begins
    }

    const vb = svg.viewBox.baseVal;

    if (pointers.size === 2 && startDist > 0) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > 0) {
            const minWidth = svgBounds.width * 0.02;
            const newWidth = Math.min(Math.max(startW * startDist / dist, minWidth), svgBounds.width);
            vb.width = newWidth;
            vb.height = startH * (newWidth / startW);
        }
    }

    const c = gestureCenter();
    const pt = toSvgPoint(c.x, c.y);
    vb.x += anchor.x - pt.x;
    vb.y += anchor.y - pt.y;
    clampViewBox(vb);
}

function endPointer(event){
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if(typeof endStroke === "function"){
        endStroke();    
    }
    startGesture();   // if one finger remains, it continues as a pan without a jump
}
// #endregion

// #region Helpers
function clampViewBox(vb) {
    const maxX = svgBounds.x + svgBounds.width - vb.width;
    const maxY = svgBounds.y + svgBounds.height - vb.height;

    vb.x = maxX < svgBounds.x ? svgBounds.x : Math.min(Math.max(vb.x, svgBounds.x), maxX);
    vb.y = maxY < svgBounds.y ? svgBounds.y : Math.min(Math.max(vb.y, svgBounds.y), maxY);
    if(typeof scheduleRedraw === "function"){
        scheduleRedraw();
    }

    lastViewboxSettings = vb;
}

function gestureCenter() {
    const pts = [...pointers.values()];
    return {
        x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
        y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    };
}

function toSvgPoint(x, y) {
    const svg = document.getElementById('polycontainer');
    return new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse());
}

// Call whenever the set of pointers changes, so the gesture re-anchors
function startGesture() {
    if (pointers.size === 0) { anchor = null; return; }
    const svg = document.getElementById('polycontainer');

    const vb = svg.viewBox.baseVal;
    const c = gestureCenter();
    anchor = toSvgPoint(c.x, c.y);
    startW = vb.width;
    startH = vb.height;

    const pts = [...pointers.values()];
    startDist = pts.length === 2
        ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
        : 0;
}
// #endregion