import { IframeAppWindow, defineIframeApp } from './IframeAppWindow.js';
import { open } from '../os/AppHost.js';

const SOLITAIRE_ID = "solitaire";
const SOLITAIRE_URL = "programs/js-solitaire/index.html";

// Solitaire card game window
export class SolitaireApp extends IframeAppWindow {
    constructor() {
        super({
            id: SOLITAIRE_ID,
            winEl: document.getElementById("solitaire-window"),
            frameId: "solitaire-frame",
            url: SOLITAIRE_URL,
            aboutKey: "solitaire"
        });
    }
}

export function defineSolitaire() {
    defineIframeApp(SOLITAIRE_ID, () => new SolitaireApp());
}

export function openSolitaire() {
    return open(SOLITAIRE_ID);
}
