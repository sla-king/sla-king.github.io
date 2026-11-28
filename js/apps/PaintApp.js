import { IframeAppWindow } from './IframeAppWindow.js';

const PAINT_ID = "paint";
const PAINT_URL = "programs/jspaint/index.html";

// MS Paint window hosting programs/jspaint
export class PaintApp extends IframeAppWindow {
    constructor(winEl) {
        super({
            id: PAINT_ID,
            winEl,
            frameId: "paint-frame",
            url: PAINT_URL,
            aboutKey: "paint"
        });
    }
}

let paintInstance = null;

export function initPaint() {
    if (paintInstance) return paintInstance;
    const winEl = document.getElementById("paint-window");
    if (!winEl) return null;
    paintInstance = new PaintApp(winEl);
    return paintInstance;
}

export function openPaint() {
    const app = initPaint();
    app?.launchGame();
}
