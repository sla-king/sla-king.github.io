import { IframeAppWindow, defineIframeApp } from './IframeAppWindow.js';
import { open } from '../os/AppHost.js';

const PAINT_ID = "paint";
const PAINT_URL = "programs/jspaint/index.html";

// MS Paint window hosting programs/jspaint
export class PaintApp extends IframeAppWindow {
    constructor() {
        super({
            id: PAINT_ID,
            winEl: document.getElementById("paint-window"),
            frameId: "paint-frame",
            url: PAINT_URL,
            aboutKey: "paint"
        });
    }
}

export function definePaint() {
    defineIframeApp(PAINT_ID, () => new PaintApp());
}

export function openPaint() {
    return open(PAINT_ID);
}
