import { SOUNDS, playSound } from './AudioMixer.js';

let taskbarApps = null;
let initialized = false;

const windows = new Map();
const windowPopups = new Set();
let zIndexCounter = 10;
let pointerInteraction = null;

const TASKBAR_HEIGHT = 30;
const TITLE_BAR_HEIGHT = 29;
const MIN_WIDTH = 320;
const MIN_HEIGHT = 240;
const DRAG_THRESHOLD_PX = 4;
const RESIZE_DIRS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

function getClampMinWidth(app, bounds) {
    const minWidth = app?.minWidth || 0;
    return app?.hardMinWidth ? minWidth : Math.min(minWidth, bounds.width);
}

function clampRectToBounds(rect, bounds, app = null) {
    const effectiveMinW = getClampMinWidth(app, bounds);
    const effectiveMinH = Math.min(app?.minHeight || 0, bounds.height);
    const width = Math.max(effectiveMinW, Math.min(rect.width, bounds.width));
    const height = Math.max(effectiveMinH, Math.min(rect.height, bounds.height));
    const maxLeft = Math.max(bounds.left, bounds.right - width);
    const maxTop = Math.max(bounds.top, bounds.bottom - height);
    return {
        left: Math.max(bounds.left, Math.min(rect.left, maxLeft)),
        top: Math.max(bounds.top, Math.min(rect.top, maxTop)),
        width,
        height
    };
}

function getTitleBarDragRect(winEl, appEntry, pointerX) {
    const rect = winEl.getBoundingClientRect();
    if (!winEl.classList.contains("maximized")) {
        return { rect, wasMaximized: false };
    }
    const bounds = getSafeViewportBounds();
    const restoreRect = appEntry.savedRect || getDefaultRestoreRect(winEl, appEntry);
    const effectiveMinW = getClampMinWidth(appEntry, bounds);
    const width = Math.max(effectiveMinW, Math.min(restoreRect.width, bounds.width));
    const ratioX = rect.width > 0
        ? Math.max(0, Math.min(1, (pointerX - rect.left) / rect.width))
        : 0.5;
    const clamped = clampRectToBounds({
        ...restoreRect,
        left: pointerX - ratioX * width,
        top: rect.top
    }, bounds, appEntry);
    return { rect: clamped, wasMaximized: true };
}

function applyResizeRect(winEl, dir, startRect, dx, dy, appEntry) {
    const bounds = getSafeViewportBounds();
    const minWidth = Math.min(appEntry.minWidth, startRect.width);
    const minHeight = Math.min(appEntry.minHeight, startRect.height);

    let { left, top, width, height } = startRect;
    if (dir.includes("e")) {
        width = Math.max(minWidth, Math.min(startRect.width + dx, bounds.right - left));
    }
    if (dir.includes("s")) {
        height = Math.max(minHeight, Math.min(startRect.height + dy, bounds.bottom - top));
    }
    if (dir.includes("w")) {
        const minLeft = Math.min(bounds.left, startRect.right - minWidth);
        left = Math.max(minLeft, Math.min(startRect.left + dx, startRect.right - minWidth));
        width = startRect.right - left;
    }
    if (dir.includes("n")) {
        const minTop = Math.min(bounds.top, startRect.bottom - minHeight);
        top = Math.max(minTop, Math.min(startRect.top + dy, startRect.bottom - minHeight));
        height = startRect.bottom - top;
    }

    Object.assign(winEl.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`
    });
}

// Dismisses a popup when clicking outside it
export function registerDismissiblePopup({
    isOpen,
    containsTarget,
    onClose,
    capture = false
}) {
    const handler = (e) => {
        if (!isOpen()) return;
        if (!containsTarget(e.target)) {
            onClose();
        }
    };
    document.addEventListener("pointerdown", handler, capture);
    return () => document.removeEventListener("pointerdown", handler, capture);
}

// Re-dispatches same-origin iframe clicks onto the host frame so parent
// windows raise and shell popups dismiss normally.
export function bridgeIframePointerDown(frameEl) {
    if (!frameEl) return { attach() {}, detach() {} };

    const onFramePointerDown = (event) => {
        try { frameEl.contentWindow?.focus?.(); } catch { /* ignore */ }
        const rect = frameEl.getBoundingClientRect();
        const EventCtor = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
        frameEl.dispatchEvent(new EventCtor("pointerdown", {
            bubbles: true,
            cancelable: true,
            button: event.button,
            buttons: event.buttons,
            clientX: rect.left + event.clientX,
            clientY: rect.top + event.clientY
        }));
    };

    const attach = () => {
        try {
            const cw = frameEl.contentWindow;
            if (!cw) return;
            cw.removeEventListener("pointerdown", onFramePointerDown, true);
            cw.addEventListener("pointerdown", onFramePointerDown, true);
        } catch {
            // Ignore cross-origin frame access
        }
    };

    const detach = () => {
        try {
            frameEl.contentWindow?.removeEventListener("pointerdown", onFramePointerDown, true);
        } catch {
            // Ignore cross-origin frame access
        }
    };

    return { attach, detach };
}

export function onViewportResize(handler) {
    let rafId = 0;
    const run = () => {
        handler();
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
            rafId = 0;
            handler();
        });
    };
    window.addEventListener("resize", run);
    window.addEventListener("orientationchange", run);
    window.visualViewport?.addEventListener("resize", run);
    return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener("resize", run);
        window.removeEventListener("orientationchange", run);
        window.visualViewport?.removeEventListener("resize", run);
    };
}

export function getSafeViewportBounds() {
    const styles = getComputedStyle(document.body);
    const left = parseFloat(styles.paddingLeft) || 0;
    const rightInset = parseFloat(styles.paddingRight) || 0;
    const top = parseFloat(styles.paddingTop) || 0;
    const bottomInset = parseFloat(styles.paddingBottom) || 0;
    const viewportWidth = document.documentElement?.clientWidth || window.innerWidth;
    const viewportHeight = document.body?.clientHeight || window.innerHeight;
    const right = Math.max(left, viewportWidth - rightInset);
    const bottom = Math.max(top, viewportHeight - bottomInset - TASKBAR_HEIGHT);
    return {
        left,
        top,
        right,
        bottom,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top)
    };
}

function clampToScreen(app) {
    const { winEl, minHeight = 0 } = app;
    if (winEl.classList.contains("maximized")) return;
    const bounds = getSafeViewportBounds();
    const effectiveMinW = getClampMinWidth(app, bounds);
    const effectiveMinH = Math.min(minHeight, bounds.height);
    if (winEl.style.width) {
        const maxW = Math.max(effectiveMinW, bounds.width);
        if (winEl.offsetWidth > maxW) {
            winEl.style.width = `${maxW}px`;
        } else if (effectiveMinW > 0 && winEl.offsetWidth < effectiveMinW) {
            winEl.style.width = `${effectiveMinW}px`;
        }
    }
    if (winEl.style.height) {
        if (winEl.offsetHeight > bounds.height) {
            winEl.style.height = `${bounds.height}px`;
        } else if (effectiveMinH > 0 && winEl.offsetHeight < effectiveMinH) {
            winEl.style.height = `${effectiveMinH}px`;
        }
    }
    const rect = winEl.getBoundingClientRect();
    const maxX = Math.max(bounds.left, bounds.right - winEl.offsetWidth);
    const maxY = Math.max(bounds.top, bounds.bottom - winEl.offsetHeight);
    winEl.style.left = `${Math.max(bounds.left, Math.min(rect.left, maxX))}px`;
    winEl.style.top = `${Math.max(bounds.top, Math.min(rect.top, maxY))}px`;
}

function getTaskbarTransform(winEl, taskEl) {
    if (!taskEl) return "none";
    const winRect = winEl.getBoundingClientRect();
    const taskRect = taskEl.getBoundingClientRect();
    const scale = taskRect.width / winRect.width;
    const deltaX = (taskRect.left + taskRect.width / 2) - (winRect.left + winRect.width / 2);
    const deltaY = (taskRect.top + taskRect.height / 2) - (winRect.top + winRect.height / 2);
    return `translate(${deltaX}px, ${deltaY}px) scale(${scale})`;
}

function getDefaultRestoreRect(winEl, appEntry = null) {
    const styles = getComputedStyle(winEl);
    const bounds = getSafeViewportBounds();
    const cssW = parseInt(styles.getPropertyValue("--win-w")) || 680;
    const cssH = parseInt(styles.getPropertyValue("--win-h")) || 390;
    const minWidth = getClampMinWidth(appEntry, bounds);
    const minHeight = Math.min(appEntry?.minHeight || 0, bounds.height);
    const width = Math.max(minWidth, Math.min(cssW, bounds.width * 0.95));
    const height = Math.max(minHeight, Math.min(cssH, Math.max(0, bounds.height - 16)));
    return {
        width,
        height,
        left: Math.max(bounds.left, bounds.left + (bounds.width - width) / 2),
        top: Math.max(bounds.top, bounds.top + (bounds.height - height) / 2)
    };
}

function extractTitleBarText(titleBarText) {
    const titleClone = titleBarText.cloneNode(true);
    titleClone.querySelector(".window-icon")?.remove();
    return titleClone.textContent.trim();
}

function setTitleBarContent(titleBarText, iconEl, title) {
    let labelEl = titleBarText.querySelector(".title-bar-label");
    if (!labelEl) {
        labelEl = document.createElement("span");
        labelEl.className = "title-bar-label";
    }
    labelEl.textContent = title;
    titleBarText.textContent = "";
    if (iconEl) titleBarText.appendChild(iconEl);
    titleBarText.appendChild(labelEl);
}

function createTaskbarItem(winEl) {
    const titleBarText = winEl.querySelector(".title-bar-text");
    const iconEl = titleBarText.querySelector(".window-icon");

    const taskEl = document.createElement("button");
    taskEl.type = "button";
    taskEl.className = "xp-reset-btn taskbar-item";

    if (iconEl) {
        const taskIcon = iconEl.cloneNode(true);
        taskIcon.classList.replace("window-icon", "taskbar-icon");
        taskEl.appendChild(taskIcon);
    }

    const title = extractTitleBarText(titleBarText);
    const taskLabel = document.createElement("span");
    taskLabel.textContent = title;
    taskEl.title = title;
    taskEl.appendChild(taskLabel);

    if (winEl.style.display === "none") {
        taskEl.style.display = "none";
    } else {
        taskEl.classList.add("active");
    }

    taskbarApps.appendChild(taskEl);
    return { taskEl, taskLabel };
}

export function setWindowTitle(id, title, icon) {
    const app = windows.get(id);
    if (!app) return;

    const titleBarText = app.winEl.querySelector(".title-bar-text");
    const iconEl = titleBarText.querySelector(".window-icon");
    const taskIcon = app.taskEl?.querySelector(".taskbar-icon");

    if (icon !== undefined) {
        for (const el of [iconEl, taskIcon]) {
            if (!el) continue;
            if (el.tagName === "IMG") {
                el.setAttribute("src", icon);
            } else {
                el.textContent = icon;
            }
        }
    }

    setTitleBarContent(titleBarText, iconEl, title);

    if (app.taskLabel) {
        app.taskLabel.textContent = title;
    }
    if (app.taskEl) {
        app.taskEl.title = title;
    }
}

export function nextZIndex() {
    return ++zIndexCounter;
}

function setOwnerBlocked(ownerId, modalId) {
    const owner = windows.get(ownerId);
    if (!owner) return;

    const isBlocked = Boolean(modalId);
    owner.blockedBy = modalId || null;
    owner.winEl.classList.toggle("modal-blocked", isBlocked);

    const bodyEl = owner.winEl.querySelector(".window-body");
    const controlsEl = owner.winEl.querySelector(".title-bar-controls");
    if (bodyEl) bodyEl.inert = isBlocked;
    if (controlsEl) controlsEl.inert = isBlocked;

    if (isBlocked && owner.winEl.contains(document.activeElement)) {
        document.activeElement.blur();
    }
}

function focusModalChain(ownerId) {
    const owner = windows.get(ownerId);
    if (!owner?.blockedBy) return;

    bringToFront(ownerId);

    let modal = windows.get(owner.blockedBy);
    while (modal?.blockedBy && windows.has(modal.blockedBy)) {
        modal = windows.get(modal.blockedBy);
    }
    if (!modal) return;

    modal.winEl.classList.remove("modal-flash");
    void modal.winEl.offsetWidth;
    modal.winEl.classList.add("modal-flash");
    playSound(SOUNDS.DING);
    modal.onBlockedFocus?.();
}

export function getWindowIdForElement(element) {
    if (!(element instanceof Element)) return null;
    for (const [id, app] of windows) {
        if (app.winEl.contains(element)) return id;
    }
    return null;
}

function raiseOwnedWindows(ownerId) {
    for (const [childId, child] of windows) {
        if (child.activeOwnerId !== ownerId || child.winEl.style.display === "none") continue;
        child.winEl.style.zIndex = ++zIndexCounter;
        raiseOwnedWindows(childId);
    }
}

export function bringToFront(id) {
    const targetApp = windows.get(id);
    if (!targetApp) return;

    if (targetApp.blockedBy && windows.has(targetApp.blockedBy)) {
        if (targetApp.winEl.style.display !== "none") {
            targetApp.winEl.style.zIndex = ++zIndexCounter;
        }
        bringToFront(targetApp.blockedBy);
        return;
    }

    const activeTaskId = targetApp.activeOwnerId && !targetApp.activeModal
        ? targetApp.activeOwnerId
        : id;

    windows.forEach((app, appId) => {
        const isTarget = appId === id;
        app.winEl.classList.toggle("unfocused", !isTarget);
        app.taskEl?.classList.toggle("active", appId === activeTaskId);
        if (isTarget) {
            app.winEl.style.zIndex = ++zIndexCounter;
        } else {
            app.onBlur?.();
        }
    });

    raiseOwnedWindows(id);
}

export function blurAllWindows() {
    windows.forEach((app) => {
        app.winEl.classList.add("unfocused");
        app.taskEl?.classList.remove("active");
        app.onBlur?.();
    });
}

export function attachWindowPopup(popupEl) {
    if (!popupEl) return () => {};
    if (popupEl.parentElement !== document.body) {
        document.body.appendChild(popupEl);
    }
    const stopBubble = (e) => e.stopPropagation();
    popupEl.addEventListener("pointerdown", stopBubble);
    windowPopups.add(popupEl);
    return () => {
        popupEl.removeEventListener("pointerdown", stopBubble);
        windowPopups.delete(popupEl);
        popupEl.remove();
    };
}

export function positionWindowPopup(
    popupEl,
    anchorEl,
    { ownerEl = anchorEl?.closest?.(".window"), side = "below", margin = 4, zIndexOffset = 1 } = {}
) {
    if (!popupEl || !anchorEl) return;
    const bounds = getSafeViewportBounds();
    const anchorRect = anchorEl.getBoundingClientRect();
    popupEl.style.maxHeight = "";

    const naturalH = popupEl.offsetHeight || popupEl.scrollHeight || 0;
    const popupW = Math.min(popupEl.offsetWidth || 0, Math.max(0, bounds.width - margin * 2));
    const minLeft = bounds.left + margin;
    const maxLeft = Math.max(minLeft, bounds.right - margin - popupW);
    const minTop = bounds.top + margin;

    let left;
    let top;
    let maxHeight;

    if (side === "submenu") {
        maxHeight = Math.max(32, bounds.height - margin * 2);
        const renderedH = Math.min(naturalH, maxHeight);
        const maxTop = Math.max(minTop, bounds.bottom - margin - renderedH);
        top = Math.max(minTop, Math.min(anchorRect.top - 1, maxTop));
        left = anchorRect.right + popupW <= bounds.right - margin
            ? anchorRect.right
            : Math.max(minLeft, anchorRect.left - popupW);
    } else {
        const spaceBelow = Math.max(0, bounds.bottom - margin - anchorRect.bottom);
        const spaceAbove = Math.max(0, anchorRect.top - minTop);
        const openAbove = spaceBelow < naturalH && spaceAbove > spaceBelow;
        maxHeight = Math.max(32, openAbove ? spaceAbove : spaceBelow);
        const renderedH = Math.min(naturalH, maxHeight);
        top = openAbove
            ? Math.max(minTop, anchorRect.top - renderedH)
            : Math.min(anchorRect.bottom, bounds.bottom - margin - renderedH);
        left = Math.max(minLeft, Math.min(anchorRect.left, maxLeft));
    }

    const baseZ = Number(ownerEl?.style.zIndex) || 10;
    Object.assign(popupEl.style, {
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        maxHeight: `${Math.round(maxHeight)}px`,
        zIndex: String(baseZ + zIndexOffset)
    });
}

export function isClickInsideAnyWindow(target) {
    for (const { winEl } of windows.values()) {
        if (winEl.contains(target)) return true;
    }
    for (const popupEl of windowPopups) {
        if (popupEl.contains(target)) return true;
    }
    return false;
}

export function centerWindow(id) {
    const app = windows.get(id);
    if (!app) return;
    const { winEl } = app;
    const bounds = getSafeViewportBounds();
    winEl.style.left = `${Math.max(bounds.left, bounds.left + (bounds.width - winEl.offsetWidth) / 2)}px`;
    winEl.style.top = `${Math.max(bounds.top, bounds.top + (bounds.height - winEl.offsetHeight) / 2)}px`;
}

export function toggleMaximize(id) {
    const app = windows.get(id);
    if (!app || app.blockedBy || !app.maximizable || !app.btnMax) return;

    const { winEl, btnMax } = app;
    clearTimeout(app.animTimer);

    const currentRect = winEl.getBoundingClientRect();
    Object.assign(winEl.style, {
        transition: "none",
        left: `${currentRect.left}px`,
        top: `${currentRect.top}px`,
        width: `${currentRect.width}px`,
        height: `${currentRect.height}px`
    });
    void winEl.offsetHeight;

    const isMaximizing = !winEl.classList.contains("maximized");
    winEl.classList.toggle("maximized", isMaximizing);
    btnMax.setAttribute("aria-label", isMaximizing ? "Restore" : "Maximize");
    if (!isMaximizing) {
        playSound(SOUNDS.RESTORE);
    }

    winEl.style.transition = "left 0.2s ease-out, top 0.2s ease-out, width 0.2s ease-out, height 0.2s ease-out";

    if (isMaximizing) {
        app.savedRect = {
            left: currentRect.left,
            top: currentRect.top,
            width: currentRect.width,
            height: currentRect.height
        };
        Object.assign(winEl.style, {
            left: "",
            top: "",
            width: "",
            height: ""
        });
    } else {
        const target = clampRectToBounds(
            app.savedRect || getDefaultRestoreRect(winEl, app),
            getSafeViewportBounds(),
            app
        );
        Object.assign(winEl.style, {
            left: `${target.left}px`,
            top: `${target.top}px`,
            width: `${target.width}px`,
            height: `${target.height}px`
        });
    }

    app.animTimer = setTimeout(() => {
        winEl.style.transition = "none";
    }, 200);

    bringToFront(id);
}

function setOwnedWindowsHidden(ownerId, hide) {
    for (const [childId, child] of windows) {
        if (child.activeOwnerId !== ownerId) continue;
        if (hide) {
            if (child.winEl.style.display === "none") continue;
            clearTimeout(child.animTimer);
            child.winEl.style.display = "none";
            child.winEl.classList.add("unfocused");
            child.hiddenByOwner = true;
            setOwnedWindowsHidden(childId, true);
        } else if (child.hiddenByOwner) {
            child.hiddenByOwner = false;
            child.winEl.style.display = "flex";
            clampToScreen(child);
            setOwnedWindowsHidden(childId, false);
        }
    }
}

export function minimizeWindow(id) {
    const app = windows.get(id);
    if (!app || app.blockedBy || app.winEl.style.display === "none") return;
    const { winEl, taskEl } = app;
    setOwnedWindowsHidden(id, true);
    playSound(SOUNDS.MINIMIZE);
    clearTimeout(app.animTimer);

    winEl.style.transformOrigin = "center center";
    winEl.style.transition = "transform 0.25s ease-in, opacity 0.25s ease-in";
    winEl.style.transform = getTaskbarTransform(winEl, taskEl);
    winEl.style.opacity = "0";

    app.animTimer = setTimeout(() => {
        winEl.style.display = "none";
        winEl.style.transform = "none";
        winEl.style.opacity = "1";
        winEl.style.transition = "none";
        winEl.classList.add("unfocused");
        taskEl?.classList.remove("active");
    }, 250);
}

export function restoreWindow(id) {
    const app = windows.get(id);
    if (!app) return;
    const { winEl, taskEl } = app;
    setOwnedWindowsHidden(id, false);
    playSound(SOUNDS.RESTORE);
    clearTimeout(app.animTimer);

    winEl.style.display = "flex";
    winEl.style.transform = "none";
    winEl.style.opacity = "1";
    winEl.style.transition = "none";
    clampToScreen(app);

    winEl.style.opacity = "0";
    winEl.style.transformOrigin = "center center";
    winEl.style.transform = getTaskbarTransform(winEl, taskEl);
    void winEl.offsetHeight;

    winEl.style.transition = "transform 0.25s ease-out, opacity 0.25s ease-out";
    winEl.style.transform = "translate(0, 0) scale(1)";
    winEl.style.opacity = "1";

    app.animTimer = setTimeout(() => {
        winEl.style.transition = "none";
        winEl.style.transform = "none";
    }, 250);
}

export function openWindow(id, options = {}) {
    const app = windows.get(id);
    if (!app) return;
    const { winEl, taskEl } = app;
    const wasMinimized = winEl.style.display === "none" && taskEl && taskEl.style.display !== "none";

    if (wasMinimized) {
        restoreWindow(id);
    } else {
        clearTimeout(app.animTimer);

        winEl.style.transition = "none";
        winEl.style.transform = "none";
        winEl.style.opacity = "1";
        winEl.style.display = "flex";

        if (options.cascadeOffset && !winEl.classList.contains("maximized")) {
            const rect = winEl.getBoundingClientRect();
            winEl.style.left = `${rect.left + options.cascadeOffset}px`;
            winEl.style.top = `${rect.top + options.cascadeOffset}px`;
        }
        clampToScreen(app);

        if (taskEl && taskEl.style.display === "none") {
            taskbarApps.appendChild(taskEl);
            taskEl.style.display = "flex";
            taskEl.classList.remove("slide-in");
            void taskEl.offsetWidth;
            taskEl.classList.add("slide-in");
        }
    }

    const effectiveOwnerId = options.ownerId ?? app.ownerId ?? null;
    const isModal = Boolean(options.modal ?? app.modal);
    app.hiddenByOwner = false;
    if (app.activeOwnerId && app.activeModal && (app.activeOwnerId !== effectiveOwnerId || !isModal)) {
        setOwnerBlocked(app.activeOwnerId, null);
    }
    app.activeOwnerId = effectiveOwnerId;
    app.activeModal = isModal;
    if (effectiveOwnerId && isModal) {
        setOwnerBlocked(effectiveOwnerId, id);
    }

    bringToFront(id);
}

export function unregisterWindow(id) {
    const app = windows.get(id);
    if (!app) return;
    clearTimeout(app.animTimer);
    if (app.activeOwnerId && app.activeModal) {
        setOwnerBlocked(app.activeOwnerId, null);
    }
    app.taskEl?.remove();
    app.winEl.remove();
    windows.delete(id);
}

function isAppTaskbarOpen(app) {
    return Boolean(app?.taskEl && app.taskEl.style.display !== "none");
}

export function isTaskbarWindowOpen(id) {
    return isAppTaskbarOpen(windows.get(id));
}

export function getOpenTaskbarWindowCount() {
    let count = 0;
    for (const app of windows.values()) {
        if (isAppTaskbarOpen(app)) count++;
    }
    return count;
}

export function closeWindow(id) {
    const app = windows.get(id);
    if (!app || app.blockedBy) return;
    app.closing = true;
    for (const [childId, child] of Array.from(windows.entries())) {
        if (child.activeOwnerId !== id) continue;
        child.blockedBy = null;
        closeWindow(childId);
    }
    clearTimeout(app.animTimer);
    app.winEl.style.display = "none";
    app.winEl.classList.remove("modal-flash");
    if (app.taskEl) {
        app.taskEl.style.display = "none";
        app.taskEl.classList.remove("active");
    }
    const ownerId = app.activeOwnerId;
    const wasModal = app.activeModal;
    app.activeOwnerId = null;
    app.activeModal = false;
    app.hiddenByOwner = false;
    app.closing = false;
    if (ownerId) {
        if (wasModal) {
            setOwnerBlocked(ownerId, null);
        }
        const owner = windows.get(ownerId);
        if (owner && !owner.closing && owner.winEl.style.display !== "none") {
            bringToFront(ownerId);
        }
    }
    app.onClose?.(ownerId);
}

export function closeAllWindows() {
    for (const [id, app] of Array.from(windows.entries())) {
        app.blockedBy = null;
        if (app.activeOwnerId) {
            setOwnerBlocked(app.activeOwnerId, null);
            app.activeOwnerId = null;
        }
        closeWindow(id);
    }
}

export function registerWindow({
    id,
    winEl,
    onClose,
    onBlur,
    onResize,
    onBlockedFocus,
    ownerId = null,
    modal = true,
    resizable = true,
    maximizable = true,
    minWidth = null,
    minHeight = null,
    hardMinWidth = false,
    showInTaskbar = true
}) {
    initWindowManager();
    const { taskEl, taskLabel } = showInTaskbar
        ? createTaskbarItem(winEl)
        : { taskEl: null, taskLabel: null };
    const titleBar = winEl.querySelector(".title-bar");
    const titleBarText = winEl.querySelector(".title-bar-text");
    if (titleBarText) {
        setTitleBarContent(
            titleBarText,
            titleBarText.querySelector(".window-icon"),
            extractTitleBarText(titleBarText)
        );
    }
    const btnMin = winEl.querySelector('[aria-label="Minimize"]');
    const btnMax = winEl.querySelector('[aria-label="Maximize"], [aria-label="Restore"]');
    const btnClose = winEl.querySelector('[aria-label="Close"]');
    const canMaximize = maximizable && Boolean(btnMax);

    if (btnMax) {
        btnMax.setAttribute("aria-label", winEl.classList.contains("maximized") ? "Restore" : "Maximize");
    }

    const isResizable = Array.isArray(resizable) ? resizable.length > 0 : Boolean(resizable);

    const appEntry = {
        winEl,
        taskEl,
        taskLabel,
        btnMax,
        maximizable: canMaximize,
        minWidth: Number.isFinite(minWidth) ? minWidth : (isResizable ? MIN_WIDTH : 0),
        minHeight: Number.isFinite(minHeight) ? minHeight : (isResizable ? MIN_HEIGHT : 0),
        hardMinWidth: Boolean(hardMinWidth),
        ownerId,
        modal: Boolean(modal),
        activeOwnerId: null,
        activeModal: false,
        hiddenByOwner: false,
        closing: false,
        blockedBy: null,
        onClose,
        onBlur,
        onResize,
        onBlockedFocus,
        animTimer: null,
        savedRect: null
    };
    windows.set(id, appEntry);

    for (const evtType of ["pointerdown", "mousedown", "click", "dblclick", "keydown"]) {
        winEl.addEventListener(evtType, (e) => {
            if (!appEntry.blockedBy) return;
            e.preventDefault();
            e.stopPropagation();
            if (evtType === "pointerdown") {
                focusModalChain(id);
            }
        }, true);
    }

    winEl.addEventListener("pointerdown", () => bringToFront(id));
    btnMin?.addEventListener("click", () => minimizeWindow(id));
    if (canMaximize) {
        btnMax.addEventListener("click", () => toggleMaximize(id));
    }
    btnClose?.addEventListener("click", () => closeWindow(id));

    titleBar.addEventListener("dblclick", (e) => {
        if (!canMaximize || e.target.closest(".title-bar-controls")) return;
        toggleMaximize(id);
    });

    const beginWindowInteraction = (targetEl, e, { rect, wasMaximized = false, isResize = false, onMove }) => {
        bringToFront(id);
        targetEl.setPointerCapture(e.pointerId);
        pointerInteraction = {
            id,
            winEl,
            active: false,
            startX: e.clientX,
            startY: e.clientY,
            initialRect: rect,
            wasMaximized,
            isResize,
            onMove
        };
    };

    titleBar.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest(".title-bar-controls")) return;
        e.preventDefault();
        const { rect, wasMaximized } = getTitleBarDragRect(winEl, appEntry, e.clientX);
        beginWindowInteraction(titleBar, e, {
            rect,
            wasMaximized,
            onMove: (dx, dy) => {
                const bounds = getSafeViewportBounds();
                const maxTop = Math.max(bounds.top, bounds.bottom - TITLE_BAR_HEIGHT);
                winEl.style.left = `${rect.left + dx}px`;
                winEl.style.top = `${Math.max(bounds.top, Math.min(rect.top + dy, maxTop))}px`;
            }
        });
    });

    const bindResizeHandle = (handle, dir) => {
        if (!handle) return;
        handle.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 || winEl.classList.contains("maximized")) return;
            e.stopPropagation();
            e.preventDefault();
            const rect = winEl.getBoundingClientRect();
            beginWindowInteraction(handle, e, {
                rect,
                isResize: true,
                onMove: (dx, dy) => applyResizeRect(winEl, dir, rect, dx, dy, appEntry)
            });
        });
    };

    if (Array.isArray(resizable)) {
        for (const { el, dir } of resizable) {
            bindResizeHandle(el, dir);
        }
    } else if (resizable) {
        for (const dir of RESIZE_DIRS) {
            const handle = document.createElement("div");
            handle.className = `resize-handle resize-${dir}`;
            bindResizeHandle(handle, dir);
            winEl.appendChild(handle);
        }
    }

    if (taskEl) {
        taskEl.addEventListener("click", (e) => {
            e.stopPropagation();
            if (appEntry.blockedBy) {
                e.preventDefault();
                focusModalChain(id);
                return;
            }
            if (winEl.style.display === "none") {
                restoreWindow(id);
                bringToFront(id);
            } else if (!taskEl.classList.contains("active")) {
                bringToFront(id);
            } else {
                minimizeWindow(id);
            }
        });
    }
}

export function initWindowManager() {
    if (initialized) return;
    initialized = true;
    taskbarApps = document.getElementById("taskbar-apps");

    document.addEventListener("pointermove", (e) => {
        if (!pointerInteraction) return;
        const dx = e.clientX - pointerInteraction.startX;
        const dy = e.clientY - pointerInteraction.startY;
        if (!pointerInteraction.active) {
            if (Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return;
            pointerInteraction.active = true;

            const app = windows.get(pointerInteraction.id);
            clearTimeout(app?.animTimer);
            Object.assign(pointerInteraction.winEl.style, {
                transition: "none",
                transform: "none"
            });

            if (pointerInteraction.wasMaximized) {
                pointerInteraction.winEl.classList.remove("maximized");
                app?.btnMax?.setAttribute("aria-label", "Maximize");
                Object.assign(pointerInteraction.winEl.style, {
                    left: `${pointerInteraction.initialRect.left}px`,
                    top: `${pointerInteraction.initialRect.top}px`,
                    width: `${pointerInteraction.initialRect.width}px`,
                    height: `${pointerInteraction.initialRect.height}px`
                });
            }
        }
        pointerInteraction.onMove(dx, dy);
    });

    const endPointerInteraction = (commit) => {
        const state = pointerInteraction;
        pointerInteraction = null;
        if (!state?.active) return;

        if (commit) return;

        const app = windows.get(state.id);
        if (state.wasMaximized) {
            state.winEl.classList.add("maximized");
            app?.btnMax?.setAttribute("aria-label", "Restore");
            Object.assign(state.winEl.style, {
                left: "",
                top: "",
                width: "",
                height: ""
            });
        } else {
            state.winEl.style.left = `${state.initialRect.left}px`;
            state.winEl.style.top = `${state.initialRect.top}px`;
            if (state.isResize) {
                state.winEl.style.width = `${state.initialRect.width}px`;
                state.winEl.style.height = `${state.initialRect.height}px`;
            }
        }
    };

    document.addEventListener("pointerup", () => endPointerInteraction(true));
    document.addEventListener("pointercancel", () => endPointerInteraction(false));

    onViewportResize(() => {
        for (const app of windows.values()) {
            app.onResize?.();
            if (app.winEl.style.display !== "none") {
                clampToScreen(app);
            }
        }
    });
}
