import { XPWindow } from '../os/XPWindow.js';
import { define, open } from '../os/AppHost.js';
import { getNode, getPathString, isFileNode, isImageFile, listFilesInFolder, resolvePath } from '../filesystem.js';

const VIEWER_ID = "picture-viewer";
const VIEWER_ICON = "assets/apps/picture_viewer_16.png";
const ZOOM_STEP = 0.25;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

function resolveImageTarget(imagePath) {
    if (!imagePath) return null;
    const parts = Array.isArray(imagePath) ? imagePath : resolvePath(imagePath);
    const node = parts ? getNode(parts) : null;
    const fileName = parts?.[parts.length - 1] || "";
    if (!isFileNode(node) || !isImageFile(fileName)) return null;
    return { parts, node, fileName };
}

// Windows Picture and Fax Viewer window
class PictureViewerApp extends XPWindow {
    constructor() {
        const winEl = document.getElementById("picture-viewer-window");
        super({ id: VIEWER_ID, winEl, statusBar: false });

        this.stageEl = winEl.querySelector(".picviewer-stage");
        this.imgEl = document.getElementById("picviewer-img");
        this.prevBtn = document.getElementById("picviewer-prev");
        this.nextBtn = document.getElementById("picviewer-next");
        this.fitBtn = document.getElementById("picviewer-best-fit");
        this.actualBtn = document.getElementById("picviewer-actual");
        this.zoomInBtn = document.getElementById("picviewer-zoom-in");
        this.zoomOutBtn = document.getElementById("picviewer-zoom-out");

        this.folderImages = [];
        this.currentIndex = -1;
        this.zoom = 1;
        this.actualSize = false;

        this.bindEvents();
    }

    onOpen() {
        this.winEl.focus({ preventScroll: true });
    }

    onClose() {
        this.imgEl?.removeAttribute("src");
        this.setFitMode(false);
    }

    bindEvents() {
        this.imgEl?.addEventListener("load", () => this.updateImageView());
        if (this.stageEl && typeof ResizeObserver === "function") {
            let lastW = this.stageEl.offsetWidth;
            let lastH = this.stageEl.offsetHeight;
            new ResizeObserver(() => {
                const nextW = this.stageEl.offsetWidth;
                const nextH = this.stageEl.offsetHeight;
                if (nextW === lastW && nextH === lastH) return;
                lastW = nextW;
                lastH = nextH;
                if (!this.actualSize && this.zoom !== 1) this.updateImageView();
            }).observe(this.stageEl);
        }
        this.winEl.querySelector(".picviewer-toolbar")?.addEventListener("click", (e) => {
            if (e.detail > 0 && e.target.closest("button")) {
                this.winEl.focus({ preventScroll: true });
            }
        });

        this.prevBtn?.addEventListener("click", () => this.stepImage(-1));
        this.nextBtn?.addEventListener("click", () => this.stepImage(1));
        this.fitBtn?.addEventListener("click", () => this.setFitMode(false));
        this.actualBtn?.addEventListener("click", () => this.setFitMode(true));
        this.zoomInBtn?.addEventListener("click", () => this.stepZoom(ZOOM_STEP));
        this.zoomOutBtn?.addEventListener("click", () => this.stepZoom(-ZOOM_STEP));

        this.winEl.addEventListener("keydown", (e) => {
            const action = this.getShortcutAction(e);
            if (!action) return;
            e.preventDefault();
            action();
        });
    }

    getShortcutAction(e) {
        if (e.altKey) return null;
        if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") return () => this.stepZoom(ZOOM_STEP);
        if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") return () => this.stepZoom(-ZOOM_STEP);

        if (e.ctrlKey || e.metaKey) {
            if (e.shiftKey) return null;
            const key = e.key.toLowerCase();
            if (key === "b") return () => this.setFitMode(false);
            if (key === "a") return () => this.setFitMode(true);
            return null;
        }

        if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp" || e.key === "Backspace") {
            return () => this.stepImage(-1);
        }
        if (
            e.key === "ArrowRight" ||
            e.key === "ArrowDown" ||
            e.key === "PageDown" ||
            (e.key === " " && !(e.target instanceof HTMLButtonElement))
        ) {
            return () => this.stepImage(1);
        }
        return null;
    }

    setFitMode(actualSize) {
        this.actualSize = actualSize;
        this.zoom = 1;
        this.updateImageView();
    }

    stepZoom(delta) {
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((this.zoom + delta).toFixed(2))));
        if (nextZoom === this.zoom) return;
        this.zoom = nextZoom;
        this.updateImageView();
    }

    getStageInnerSize() {
        if (!this.stageEl) return { width: 0, height: 0 };
        const styles = getComputedStyle(this.stageEl);
        const px = (prop) => parseFloat(styles[prop]) || 0;
        return {
            width: Math.max(0, this.stageEl.offsetWidth - px("paddingLeft") - px("paddingRight") - px("borderLeftWidth") - px("borderRightWidth")),
            height: Math.max(0, this.stageEl.offsetHeight - px("paddingTop") - px("paddingBottom") - px("borderTopWidth") - px("borderBottomWidth"))
        };
    }

    updateImageView() {
        if (!this.imgEl) return;

        const isBestFit = !this.actualSize && this.zoom === 1;
        this.imgEl.classList.toggle("is-custom-size", !isBestFit);

        if (this.zoom === 1) {
            this.imgEl.style.width = "";
            this.imgEl.style.height = "";
        } else if (this.imgEl.naturalWidth > 0 && this.imgEl.naturalHeight > 0) {
            let baseW = this.imgEl.naturalWidth;
            let baseH = this.imgEl.naturalHeight;
            if (!this.actualSize) {
                const stage = this.getStageInnerSize();
                const fitScale = Math.min(stage.width / baseW, stage.height / baseH);
                if (fitScale > 0) {
                    baseW *= fitScale;
                    baseH *= fitScale;
                }
            }
            this.imgEl.style.width = `${Math.max(1, Math.round(baseW * this.zoom))}px`;
            this.imgEl.style.height = `${Math.max(1, Math.round(baseH * this.zoom))}px`;
        }

        if (this.fitBtn) this.fitBtn.disabled = isBestFit;
        if (this.actualBtn) this.actualBtn.disabled = this.actualSize && this.zoom === 1;
        if (this.zoomInBtn) this.zoomInBtn.disabled = this.zoom >= MAX_ZOOM;
        if (this.zoomOutBtn) this.zoomOutBtn.disabled = this.zoom <= MIN_ZOOM;
    }

    showCurrentImage() {
        const entry = this.folderImages[this.currentIndex];
        if (!entry || !this.imgEl) return;

        this.imgEl.src = entry.src;
        this.imgEl.alt = entry.name;
        this.setFitMode(false);

        const displayName = entry.name.replace(/\.[^/.]+$/, "");
        this.setTitle(`${displayName} - Windows Picture and Fax Viewer`, VIEWER_ICON);

        const hasMultiple = this.folderImages.length > 1;
        if (this.prevBtn) this.prevBtn.disabled = !hasMultiple;
        if (this.nextBtn) this.nextBtn.disabled = !hasMultiple;
    }

    stepImage(delta) {
        if (this.folderImages.length <= 1) return;
        this.currentIndex = (this.currentIndex + delta + this.folderImages.length) % this.folderImages.length;
        this.showCurrentImage();
    }

    loadImage(target) {
        if (!target) return;
        const { parts, node, fileName } = target;

        const siblingEntries = listFilesInFolder(parts.slice(0, -1), (name) => isImageFile(name));
        this.folderImages = siblingEntries.map((item) => ({
            name: item.name,
            src: item.node.content,
            pathString: item.pathString
        }));

        const targetPath = getPathString(parts).toLowerCase();
        this.currentIndex = this.folderImages.findIndex(
            (item) => item.pathString.toLowerCase() === targetPath
        );
        if (this.currentIndex === -1) {
            this.folderImages = [{ name: fileName, src: node.content, pathString: getPathString(parts) }];
            this.currentIndex = 0;
        }

        this.showCurrentImage();
    }
}

export function definePictureViewer() {
    define({
        id: VIEWER_ID,
        create: () => new PictureViewerApp(),
        activate: (instance, input = {}) => instance.loadImage(input.target),
        closeBehavior: "hide"
    });
}

export function openPictureViewer({ imagePath } = {}) {
    const target = resolveImageTarget(imagePath);
    if (!target) return null;
    return open(VIEWER_ID, { target });
}
