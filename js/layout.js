const modularLayoutStorageKey = "orbit-midi-visualizer-layout";
const modularStorageVersion = 3;
const modularLegacyGridRowHeight = 14;
const modularGridRowHeight = 8;
const modularMaxGridRow = 440;
const modularSnapDurationMs = 250;
const modularTemplateColumns = { desktop: 24, compact: 8 };
const modularWidgets = [...document.querySelectorAll(".layout > .panel")].map(
  (panel) => ({
    element: panel,
    id: panel.id || panel.querySelector("canvas")?.id || panel.classList[1],
    label:
      panel.querySelector(".paneltitle")?.textContent.trim() ||
      panel.querySelector(".ledhead span")?.textContent.trim() ||
      "ORBITAL FIELD",
  }),
);
const modularDefaults = {
  desktop: {
    visualPanel: { x: 1, y: 1, w: 18, h: 51 },
    field: { x: 19, y: 1, w: 6, h: 25 },
    ledger: { x: 19, y: 26, w: 6, h: 23 },
    harmonicPanel: { x: 19, y: 50, w: 6, h: 20 },
    pitchWheel: { x: 19, y: 70, w: 6, h: 22 },
    roll: { x: 1, y: 52, w: 18, h: 28 },
    trace: { x: 1, y: 80, w: 18, h: 24 },
    dynamics: { x: 1, y: 104, w: 18, h: 24 },
    keybed: { x: 1, y: 128, w: 24, h: 14 },
    channelsPanel: { x: 1, y: 142, w: 24, h: 20 },
  },
  compact: {
    visualPanel: { x: 1, y: 1, w: 8, h: 32 },
    field: { x: 1, y: 33, w: 4, h: 25 },
    ledger: { x: 5, y: 33, w: 4, h: 25 },
    roll: { x: 1, y: 58, w: 8, h: 30 },
    trace: { x: 1, y: 88, w: 8, h: 23 },
    dynamics: { x: 1, y: 111, w: 8, h: 23 },
    pitchWheel: { x: 1, y: 134, w: 8, h: 23 },
    harmonicPanel: { x: 1, y: 157, w: 8, h: 23 },
    keybed: { x: 1, y: 180, w: 8, h: 14 },
    channelsPanel: { x: 1, y: 194, w: 8, h: 22 },
  },
};
let modularDefaultModes = { desktop: true, compact: true };
let modularLayout = loadModularLayout();
let activeLayoutMode = getModularLayoutMode();
let activeModularInteraction = null;
let highlightedBlockingWidget = null;
let modularAppliedLayoutWidth = 0;

function getModularLayoutMode() {
  return window.matchMedia("(max-width: 850px)").matches
    ? "compact"
    : "desktop";
}

function getModularLayoutWidth() {
  return Math.max(
    modularGridRowHeight,
    getElement("dashboardLayout").getBoundingClientRect().width,
  );
}

function getModularLayoutWidthForMode(mode, currentWidth) {
  if (mode === getModularLayoutMode()) return currentWidth;
  return mode === "compact"
    ? Math.min(currentWidth, 850)
    : Math.max(currentWidth, 851);
}

function convertModularGeometryToPixelGrid(mode, geometry, layoutWidth) {
  const columnCount = Math.floor(layoutWidth / modularGridRowHeight);
  const scale = columnCount / modularTemplateColumns[mode];
  const startColumn = Math.round((geometry.x - 1) * scale);
  const endColumn = Math.round((geometry.x - 1 + geometry.w) * scale);
  return {
    x: startColumn + 1,
    y: geometry.y,
    w: Math.max(2, endColumn - startColumn),
    h: geometry.h,
  };
}

function convertModularDefaultsToPixelGrid(layoutWidths) {
  return Object.fromEntries(
    Object.entries(modularDefaults).map(([mode, defaults]) => [
      mode,
      Object.fromEntries(
        Object.entries(defaults).map(([id, geometry]) => [
          id,
          convertModularGeometryToPixelGrid(
            mode,
            geometry,
            layoutWidths[mode],
          ),
        ]),
      ),
    ]),
  );
}

function loadModularLayout() {
  const currentWidth = getModularLayoutWidth();
  const layoutWidths = Object.fromEntries(
    Object.keys(modularDefaults).map((mode) => [
      mode,
      getModularLayoutWidthForMode(mode, currentWidth),
    ]),
  );
  const pixelGridDefaults = convertModularDefaultsToPixelGrid(layoutWidths);

  try {
    const saved = localStorage.getItem(modularLayoutStorageKey);
    if (!saved) {
      modularDefaultModes = { desktop: true, compact: true };
      return pixelGridDefaults;
    }

    const parsed = JSON.parse(saved);
    const version = parsed.version ?? 1;
    if (![1, 2, modularStorageVersion].includes(version)) {
      modularDefaultModes = { desktop: true, compact: true };
      return pixelGridDefaults;
    }

    modularDefaultModes = Object.fromEntries(
      Object.keys(modularDefaults).map((mode) => [
        mode,
        typeof parsed.defaults?.[mode] === "boolean"
          ? parsed.defaults[mode]
          : !parsed[mode],
      ]),
    );

    return Object.fromEntries(
      Object.entries(modularDefaults).map(([mode, defaults]) => {
        const savedMode = parsed[mode];
        return [
          mode,
          Object.fromEntries(
            Object.entries(defaults).map(([id, defaultGeometry]) => {
              const savedGeometry = savedMode?.[id];
              const isValid =
                savedGeometry &&
                ["x", "y", "w", "h"].every((key) =>
                  Number.isInteger(savedGeometry[key]),
                );
              if (!isValid) {
                return [id, { ...pixelGridDefaults[mode][id] }];
              }

              const geometry = { ...savedGeometry };
              if (version === 1) {
                geometry.x = (geometry.x - 1) * 2 + 1;
                geometry.w *= 2;
                geometry.y =
                  Math.round(
                    ((geometry.y - 1) * modularLegacyGridRowHeight) /
                      modularGridRowHeight,
                  ) + 1;
                geometry.h = Math.round(
                  (geometry.h * modularLegacyGridRowHeight) /
                    modularGridRowHeight,
                );
              }
              return [
                id,
                version < modularStorageVersion
                  ? convertModularGeometryToPixelGrid(
                      mode,
                      geometry,
                      layoutWidths[mode],
                    )
                  : geometry,
              ];
            }),
          ),
        ];
      }),
    );
  } catch (error) {
    console.warn("Could not load the saved dashboard layout.", error);
    modularDefaultModes = { desktop: true, compact: true };
    return pixelGridDefaults;
  }
}

function saveModularLayout() {
  try {
    localStorage.setItem(
      modularLayoutStorageKey,
      JSON.stringify({
        version: modularStorageVersion,
        defaults: modularDefaultModes,
        ...modularLayout,
      }),
    );
  } catch (error) {
    console.error("Could not save the dashboard layout.", error);
  }
}

function resetModularLayout() {
  modularDefaultModes = { desktop: true, compact: true };
  applyModularLayout();
  saveModularLayout();
}

function applyModularLayout(preferredWidget = null, animateMove = false) {
  const layout = getElement("dashboardLayout");
  const layoutWidth = getModularLayoutWidth();
  modularAppliedLayoutWidth = layoutWidth;
  const columnCount = Math.max(
    1,
    Math.floor(layoutWidth / modularGridRowHeight),
  );
  layout.style.setProperty("--grid-columns", columnCount);
  layout.style.setProperty(
    "--grid-cell-size",
    `${modularGridRowHeight}px`,
  );
  if (modularDefaultModes[activeLayoutMode]) {
    modularLayout[activeLayoutMode] = Object.fromEntries(
      Object.entries(modularDefaults[activeLayoutMode]).map(([id, geometry]) => [
        id,
        convertModularGeometryToPixelGrid(
          activeLayoutMode,
          geometry,
          layoutWidth,
        ),
      ]),
    );
  }
  const currentLayout = modularLayout[activeLayoutMode];
  const minimumWidth = Math.max(
    2,
    Math.ceil(
      (layoutWidth / modularTemplateColumns[activeLayoutMode] * 2) /
        modularGridRowHeight,
    ),
  );
  const previousBounds =
    animateMove && preferredWidget
      ? preferredWidget.element.getBoundingClientRect()
      : null;
  if (animateMove && preferredWidget) {
    preferredWidget.animation?.cancel();
  }
  const orderedWidgets = preferredWidget
    ? [
        preferredWidget,
        ...modularWidgets.filter(
          (widget) => widget.id !== preferredWidget.id,
        ),
      ]
    : [...modularWidgets].sort(
        (first, second) =>
          currentLayout[first.id].y - currentLayout[second.id].y ||
          currentLayout[first.id].x - currentLayout[second.id].x,
      );
  const placed = [];

  orderedWidgets.forEach((widget) => {
    const geometry = currentLayout[widget.id];
    geometry.w = Math.min(columnCount, Math.max(minimumWidth, geometry.w));
    geometry.h = Math.min(210, Math.max(8, geometry.h));
    geometry.x = Math.min(
      columnCount - geometry.w + 1,
      Math.max(1, geometry.x),
    );
    geometry.y = Math.min(modularMaxGridRow, Math.max(1, geometry.y));

    while (
      placed.some(
        (other) =>
          geometry.x < other.x + other.w &&
          geometry.x + geometry.w > other.x &&
          geometry.y < other.y + other.h &&
          geometry.y + geometry.h > other.y,
      )
    ) {
      geometry.y += 1;
    }

    widget.element.style.gridColumn = `${geometry.x} / span ${geometry.w}`;
    widget.element.style.gridRow = `${geometry.y} / span ${geometry.h}`;
    placed.push(geometry);
  });

  if (previousBounds && !prefersReducedMotion) {
    const nextBounds = preferredWidget.element.getBoundingClientRect();
    const offsetX = previousBounds.left - nextBounds.left;
    const offsetY = previousBounds.top - nextBounds.top;
    const scaleX = previousBounds.width / nextBounds.width;
    const scaleY = previousBounds.height / nextBounds.height;
    if (offsetX || offsetY || scaleX !== 1 || scaleY !== 1) {
      preferredWidget.animation = preferredWidget.element.animate(
        [
          {
            transformOrigin: "top left",
            transform: `translate(${offsetX}px, ${offsetY}px) scale(${scaleX}, ${scaleY})`,
          },
          {
            transformOrigin: "top left",
            transform: "translate(0, 0) scale(1, 1)",
          },
        ],
        {
          duration: modularSnapDurationMs,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        },
      );
    }
  }
}

function setBlockingWidget(widget) {
  if (highlightedBlockingWidget === widget) return;
  highlightedBlockingWidget?.element.classList.remove("widget-blocked");
  highlightedBlockingWidget = widget;
  highlightedBlockingWidget?.element.classList.add("widget-blocked");
}

function tryApplyWidgetGeometry(widget, candidate) {
  const layoutWidth = getModularLayoutWidth();
  const columnCount = Math.max(
    1,
    Math.floor(layoutWidth / modularGridRowHeight),
  );
  const minimumWidth = Math.max(
    2,
    Math.ceil(
      (layoutWidth / modularTemplateColumns[activeLayoutMode] * 2) /
        modularGridRowHeight,
    ),
  );
  const currentLayout = modularLayout[activeLayoutMode];
  candidate.w = Math.min(columnCount, Math.max(minimumWidth, candidate.w));
  candidate.h = Math.min(210, Math.max(8, candidate.h));
  candidate.x = Math.min(
    columnCount - candidate.w + 1,
    Math.max(1, candidate.x),
  );
  candidate.y = Math.min(modularMaxGridRow, Math.max(1, candidate.y));

  const geometry = currentLayout[widget.id];
  if (
    geometry.x === candidate.x &&
    geometry.y === candidate.y &&
    geometry.w === candidate.w &&
    geometry.h === candidate.h
  ) {
    setBlockingWidget(null);
    return true;
  }

  const blockingWidget = modularWidgets.find((other) => {
    if (other === widget) return false;
    const otherGeometry = currentLayout[other.id];
    return (
      candidate.x < otherGeometry.x + otherGeometry.w &&
      candidate.x + candidate.w > otherGeometry.x &&
      candidate.y < otherGeometry.y + otherGeometry.h &&
      candidate.y + candidate.h > otherGeometry.y
    );
  });
  setBlockingWidget(blockingWidget || null);
  if (blockingWidget) return false;

  modularDefaultModes[activeLayoutMode] = false;
  Object.assign(geometry, candidate);
  applyModularLayout(widget, true);
  return true;
}

function finishModularInteraction(event) {
  if (
    !activeModularInteraction ||
    activeModularInteraction.pointerId !== event.pointerId
  ) {
    return;
  }
  setBlockingWidget(null);
  activeModularInteraction.widget.element.style.willChange = "";
  activeModularInteraction = null;
  document.body.classList.remove("layout-interacting");
  saveModularLayout();
}

function updateModularInteraction(event) {
  const interaction = activeModularInteraction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;

  const { widget, layoutBounds, cellWidth, rowHeight, startGeometry } =
    interaction;
  const geometry = modularLayout[activeLayoutMode][widget.id];
  const candidate = { ...geometry };

  if (interaction.type === "move") {
    candidate.x =
      Math.floor((event.clientX - layoutBounds.left) / cellWidth) -
      interaction.offsetX +
      1;
    candidate.y =
      Math.floor((event.clientY - layoutBounds.top) / rowHeight) -
      interaction.offsetY +
      1;
  } else {
    candidate.w =
      startGeometry.w +
      Math.round((event.clientX - interaction.startX) / cellWidth);
    candidate.h =
      startGeometry.h +
      Math.round((event.clientY - interaction.startY) / rowHeight);
  }

  tryApplyWidgetGeometry(widget, candidate);
}

function beginModularInteraction(event, widget, type) {
  if (event.button !== 0) return;
  event.preventDefault();

  const layoutBounds = getElement("dashboardLayout").getBoundingClientRect();
  const geometry = modularLayout[activeLayoutMode][widget.id];
  const cellWidth = modularGridRowHeight;
  const interaction = {
    widget,
    type,
    pointerId: event.pointerId,
    layoutBounds,
    cellWidth,
    rowHeight: modularGridRowHeight,
    startX: event.clientX,
    startY: event.clientY,
    startGeometry: { ...geometry },
  };

  if (type === "move") {
    interaction.offsetX =
      Math.floor((event.clientX - layoutBounds.left) / cellWidth) -
      (geometry.x - 1);
    interaction.offsetY =
      Math.floor((event.clientY - layoutBounds.top) / modularGridRowHeight) -
      (geometry.y - 1);
  }

  activeModularInteraction = interaction;
  setBlockingWidget(null);
  widget.element.style.willChange = "transform";
  document.body.classList.add("layout-interacting");
  event.currentTarget.setPointerCapture(event.pointerId);
}

function initializeModularLayout() {
  const layout = getElement("dashboardLayout");

  modularWidgets.forEach((widget) => {
    const moveHandle = document.createElement("button");
    moveHandle.type = "button";
    moveHandle.className = "widget-move";
    moveHandle.textContent = "MOVE";
    moveHandle.setAttribute("aria-label", `Move ${widget.label}`);
    moveHandle.title = `Move ${widget.label}; use arrow keys to nudge`;
    moveHandle.addEventListener("pointerdown", (event) =>
      beginModularInteraction(event, widget, "move"),
    );
    moveHandle.addEventListener("keydown", (event) => {
      if (
        !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
          event.key,
        )
      ) {
        return;
      }
      event.preventDefault();
      const geometry = modularLayout[activeLayoutMode][widget.id];
      const candidate = { ...geometry };
      if (event.key === "ArrowLeft") candidate.x -= 1;
      if (event.key === "ArrowRight") candidate.x += 1;
      if (event.key === "ArrowUp") candidate.y -= 1;
      if (event.key === "ArrowDown") candidate.y += 1;
      if (tryApplyWidgetGeometry(widget, candidate)) saveModularLayout();
    });

    const resizeHandle = document.createElement("button");
    resizeHandle.type = "button";
    resizeHandle.className = "widget-resize";
    resizeHandle.setAttribute("aria-label", `Resize ${widget.label}`);
    resizeHandle.title = `Resize ${widget.label}; use arrow keys to adjust`;
    resizeHandle.addEventListener("pointerdown", (event) =>
      beginModularInteraction(event, widget, "resize"),
    );
    resizeHandle.addEventListener("keydown", (event) => {
      if (
        !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
          event.key,
        )
      ) {
        return;
      }
      event.preventDefault();
      const geometry = modularLayout[activeLayoutMode][widget.id];
      const candidate = { ...geometry };
      if (event.key === "ArrowLeft") candidate.w -= 1;
      if (event.key === "ArrowRight") candidate.w += 1;
      if (event.key === "ArrowUp") candidate.h -= 1;
      if (event.key === "ArrowDown") candidate.h += 1;
      if (tryApplyWidgetGeometry(widget, candidate)) saveModularLayout();
    });

    widget.element.append(moveHandle, resizeHandle);
  });

  applyModularLayout();
  document.addEventListener("pointermove", updateModularInteraction);
  document.addEventListener("pointerup", finishModularInteraction);
  document.addEventListener("pointercancel", finishModularInteraction);
  window.addEventListener("resize", () => {
    const nextMode = getModularLayoutMode();
    activeLayoutMode = nextMode;
    applyModularLayout();
  });

  const observer = new ResizeObserver((entries) => {
    entries.forEach(({ target }) => {
      if (target === layout) {
        if (
          Math.abs(getModularLayoutWidth() - modularAppliedLayoutWidth) >= 0.5
        ) {
          applyModularLayout();
        }
        return;
      }

      const canvas = target.querySelector("canvas");
      if (canvas) resizeCanvas(canvas);
    });
  });
  observer.observe(layout);
  modularWidgets.forEach((widget) => observer.observe(widget.element));
}

