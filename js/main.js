import { blurAllWindows, getSafeViewportBounds, initWindowManager, isClickInsideAnyWindow } from './os/windowManager.js';
import { SOUNDS, audioMixer, playSound } from './os/AudioMixer.js';
import { initDialogs, openLinkDialog } from './os/DialogManager.js';
import { PowerSessionManager } from './os/PowerSessionManager.js';
import { StartMenu } from './os/StartMenu.js';
import { TrayVolume } from './os/TrayVolume.js';
import { MenuBar } from './os/MenuBar.js';
import { createLauncher } from './launcher.js';
import { createCommandInterpreter } from './commands.js';
import { defineTerminal, openTerminal } from './apps/TerminalApp.js';
import { defineExplorer, initExplorer, openExplorer, openMyComputer, openWebExplorer } from './apps/ExplorerWindow.js';
import { defineNotepad, openBlankNotepad, openNotepad } from './apps/NotepadWindow.js';
import { defineMediaPlayer, openMediaPlayer } from './apps/MediaPlayerApp.js';
import { definePictureViewer, openPictureViewer } from './apps/PictureViewerApp.js';
import { defineMinesweeper, openMinesweeper } from './apps/MinesweeperApp.js';
import { defineSolitaire, openSolitaire } from './apps/SolitaireApp.js';
import { definePaint, openPaint } from './apps/PaintApp.js';

// Allow embedded programs (Minesweeper, Solitaire, Paint) to render their menu bar in the parent XP frame
window.MenuBar = function MenuBarAdapter(options, config = {}) {
    return new MenuBar(options, config);
};

const launcher = createLauncher({
    openLink: openLinkDialog,
    playMenuSound: () => playSound(SOUNDS.MENU_COMMAND),
    apps: {
        openWebExplorer,
        openTerminal,
        openBlankNotepad,
        openNotepad,
        openPaint,
        openMediaPlayer,
        openPictureViewer,
        openMinesweeper,
        openSolitaire,
        openExplorer,
        openMyComputer
    }
});

const commandInterpreter = createCommandInterpreter({
    openExplorer,
    openWebExplorer,
    openFileNode: launcher.openFileNode,
    openTextDocument: launcher.openTextDocument
});

initWindowManager();
audioMixer.preloadAll();
initDialogs({ externalLinks: launcher.externalLinks });

defineTerminal({ commandInterpreter });
defineExplorer({ onOpenFile: launcher.openFileNode });
defineNotepad();
defineMediaPlayer();
definePictureViewer();
defineMinesweeper();
defineSolitaire();
definePaint();

initExplorer();

let startMenu = null;

const dismissShellOverlays = () => {
    startMenu?.close();
    trayVolume.close();
};

const trayVolume = new TrayVolume();

const powerSession = new PowerSessionManager({
    onDismissOverlays: dismissShellOverlays,
    onResetSession: () => launcher.resetRecentDocuments()
});

startMenu = new StartMenu({
    actions: launcher.actions,
    sections: launcher.sections,
    onLaunchAction: launcher.launchAppAction,
    getRecentDocuments: launcher.getRecentDocuments,
    onOpenRecentDocument: launcher.openRecentDocument,
    onPowerAction: (mode) => powerSession.openDialog(mode)
});

trayVolume.init();
startMenu.init();
powerSession.init();

// Drag-select box on the desktop, Escape key shortcuts, and taskbar clock
const taskbar = document.querySelector(".taskbar");
const selectionBox = document.getElementById("selection-box");
const clock = document.getElementById("clock");

let selectState = null;

document.addEventListener("pointerdown", (e) => {
    const clickedWindow = isClickInsideAnyWindow(e.target);
    const clickedMenu = startMenu.containsTarget(e.target);
    const clickedVolume = trayVolume.containsTarget(e.target);
    const clickedTaskbar = Boolean(taskbar?.contains(e.target));

    if (!clickedWindow && !clickedTaskbar && !clickedMenu && !clickedVolume) {
        blurAllWindows();
    }

    if (e.button === 0 && !clickedWindow && !clickedMenu && !clickedVolume && !clickedTaskbar && selectionBox) {
        selectState = { startX: e.clientX, startY: e.clientY };
        Object.assign(selectionBox.style, {
            left: `${e.clientX}px`,
            top: `${e.clientY}px`,
            width: "0px",
            height: "0px",
            display: "block"
        });
    }
});

document.addEventListener("pointermove", (e) => {
    if (!selectState || !selectionBox) return;

    const bounds = getSafeViewportBounds();
    const currentX = Math.max(bounds.left, Math.min(e.clientX, bounds.right));
    const currentY = Math.max(bounds.top, Math.min(e.clientY, bounds.bottom));

    const left = Math.min(selectState.startX, currentX);
    const top = Math.min(selectState.startY, currentY);
    const width = Math.abs(currentX - selectState.startX);
    const height = Math.abs(currentY - selectState.startY);

    Object.assign(selectionBox.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`
    });
});

function endSelection() {
    if (!selectState || !selectionBox) return;
    selectionBox.style.display = "none";
    selectState = null;
}

document.addEventListener("pointerup", endSelection);
document.addEventListener("pointercancel", endSelection);

document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (powerSession.isDialogOpen()) {
        e.preventDefault();
        powerSession.closeDialog();
    } else if (trayVolume.isOpen()) {
        e.preventDefault();
        trayVolume.close();
    } else if (startMenu.isOpen()) {
        e.preventDefault();
        startMenu.close();
    }
});

function updateClock() {
    if (!clock) return;
    const now = new Date();
    const hours = now.getHours() % 12 || 12;
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const ampm = now.getHours() >= 12 ? "PM" : "AM";
    clock.textContent = `${hours}:${minutes} ${ampm}`;
    clock.title = now.toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    });
}

setInterval(updateClock, 1000);
updateClock();
